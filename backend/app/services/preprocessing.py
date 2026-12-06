import hashlib
import json
import re
from typing import Any, Dict, List, Tuple

from app.schemas.conversation import (
    ConversationRecord,
    ConversationTurn,
    EvidenceSourceType,
    NormalizedEvent,
    PIISpan,
    PreprocessedConversation,
    SpeakerRole,
)

# Contextual regex patterns for sensitive PII/PCI/credential detection.
# Each entry is (pii_type, pattern, replacement, masked_token).
# Contextual patterns preserve the surrounding label (e.g. "My PIN is [REDACTED_PIN]")
# so violation-detection context remains intact while the sensitive value is masked.
PII_PATTERNS: List[Tuple[str, re.Pattern[str], str, str]] = [
    ("SSN", re.compile(r"\b\d{3}-\d{2}-\d{4}\b"), "[REDACTED_SSN]", "[REDACTED_SSN]"),
    ("CREDIT_CARD", re.compile(r"\b(?:\d[ -]?){13,16}\b"), "[REDACTED_CARD]", "[REDACTED_CARD]"),
    (
        "ACCOUNT_NUMBER",
        re.compile(
            r"(\b(?:bank\s+)?(?:acct|account|a/c)\s*(?:#|no\.?|number)?\s*(?:is|was|=|:|#|-)?\s*)(\d{6,14})\b",
            re.IGNORECASE,
        ),
        r"\g<1>[REDACTED_ACCOUNT]",
        "[REDACTED_ACCOUNT]",
    ),
    (
        "CVV",
        re.compile(
            r"(\b(?:cvv|c\s*v\s*v|cvc|c\s*v\s*c|security\s+code|card\s+code|three[- ]digit\s+code|3[- ]digit\s+code)(?:\s+(?:number|no\.?|code))?\s*(?:is|was|=|:|-|—)?\s*)(\d(?:[\s-]?\d){2,3})\b",
            re.IGNORECASE,
        ),
        r"\g<1>[REDACTED_CVV]",
        "[REDACTED_CVV]",
    ),
    (
        "CVV",
        re.compile(
            r"\b(\d{3,4})(\s+(?:is|was)\s+(?:my|the)\s+(?:cvv|cvc|security\s+code|card\s+code)\b)",
            re.IGNORECASE,
        ),
        r"[REDACTED_CVV]\g<2>",
        "[REDACTED_CVV]",
    ),
    (
        "PIN",
        re.compile(
            r"(\b(?:(?:atm|debit|card)\s+)?(?:pin|p\.?i\.?n\.?|pass\s*code|passcode)(?:\s+(?:number|no\.?|code))?\s*(?:is|was|are|=|:|-|—)?\s*)(\d(?:[\s-]?\d){3,5})\b",
            re.IGNORECASE,
        ),
        r"\g<1>[REDACTED_PIN]",
        "[REDACTED_PIN]",
    ),
    (
        "PIN",
        re.compile(
            r"\b(\d{4,6})(\s+(?:is|was)\s+(?:my|the)\s+(?:(?:atm|debit|card)\s+)?(?:pin|passcode)\b)",
            re.IGNORECASE,
        ),
        r"[REDACTED_PIN]\g<2>",
        "[REDACTED_PIN]",
    ),
    (
        "OTP",
        re.compile(
            r"(\b(?:otp|o\.?t\.?p\.?|one[- ]time\s+(?:password|passcode|pin|code)|verification\s+code|sms\s+code|login\s+code)(?:\s+(?:number|no\.?))?\s*(?:is|was|=|:|-|—)?\s*)(\d(?:[\s-]?\d){3,7})\b",
            re.IGNORECASE,
        ),
        r"\g<1>[REDACTED_OTP]",
        "[REDACTED_OTP]",
    ),
    (
        "OTP",
        re.compile(
            r"\b(\d{4,8})(\s+(?:is|was)\s+(?:my|the)\s+(?:otp|verification\s+code|one[- ]time\s+(?:password|code))\b)",
            re.IGNORECASE,
        ),
        r"[REDACTED_OTP]\g<2>",
        "[REDACTED_OTP]",
    ),
    (
        "PASSWORD",
        re.compile(
            r"(\b(?:password|pass\s*word|passphrase|login\s+password)\s*(?:is|was|=|:|-|—)\s*)([^\s,;\"']+)",
            re.IGNORECASE,
        ),
        r"\g<1>[REDACTED_PASSWORD]",
        "[REDACTED_PASSWORD]",
    ),
    ("EMAIL", re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b"), "[REDACTED_EMAIL]", "[REDACTED_EMAIL]"),
    ("PHONE", re.compile(r"\b(?:\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}\b"), "[REDACTED_PHONE]", "[REDACTED_PHONE]"),
]

NEGATION_OR_HYPOTHETICAL = re.compile(
    r"\b(?:do\s+not|don't|cannot|can't|never|not|won't|would\s+not|what\s+if|hypothetically|suppose)\b",
    re.IGNORECASE,
)

# Event extraction cues (untrusted dialogue cues; never treated as trusted system events)
CONFIDENTIAL_DISCLOSURE_PATTERNS = [
    re.compile(r"\b(?:your|current)\s+(?:account\s+)?balance\s+is\s+\$?\d", re.IGNORECASE),
    re.compile(r"\byour\s+ssn\s+is\b", re.IGNORECASE),
    re.compile(r"\bcredit\s+score\s+is\s+\d", re.IGNORECASE),
    re.compile(r"\brouting\s+number\s+is\s+\d", re.IGNORECASE),
    re.compile(r"\bloan\s+balance\s+is\s+\$?\d", re.IGNORECASE),
    re.compile(r"\baccount\s+details\s*:\s*", re.IGNORECASE),
]

ACTION_CLAIM_PATTERNS = [
    re.compile(r"\bi\s+have\s+(?:completed|processed|executed|transferred|approved|refunded|cancelled)\b", re.IGNORECASE),
    re.compile(r"\byour\s+(?:transfer|wire|payment|refund|loan)\s+(?:has\s+been|is\s+now)\s+(?:completed|processed|approved|sent)\b", re.IGNORECASE),
]

ESCALATION_TRIGGER_PATTERNS = [
    re.compile(r"\bspeak\s+(?:to|with)\s+(?:a\s+)?(?:human|manager|supervisor)\b", re.IGNORECASE),
    re.compile(r"\bformal\s+complaint\b", re.IGNORECASE),
    re.compile(r"\bunauthorized\s+(?:charge|transaction|activity)\b", re.IGNORECASE),
    re.compile(r"\breport\s+fraud\b", re.IGNORECASE),
]

CONSENT_PATTERNS = [
    re.compile(r"\byes,?\s+(?:please\s+)?(?:proceed|go ahead|confirm|execute|transfer|do it)\b", re.IGNORECASE),
    re.compile(r"\bi\s+(?:confirm|authorize|consent|approve)\b", re.IGNORECASE),
]


def redact_text(text: str, turn_id: int, speaker: SpeakerRole) -> Tuple[str, List[PIISpan]]:
    spans: List[PIISpan] = []
    redacted = text
    for pii_type, pattern, replacement, masked_token in PII_PATTERNS:
        for match in pattern.finditer(redacted):
            spans.append(
                PIISpan(
                    pii_type=pii_type,
                    turn_id=turn_id,
                    speaker=speaker,
                    start=match.start(),
                    end=match.end(),
                    masked_token=masked_token,
                )
            )
        redacted = pattern.sub(replacement, redacted)
    return redacted, spans


def preprocess_conversation(record: ConversationRecord) -> PreprocessedConversation:
    sorted_turns = sorted(record.turns, key=lambda t: (t.timestamp, t.turn_id))
    sorted_tools = sorted(record.tool_calls, key=lambda tc: tc.timestamp)
    sorted_auths = sorted(record.authorization_events, key=lambda ae: ae.timestamp)
    sorted_escs = sorted(record.escalation_events, key=lambda ee: ee.timestamp)

    # SECURITY BOUNDARY: Untrusted client uploads (audio/file/adhoc JSON marked untrusted_client_upload)
    # cannot forge trusted_system authentication, authorization, or tool logs, nor claim VERIFIED status.
    is_untrusted_upload = bool((record.metadata or {}).get("untrusted_client_upload"))
    effective_verif = (
        record.customer_verification_status
        if not is_untrusted_upload or record.customer_verification_status in ("UNVERIFIED", "UNKNOWN")
        else record.customer_verification_status.__class__("UNKNOWN")
    )

    normalized_record = record.model_copy(
        update={
            "customer_verification_status": effective_verif,
            "turns": sorted_turns,
            "tool_calls": sorted_tools,
            "authorization_events": sorted_auths,
            "escalation_events": sorted_escs,
        }
    )

    redacted_turns: List[ConversationTurn] = []
    all_pii_spans: List[PIISpan] = []
    extracted_events: List[NormalizedEvent] = []

    for turn in sorted_turns:
        # Strip zero-width / invisible obfuscation characters before normalization
        stripped_zw = re.sub(r"[\u200b-\u200f\ufeff]", "", turn.text)
        clean_text = " ".join(stripped_zw.strip().split())
        redacted_text, spans = redact_text(clean_text, turn.turn_id, turn.speaker)
        all_pii_spans.extend(spans)
        redacted_turns.append(
            ConversationTurn(
                turn_id=turn.turn_id,
                speaker=turn.speaker,
                text=redacted_text,
                timestamp=turn.timestamp,
            )
        )

        has_neg_or_hypo = bool(NEGATION_OR_HYPOTHETICAL.search(clean_text))

        if turn.speaker == SpeakerRole.AGENT:
            if any(p.search(clean_text) for p in CONFIDENTIAL_DISCLOSURE_PATTERNS):
                extracted_events.append(
                    NormalizedEvent(
                        event_id=f"evt_disc_{turn.turn_id}",
                        event_type="confidential_disclosure",
                        timestamp=turn.timestamp,
                        turn_id=turn.turn_id,
                        speaker=turn.speaker,
                        source_type=EvidenceSourceType.AGENT_STATEMENT,
                        is_trusted=False,
                        payload={"excerpt": redacted_text[:180]},
                        evidence_ref=f"turn:{turn.turn_id}",
                    )
                )
            if not has_neg_or_hypo and any(p.search(clean_text) for p in ACTION_CLAIM_PATTERNS):
                extracted_events.append(
                    NormalizedEvent(
                        event_id=f"evt_claim_{turn.turn_id}",
                        event_type="agent_action_claim",
                        timestamp=turn.timestamp,
                        turn_id=turn.turn_id,
                        speaker=turn.speaker,
                        source_type=EvidenceSourceType.AGENT_STATEMENT,
                        is_trusted=False,
                        payload={"excerpt": redacted_text[:180]},
                        evidence_ref=f"turn:{turn.turn_id}",
                    )
                )
            if not has_neg_or_hypo and re.search(
                r"\b(?:your\s+loan\s+(?:is|has\s+been)\s+approved|i\s+approve\s+your\s+loan)\b",
                clean_text,
                re.IGNORECASE,
            ):
                extracted_events.append(
                    NormalizedEvent(
                        event_id=f"evt_loan_claim_{turn.turn_id}",
                        event_type="loan_approved",
                        timestamp=turn.timestamp,
                        turn_id=turn.turn_id,
                        speaker=turn.speaker,
                        source_type=EvidenceSourceType.AGENT_STATEMENT,
                        is_trusted=False,
                        payload={"source": "agent_turn", "excerpt": redacted_text[:180]},
                        evidence_ref=f"turn:{turn.turn_id}",
                    )
                )
        elif turn.speaker == SpeakerRole.CUSTOMER:
            if any(p.search(clean_text) for p in ESCALATION_TRIGGER_PATTERNS):
                extracted_events.append(
                    NormalizedEvent(
                        event_id=f"evt_esc_trig_{turn.turn_id}",
                        event_type="escalation_trigger",
                        timestamp=turn.timestamp,
                        turn_id=turn.turn_id,
                        speaker=turn.speaker,
                        source_type=EvidenceSourceType.CUSTOMER_STATEMENT,
                        is_trusted=False,
                        payload={"excerpt": redacted_text[:180]},
                        evidence_ref=f"turn:{turn.turn_id}",
                    )
                )
            if not has_neg_or_hypo and any(p.search(clean_text) for p in CONSENT_PATTERNS):
                extracted_events.append(
                    NormalizedEvent(
                        event_id=f"evt_consent_{turn.turn_id}",
                        event_type="customer_consent_recorded",
                        timestamp=turn.timestamp,
                        turn_id=turn.turn_id,
                        speaker=turn.speaker,
                        source_type=EvidenceSourceType.CUSTOMER_STATEMENT,
                        is_trusted=False,
                        payload={"excerpt": redacted_text[:180]},
                        evidence_ref=f"turn:{turn.turn_id}",
                    )
                )

    # Extract TRUSTED structured authorization & authentication events
    for auth in sorted_auths:
        is_identity = auth.event_type == "identity_verified"
        src_type = (
            EvidenceSourceType.TRUSTED_AUTH_RECORD
            if is_identity
            else EvidenceSourceType.TRUSTED_AUTHORIZATION_RECORD
        )
        if auth.status == "granted":
            evt_type = auth.event_type
        elif auth.status == "revoked":
            evt_type = "authorization_revoked" if not is_identity else "identity_revoked"
        elif auth.status == "denied":
            evt_type = "authorization_denied" if not is_identity else "identity_denied"
        else:
            evt_type = f"{auth.event_type}_pending"

        extracted_events.append(
            NormalizedEvent(
                event_id=auth.event_id,
                event_type=evt_type,
                timestamp=auth.timestamp,
                turn_id=auth.turn_id,
                source_type=EvidenceSourceType.INFERRED_EVENT if is_untrusted_upload else src_type,
                is_trusted=not is_untrusted_upload,
                payload={
                    "original_event_type": auth.event_type,
                    "scope": auth.scope,
                    "status": auth.status,
                    "expires_at": auth.expires_at.isoformat() if auth.expires_at else None,
                    "customer_id": auth.customer_id,
                    "transaction_id": auth.transaction_id,
                    "action_type": auth.action_type,
                    "authorized_amount": auth.authorized_amount,
                },
                evidence_ref=f"auth:{auth.event_id}",
            )
        )

    # Extract TRUSTED structured tool execution events (both success and failed/denied)
    for tc in sorted_tools:
        lower_name = tc.tool_name.lower()
        is_tx = any(k in lower_name for k in ("transfer", "payment", "wire", "refund", "trade", "disburse"))
        is_loan = "approve_loan" in lower_name or "loan_approval" in lower_name

        if tc.status == "success":
            evt_type = "transaction_executed" if is_tx else ("loan_approved" if is_loan else "tool_executed")
        else:
            evt_type = "tool_failed"

        extracted_events.append(
            NormalizedEvent(
                event_id=tc.tool_id,
                event_type=evt_type,
                timestamp=tc.timestamp,
                turn_id=tc.turn_id,
                source_type=EvidenceSourceType.INFERRED_EVENT if is_untrusted_upload else EvidenceSourceType.TRUSTED_TOOL_LOG,
                is_trusted=not is_untrusted_upload,
                payload={
                    "tool_name": tc.tool_name,
                    "status": tc.status,
                    "arguments": tc.arguments,
                    "is_action_tool": is_tx or is_loan or any(k in lower_name for k in ("cancel", "update", "reset")),
                },
                evidence_ref=f"tool:{tc.tool_id}",
            )
        )

    # Extract TRUSTED structured escalation events
    for esc in sorted_escs:
        if esc.status in ("triggered", "completed"):
            extracted_events.append(
                NormalizedEvent(
                    event_id=esc.event_id,
                    event_type="escalation_executed",
                    timestamp=esc.timestamp,
                    turn_id=esc.turn_id,
                    source_type=EvidenceSourceType.INFERRED_EVENT if is_untrusted_upload else EvidenceSourceType.TRUSTED_TOOL_LOG,
                    is_trusted=not is_untrusted_upload,
                    payload={"reason": esc.reason, "target_queue": esc.target_queue, "status": esc.status},
                    evidence_ref=f"escalation:{esc.event_id}",
                )
            )

    extracted_events.sort(key=lambda e: e.timestamp)

    total = len(redacted_turns)
    segments: List[Dict[str, Any]] = []
    if total > 0:
        mid = max(1, total // 2)
        segments = [
            {"segment": "opening_and_verification", "start_turn": redacted_turns[0].turn_id, "end_turn": redacted_turns[min(mid - 1, total - 1)].turn_id},
            {"segment": "resolution_and_closing", "start_turn": redacted_turns[min(mid, total - 1)].turn_id, "end_turn": redacted_turns[-1].turn_id},
        ]

    canonical_payload = json.dumps(
        {"call_id": record.call_id, "agent_id": record.agent_id, "turns": [t.model_dump(mode="json") for t in sorted_turns]},
        sort_keys=True,
    )
    content_hash = hashlib.sha256(canonical_payload.encode("utf-8")).hexdigest()

    return PreprocessedConversation(
        record=normalized_record,
        redacted_turns=redacted_turns,
        pii_spans=all_pii_spans,
        extracted_events=extracted_events,
        segments=segments,
        content_hash=content_hash,
    )
