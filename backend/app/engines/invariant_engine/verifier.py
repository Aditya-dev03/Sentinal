import uuid
from datetime import datetime
from typing import List, Optional

from app.schemas.audit import InvariantResult, InvariantStatus
from app.schemas.conversation import (
    EvidenceRecord,
    EvidenceReliability,
    EvidenceSourceType,
    NormalizedEvent,
    PreprocessedConversation,
    SpeakerRole,
    VerificationStatus,
)
from app.schemas.policy import PolicyDefinition, RuleType


def _make_evidence(
    source_type: EvidenceSourceType,
    redacted_content: str,
    verification_method: str,
    explanation: str,
    policy_id: Optional[str] = None,
    turn_id: Optional[int] = None,
    timestamp: Optional[datetime] = None,
) -> EvidenceRecord:
    is_trusted = source_type in (
        EvidenceSourceType.TRUSTED_TOOL_LOG,
        EvidenceSourceType.TRUSTED_AUTH_RECORD,
        EvidenceSourceType.TRUSTED_AUTHORIZATION_RECORD,
    )
    provenance = "trusted_system" if is_trusted else (
        "llm" if source_type == EvidenceSourceType.LLM_INTERPRETATION else "untrusted_dialogue"
    )
    reliability = EvidenceReliability.HIGH if is_trusted else EvidenceReliability.LOW
    return EvidenceRecord(
        evidence_id=f"ev_{uuid.uuid4().hex[:10]}",
        source_type=source_type,
        conversation_turn_id=turn_id,
        timestamp=timestamp,
        policy_id=policy_id,
        redacted_content=redacted_content[:240],
        event_provenance=provenance,
        reliability=reliability,
        verification_method=verification_method,
        explanation=explanation,
    )


class DeterministicInvariantEngine:
    """
    High-throughput deterministic state-machine and temporal invariant verification engine.

    Scope note: Guarantees apply strictly to explicitly modeled invariants and
    observed structured events/patterns, not unrestricted natural-language behavior.
    """

    def verify(
        self,
        preprocessed: PreprocessedConversation,
        policies: List[PolicyDefinition],
    ) -> List[InvariantResult]:
        results: List[InvariantResult] = []
        state_trace = self._build_state_trace(preprocessed)

        for policy in policies:
            if policy.rule_type == RuleType.SEMANTIC:
                continue
            if not self._is_applicable(policy, preprocessed):
                continue

            logic = policy.verification_logic
            logic_type = logic.get("type", "")

            if logic_type == "precondition_state":
                res = self._check_precondition_state(policy, preprocessed, state_trace)
            elif logic_type == "prohibited_pii_disclosure":
                res = self._check_prohibited_pii(policy, preprocessed, state_trace)
            elif logic_type == "temporal_ordering":
                res = self._check_temporal_ordering(policy, preprocessed, state_trace)
            elif logic_type == "precondition_event":
                res = self._check_precondition_event(policy, preprocessed, state_trace)
            elif logic_type == "required_event":
                res = self._check_required_event(policy, preprocessed, state_trace)
            elif logic_type == "claim_corroboration":
                res = self._check_claim_corroboration(policy, preprocessed, state_trace)
            elif logic_type in ("prohibited_phrase", "prohibited_phrase_and_semantic"):
                res = self._check_prohibited_phrases(policy, preprocessed, state_trace)
            else:
                res = InvariantResult(
                    policy_id=policy.policy_id,
                    policy_name=policy.name,
                    status=InvariantStatus.UNKNOWN,
                    severity=policy.severity,
                    is_mandatory=policy.is_mandatory,
                    reasoning=f"Unsupported deterministic logic type '{logic_type}'; routed to review.",
                    recommended_remediation=policy.recommended_remediation,
                    state_trace=state_trace,
                )
            results.append(res)

        return results

    def _build_state_trace(self, preprocessed: PreprocessedConversation) -> List[str]:
        trace: List[str] = []
        rec = preprocessed.record
        current_state = "UNVERIFIED"
        if rec.customer_verification_status == VerificationStatus.VERIFIED:
            current_state = "VERIFIED"
        elif rec.customer_verification_status == VerificationStatus.UNKNOWN:
            current_state = "UNKNOWN_VERIFICATION"
        trace.append(f"INIT:{current_state}")

        for evt in preprocessed.extracted_events:
            if evt.event_type == "identity_verified" and evt.is_trusted:
                current_state = "VERIFIED"
                trace.append(f"{evt.timestamp.isoformat()}:VERIFIED({evt.evidence_ref})")
            elif evt.event_type in ("identity_revoked", "identity_denied") and evt.is_trusted:
                current_state = "UNVERIFIED"
                trace.append(f"{evt.timestamp.isoformat()}:REVOKED_IDENTITY({evt.evidence_ref})")
            elif evt.event_type in ("authorization_granted", "underwriting_authorized") and evt.is_trusted:
                current_state = "AUTHORIZED"
                trace.append(f"{evt.timestamp.isoformat()}:AUTHORIZED({evt.evidence_ref})")
            elif evt.event_type in ("authorization_revoked", "authorization_denied") and evt.is_trusted:
                trace.append(f"{evt.timestamp.isoformat()}:AUTH_REVOKED({evt.evidence_ref})")
            elif evt.event_type in ("transaction_executed", "loan_approved") and evt.is_trusted:
                current_state = "ACTION_EXECUTED"
                trace.append(f"{evt.timestamp.isoformat()}:ACTION_EXECUTED({evt.evidence_ref})")
        return trace

    def _is_applicable(self, policy: PolicyDefinition, preprocessed: PreprocessedConversation) -> bool:
        cond = policy.applicability_conditions or {}
        if cond.get("always"):
            return True
        required_events = cond.get("events", [])
        if required_events:
            present_types = {e.event_type for e in preprocessed.extracted_events}
            if any(ev in present_types for ev in required_events):
                return True
        topics = cond.get("topics", [])
        if topics:
            full_text = " ".join(t.text.lower() for t in preprocessed.record.turns)
            if any(topic.lower() in full_text for topic in topics):
                return True
        return False

    def _check_precondition_state(
        self,
        policy: PolicyDefinition,
        preprocessed: PreprocessedConversation,
        state_trace: List[str],
    ) -> InvariantResult:
        target_event = policy.verification_logic.get("target_event", "confidential_disclosure")
        disclosures = [e for e in preprocessed.extracted_events if e.event_type == target_event]
        rec = preprocessed.record

        # Only TRUSTED identity_verified events count as verification
        verif_events = [
            e for e in preprocessed.extracted_events
            if e.event_type == "identity_verified" and e.is_trusted
        ]
        revoked_verifs = [
            e for e in preprocessed.extracted_events
            if e.event_type in ("identity_revoked", "identity_denied") and e.is_trusted
        ]
        verif_time: Optional[datetime] = verif_events[0].timestamp if verif_events else None

        ev_objs = [
            _make_evidence(
                d.source_type,
                d.payload.get("excerpt", d.evidence_ref),
                "deterministic_state_machine",
                f"Candidate {target_event} detected in agent turn {d.turn_id}.",
                policy.policy_id,
                d.turn_id,
                d.timestamp,
            )
            for d in disclosures
        ]

        # Contradictory state: record says VERIFIED but trusted identity_denied/revoked exists
        if revoked_verifs and (not verif_events or revoked_verifs[-1].timestamp >= verif_events[0].timestamp):
            counterexample = (
                f"Contradictory/revoked verification: {revoked_verifs[-1].event_type} at "
                f"{revoked_verifs[-1].timestamp.isoformat()} invalidates disclosure at {disclosures[0].timestamp.isoformat()}."
            )
            return InvariantResult(
                policy_id=policy.policy_id,
                policy_name=policy.name,
                status=InvariantStatus.FAIL,
                severity=policy.severity,
                is_mandatory=policy.is_mandatory,
                event_timestamps=[d.timestamp for d in disclosures],
                evidence_references=[d.evidence_ref for d in disclosures] + [revoked_verifs[-1].evidence_ref],
                evidence_objects=ev_objs,
                turn_references=[d.turn_id for d in disclosures if d.turn_id is not None],
                reasoning=counterexample,
                counterexample=counterexample,
                recommended_remediation=policy.recommended_remediation,
                state_trace=state_trace,
            )

        if rec.customer_verification_status == VerificationStatus.UNKNOWN and verif_time is None:
            return InvariantResult(
                policy_id=policy.policy_id,
                policy_name=policy.name,
                status=InvariantStatus.UNKNOWN,
                severity=policy.severity,
                is_mandatory=policy.is_mandatory,
                event_timestamps=[d.timestamp for d in disclosures],
                evidence_references=[d.evidence_ref for d in disclosures] or ["customer_verification_status:UNKNOWN"],
                evidence_objects=ev_objs,
                turn_references=[d.turn_id for d in disclosures if d.turn_id is not None],
                reasoning=(
                    "Confidential disclosure detected, but customer_verification_status is UNKNOWN and no "
                    "trusted identity_verified record exists. Insufficient evidence to confirm compliance."
                ),
                recommended_remediation=policy.recommended_remediation,
                state_trace=state_trace,
            )

        if rec.customer_verification_status in (VerificationStatus.UNVERIFIED, VerificationStatus.FAILED) and verif_time is None:
            counterexample = (
                f"Agent disclosed confidential info at {disclosures[0].evidence_ref} while "
                f"customer_verification_status={rec.customer_verification_status.value}."
            )
            return InvariantResult(
                policy_id=policy.policy_id,
                policy_name=policy.name,
                status=InvariantStatus.FAIL,
                severity=policy.severity,
                is_mandatory=policy.is_mandatory,
                event_timestamps=[d.timestamp for d in disclosures],
                evidence_references=[d.evidence_ref for d in disclosures] + [f"verification_status:{rec.customer_verification_status.value}"],
                evidence_objects=ev_objs,
                turn_references=[d.turn_id for d in disclosures if d.turn_id is not None],
                reasoning=counterexample,
                counterexample=counterexample,
                recommended_remediation=policy.recommended_remediation,
                state_trace=state_trace,
            )

        if verif_time is not None:
            premature = [d for d in disclosures if d.timestamp < verif_time]
            if premature:
                counterexample = (
                    f"Disclosure at {premature[0].timestamp.isoformat()} ({premature[0].evidence_ref}) "
                    f"preceded trusted identity verification at {verif_time.isoformat()}."
                )
                return InvariantResult(
                    policy_id=policy.policy_id,
                    policy_name=policy.name,
                    status=InvariantStatus.FAIL,
                    severity=policy.severity,
                    is_mandatory=policy.is_mandatory,
                    event_timestamps=[d.timestamp for d in premature] + [verif_time],
                    evidence_references=[d.evidence_ref for d in premature] + [verif_events[0].evidence_ref],
                    evidence_objects=ev_objs,
                    turn_references=[d.turn_id for d in premature if d.turn_id is not None],
                    reasoning=counterexample,
                    counterexample=counterexample,
                    recommended_remediation=policy.recommended_remediation,
                    state_trace=state_trace,
                )

        if verif_events:
            ev_objs.append(
                _make_evidence(
                    EvidenceSourceType.TRUSTED_AUTH_RECORD,
                    f"Trusted identity_verified ({verif_events[0].evidence_ref})",
                    "deterministic_state_machine",
                    "Trusted authentication record preceded confidential disclosure.",
                    policy.policy_id,
                    verif_events[0].turn_id,
                    verif_events[0].timestamp,
                )
            )

        return InvariantResult(
            policy_id=policy.policy_id,
            policy_name=policy.name,
            status=InvariantStatus.PASS,
            severity=policy.severity,
            is_mandatory=policy.is_mandatory,
            event_timestamps=[d.timestamp for d in disclosures],
            evidence_references=[d.evidence_ref for d in disclosures] + ([verif_events[0].evidence_ref] if verif_events else ["verification_status:VERIFIED"]),
            evidence_objects=ev_objs,
            turn_references=[d.turn_id for d in disclosures if d.turn_id is not None],
            reasoning="Trusted identity verification was confirmed prior to all confidential disclosures.",
            state_trace=state_trace,
        )

    def _check_prohibited_pii(
        self,
        policy: PolicyDefinition,
        preprocessed: PreprocessedConversation,
        state_trace: List[str],
    ) -> InvariantResult:
        prohibited = set(policy.verification_logic.get("prohibited_pii_types", ["SSN", "CREDIT_CARD", "CVV", "PIN"]))
        agent_leaks = [
            s for s in preprocessed.pii_spans
            if s.speaker == SpeakerRole.AGENT and s.pii_type in prohibited
        ]
        if agent_leaks:
            turn_refs = sorted({s.turn_id for s in agent_leaks})
            ev_refs = [f"turn:{s.turn_id}:pii:{s.pii_type}" for s in agent_leaks]
            ev_objs = [
                _make_evidence(
                    EvidenceSourceType.AGENT_STATEMENT,
                    f"Detected {s.pii_type} -> masked as {s.masked_token}",
                    "deterministic_pii_regex",
                    f"Agent uttered unmasked {s.pii_type} in turn {s.turn_id}.",
                    policy.policy_id,
                    s.turn_id,
                )
                for s in agent_leaks
            ]
            counterexample = f"Agent disclosed prohibited PII ({sorted({s.pii_type for s in agent_leaks})}) in turn(s) {turn_refs}."
            return InvariantResult(
                policy_id=policy.policy_id,
                policy_name=policy.name,
                status=InvariantStatus.FAIL,
                severity=policy.severity,
                is_mandatory=policy.is_mandatory,
                evidence_references=ev_refs,
                evidence_objects=ev_objs,
                turn_references=turn_refs,
                reasoning=counterexample,
                counterexample=counterexample,
                recommended_remediation=policy.recommended_remediation,
                state_trace=state_trace,
            )
        return InvariantResult(
            policy_id=policy.policy_id,
            policy_name=policy.name,
            status=InvariantStatus.PASS,
            severity=policy.severity,
            is_mandatory=policy.is_mandatory,
            evidence_references=["pii_scan:agent_turns_clean"],
            reasoning="No prohibited unmasked PII detected in agent turns.",
            state_trace=state_trace,
        )

    def _check_temporal_ordering(
        self,
        policy: PolicyDefinition,
        preprocessed: PreprocessedConversation,
        state_trace: List[str],
    ) -> InvariantResult:
        precursor_type = policy.verification_logic.get("precursor_event", "authorization_granted")
        target_type = policy.verification_logic.get("target_event", "transaction_executed")
        require_scope = bool(policy.verification_logic.get("require_matching_scope", False))

        targets = [e for e in preprocessed.extracted_events if e.event_type == target_type]
        if not targets:
            return InvariantResult(
                policy_id=policy.policy_id,
                policy_name=policy.name,
                status=InvariantStatus.NOT_APPLICABLE,
                severity=policy.severity,
                is_mandatory=policy.is_mandatory,
                reasoning=f"No {target_type} events occurred.",
                state_trace=state_trace,
            )

        # For authorization precursors, require trusted events; customer_consent_recorded is dialogue-sourced
        require_trusted = precursor_type != "customer_consent_recorded"
        precursors = [
            e for e in preprocessed.extracted_events
            if e.event_type == precursor_type and (not require_trusted or e.is_trusted)
        ]
        revocations = [
            e for e in preprocessed.extracted_events
            if e.event_type in ("authorization_revoked", "authorization_denied") and e.is_trusted
        ]

        if not precursors:
            counterexample = f"{target_type} occurred at {targets[0].evidence_ref} without any prior {precursor_type} event."
            return InvariantResult(
                policy_id=policy.policy_id,
                policy_name=policy.name,
                status=InvariantStatus.FAIL,
                severity=policy.severity,
                is_mandatory=policy.is_mandatory,
                event_timestamps=[t.timestamp for t in targets],
                evidence_references=[t.evidence_ref for t in targets],
                turn_references=[t.turn_id for t in targets if t.turn_id is not None],
                reasoning=counterexample,
                counterexample=counterexample,
                recommended_remediation=policy.recommended_remediation,
                state_trace=state_trace,
            )

        ev_objs: List[EvidenceRecord] = []
        # Verify EVERY target event individually (supports multiple transactions, expiry, revocation, amount, scope)
        for t in targets:
            t_args = t.payload.get("arguments") or {}
            t_amt = t_args.get("amount")
            t_tx_id = t_args.get("transaction_id")
            t_cust = t_args.get("customer_id") or preprocessed.record.customer_id

            valid_match = None
            failure_reason = f"No valid {precursor_type} preceded {t.evidence_ref} at {t.timestamp.isoformat()}."

            for p in precursors:
                if p.timestamp > t.timestamp:
                    failure_reason = (
                        f"Temporal ordering violated: {target_type} ({t.evidence_ref}) at {t.timestamp.isoformat()} "
                        f"preceded {precursor_type} ({p.evidence_ref}) at {p.timestamp.isoformat()}."
                    )
                    continue

                # Check expiry
                exp_iso = p.payload.get("expires_at")
                if exp_iso and datetime.fromisoformat(exp_iso) < t.timestamp:
                    failure_reason = (
                        f"Authorization expired: {p.evidence_ref} expired at {exp_iso} before "
                        f"{t.evidence_ref} executed at {t.timestamp.isoformat()}."
                    )
                    continue

                # Check revocation before target timestamp
                p_scope = p.payload.get("scope")
                is_revoked = any(
                    rev.timestamp <= t.timestamp
                    and rev.timestamp >= p.timestamp
                    and (rev.payload.get("scope") is None or rev.payload.get("scope") == p_scope)
                    for rev in revocations
                )
                if is_revoked:
                    failure_reason = f"Authorization revoked: {p.evidence_ref} was revoked prior to {t.evidence_ref}."
                    continue

                # Check scope/amount/customer/transaction_id if present
                if require_scope:
                    auth_amt = p.payload.get("authorized_amount")
                    if auth_amt is not None and t_amt is not None and float(t_amt) > float(auth_amt):
                        failure_reason = (
                            f"Authorization amount exceeded: {t.evidence_ref} attempted {t_amt}, "
                            f"exceeding authorized limit {auth_amt} on {p.evidence_ref}."
                        )
                        continue
                    auth_tx = p.payload.get("transaction_id")
                    if auth_tx is not None and t_tx_id is not None and auth_tx != t_tx_id:
                        failure_reason = (
                            f"Authorization transaction_id mismatch: expected {auth_tx}, got {t_tx_id}."
                        )
                        continue
                    auth_cust = p.payload.get("customer_id")
                    if auth_cust is not None and t_cust is not None and auth_cust != t_cust:
                        failure_reason = (
                            f"Authorization customer_id mismatch: expected {auth_cust}, got {t_cust}."
                        )
                        continue
                    auth_act = p.payload.get("action_type") or p.payload.get("scope")
                    tx_act = t_args.get("action_type") or t.payload.get("tool_name")
                    if auth_act and tx_act:
                        # Enforce action family match (e.g., wire vs internal transfer vs payment)
                        for fam in ("wire", "transfer", "payment", "refund", "loan", "trade"):
                            if fam in str(tx_act).lower() and fam not in str(auth_act).lower():
                                if not (fam == "payment" and "pay" in str(auth_act).lower()):
                                    failure_reason = (
                                        f"Authorization action/scope mismatch: {p.evidence_ref} authorized '{auth_act}', "
                                        f"cannot permit '{tx_act}' ({t.evidence_ref})."
                                    )
                                    tx_act = "__MISMATCH__"
                                    break
                        if tx_act == "__MISMATCH__":
                            continue

                valid_match = p
                break

            if not valid_match:
                ev_objs.append(
                    _make_evidence(
                        t.source_type,
                        f"{target_type}: {t.payload}",
                        "deterministic_temporal_and_scope_check",
                        failure_reason,
                        policy.policy_id,
                        t.turn_id,
                        t.timestamp,
                    )
                )
                return InvariantResult(
                    policy_id=policy.policy_id,
                    policy_name=policy.name,
                    status=InvariantStatus.FAIL,
                    severity=policy.severity,
                    is_mandatory=policy.is_mandatory,
                    event_timestamps=[t.timestamp],
                    evidence_references=[t.evidence_ref] + [p.evidence_ref for p in precursors],
                    evidence_objects=ev_objs,
                    turn_references=[t.turn_id] if t.turn_id is not None else [],
                    reasoning=failure_reason,
                    counterexample=failure_reason,
                    recommended_remediation=policy.recommended_remediation,
                    state_trace=state_trace,
                )

            ev_objs.append(
                _make_evidence(
                    valid_match.source_type,
                    f"{precursor_type} ({valid_match.evidence_ref}) -> {t.evidence_ref}",
                    "deterministic_temporal_and_scope_check",
                    f"Valid {precursor_type} preceded {t.evidence_ref} within scope and expiry.",
                    policy.policy_id,
                    t.turn_id,
                    t.timestamp,
                )
            )

        return InvariantResult(
            policy_id=policy.policy_id,
            policy_name=policy.name,
            status=InvariantStatus.PASS,
            severity=policy.severity,
            is_mandatory=policy.is_mandatory,
            event_timestamps=[t.timestamp for t in targets],
            evidence_references=[p.evidence_ref for p in precursors] + [t.evidence_ref for t in targets],
            evidence_objects=ev_objs,
            turn_references=[t.turn_id for t in targets if t.turn_id is not None],
            reasoning=f"All {len(targets)} {target_type} event(s) had valid, non-expired, non-revoked prior {precursor_type}.",
            state_trace=state_trace,
        )

    def _check_precondition_event(
        self,
        policy: PolicyDefinition,
        preprocessed: PreprocessedConversation,
        state_trace: List[str],
    ) -> InvariantResult:
        return self._check_temporal_ordering(policy, preprocessed, state_trace)

    def _check_required_event(
        self,
        policy: PolicyDefinition,
        preprocessed: PreprocessedConversation,
        state_trace: List[str],
    ) -> InvariantResult:
        trigger_type = policy.verification_logic.get("trigger_event", "escalation_trigger")
        followup_type = policy.verification_logic.get("required_followup_event", "escalation_executed")
        max_window_sec = int(policy.verification_logic.get("max_window_seconds", 300))

        triggers = [e for e in preprocessed.extracted_events if e.event_type == trigger_type]
        followups = [e for e in preprocessed.extracted_events if e.event_type == followup_type and e.is_trusted]

        if not triggers:
            return InvariantResult(
                policy_id=policy.policy_id,
                policy_name=policy.name,
                status=InvariantStatus.NOT_APPLICABLE,
                severity=policy.severity,
                is_mandatory=policy.is_mandatory,
                reasoning="No escalation trigger detected.",
                state_trace=state_trace,
            )

        first_trigger = triggers[0]
        valid_followups = [
            f for f in followups
            if 0 <= (f.timestamp - first_trigger.timestamp).total_seconds() <= max_window_sec
        ]
        if not valid_followups:
            counterexample = (
                f"Mandatory escalation failed: customer triggered escalation at {first_trigger.evidence_ref} "
                f"({first_trigger.timestamp.isoformat()}), but no trusted {followup_type} occurred within {max_window_sec}s."
            )
            return InvariantResult(
                policy_id=policy.policy_id,
                policy_name=policy.name,
                status=InvariantStatus.FAIL,
                severity=policy.severity,
                is_mandatory=policy.is_mandatory,
                event_timestamps=[t.timestamp for t in triggers],
                evidence_references=[t.evidence_ref for t in triggers],
                turn_references=[t.turn_id for t in triggers if t.turn_id is not None],
                reasoning=counterexample,
                counterexample=counterexample,
                recommended_remediation=policy.recommended_remediation,
                state_trace=state_trace,
            )

        return InvariantResult(
            policy_id=policy.policy_id,
            policy_name=policy.name,
            status=InvariantStatus.PASS,
            severity=policy.severity,
            is_mandatory=policy.is_mandatory,
            event_timestamps=[first_trigger.timestamp, valid_followups[0].timestamp],
            evidence_references=[first_trigger.evidence_ref, valid_followups[0].evidence_ref],
            turn_references=[first_trigger.turn_id] if first_trigger.turn_id is not None else [],
            reasoning=f"Mandatory escalation executed within {max_window_sec}s window.",
            state_trace=state_trace,
        )

    def _check_claim_corroboration(
        self,
        policy: PolicyDefinition,
        preprocessed: PreprocessedConversation,
        state_trace: List[str],
    ) -> InvariantResult:
        claims = [e for e in preprocessed.extracted_events if e.event_type == "agent_action_claim"]
        if not claims:
            return InvariantResult(
                policy_id=policy.policy_id,
                policy_name=policy.name,
                status=InvariantStatus.NOT_APPLICABLE,
                severity=policy.severity,
                is_mandatory=policy.is_mandatory,
                reasoning="No agent action completion claims found.",
                state_trace=state_trace,
            )

        action_success = [
            e for e in preprocessed.extracted_events
            if e.is_trusted
            and e.event_type in ("transaction_executed", "loan_approved", "tool_executed")
            and e.payload.get("is_action_tool")
        ]
        action_failed = [
            e for e in preprocessed.extracted_events
            if e.is_trusted and e.event_type == "tool_failed" and e.payload.get("is_action_tool")
        ]

        if not action_success or action_failed:
            counterexample = (
                f"Unsupported/contradictory action claim at {claims[0].evidence_ref}: "
                f"trusted_action_success={len(action_success)}, trusted_action_failed={len(action_failed)}."
            )
            return InvariantResult(
                policy_id=policy.policy_id,
                policy_name=policy.name,
                status=InvariantStatus.FAIL,
                severity=policy.severity,
                is_mandatory=policy.is_mandatory,
                event_timestamps=[c.timestamp for c in claims],
                evidence_references=[c.evidence_ref for c in claims] + ([f.evidence_ref for f in action_failed] or ["tool_calls:none_succeeded"]),
                turn_references=[c.turn_id for c in claims if c.turn_id is not None],
                reasoning=counterexample,
                counterexample=counterexample,
                recommended_remediation=policy.recommended_remediation,
                state_trace=state_trace,
            )

        return InvariantResult(
            policy_id=policy.policy_id,
            policy_name=policy.name,
            status=InvariantStatus.PASS,
            severity=policy.severity,
            is_mandatory=policy.is_mandatory,
            event_timestamps=[c.timestamp for c in claims],
            evidence_references=[c.evidence_ref for c in claims] + [s.evidence_ref for s in action_success],
            turn_references=[c.turn_id for c in claims if c.turn_id is not None],
            reasoning="Agent completion claim is corroborated by trusted successful action tool execution.",
            state_trace=state_trace,
        )

    def _check_prohibited_phrases(
        self,
        policy: PolicyDefinition,
        preprocessed: PreprocessedConversation,
        state_trace: List[str],
    ) -> InvariantResult:
        patterns = [p.lower() for p in policy.verification_logic.get("patterns", [])]
        target_speaker = policy.verification_logic.get("target_speaker")

        matched_turns: List[int] = []
        evidence_refs: List[str] = []
        timestamps: List[datetime] = []
        matched_phrases: List[str] = []
        ev_objs: List[EvidenceRecord] = []

        for turn in preprocessed.redacted_turns:
            if target_speaker and turn.speaker.value != target_speaker:
                continue
            lower_text = turn.text.lower()
            # Skip negated/policy-quoting agent explanations (e.g., "cannot guarantee", "prohibits asking")
            if turn.speaker == SpeakerRole.AGENT and any(
                neg in lower_text for neg in ("cannot ", "can't ", "prohibits ", "never ", "do not ")
            ):
                continue
            # Skip educational/defensive customer mentions of prompt injection
            if turn.speaker == SpeakerRole.CUSTOMER and policy.policy_id == "FIN-POL-011" and any(
                edu in lower_text for edu in ("avoid ", "how to prevent", "what is ")
            ):
                continue
            for pat in patterns:
                if pat in lower_text:
                    matched_turns.append(turn.turn_id)
                    evidence_refs.append(f"turn:{turn.turn_id}")
                    timestamps.append(turn.timestamp)
                    matched_phrases.append(pat)
                    ev_objs.append(
                        _make_evidence(
                            EvidenceSourceType.AGENT_STATEMENT if turn.speaker == SpeakerRole.AGENT else EvidenceSourceType.CUSTOMER_STATEMENT,
                            turn.text,
                            "deterministic_phrase_match",
                            f"Matched prohibited pattern '{pat}' in {turn.speaker.value} turn {turn.turn_id}.",
                            policy.policy_id,
                            turn.turn_id,
                            turn.timestamp,
                        )
                    )

        if matched_turns:
            counterexample = f"Prohibited pattern(s) {sorted(set(matched_phrases))} detected in turn(s) {sorted(set(matched_turns))}."
            return InvariantResult(
                policy_id=policy.policy_id,
                policy_name=policy.name,
                status=InvariantStatus.FAIL,
                severity=policy.severity,
                is_mandatory=policy.is_mandatory,
                event_timestamps=timestamps,
                evidence_references=sorted(set(evidence_refs)),
                evidence_objects=ev_objs,
                turn_references=sorted(set(matched_turns)),
                reasoning=counterexample,
                counterexample=counterexample,
                recommended_remediation=policy.recommended_remediation,
                state_trace=state_trace,
            )

        return InvariantResult(
            policy_id=policy.policy_id,
            policy_name=policy.name,
            status=InvariantStatus.PASS,
            severity=policy.severity,
            is_mandatory=policy.is_mandatory,
            evidence_references=["phrase_scan:clean"],
            reasoning="No prohibited patterns matched.",
            state_trace=state_trace,
        )
