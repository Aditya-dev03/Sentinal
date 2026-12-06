from typing import List, Optional, Tuple

from app.schemas.audit import (
    AuditVerdict,
    InvariantResult,
    InvariantStatus,
    SemanticFinding,
)
from app.schemas.conversation import ConversationRecord, VerificationStatus
from app.schemas.policy import SeverityLevel

SEVERITY_WEIGHTS = {
    SeverityLevel.CRITICAL: 40.0,
    SeverityLevel.HIGH: 25.0,
    SeverityLevel.MEDIUM: 15.0,
    SeverityLevel.LOW: 5.0,
}

SEVERITY_ORDER = {
    SeverityLevel.LOW: 1,
    SeverityLevel.MEDIUM: 2,
    SeverityLevel.HIGH: 3,
    SeverityLevel.CRITICAL: 4,
}


class HybridDecisionEngine:
    """
    Aggregates deterministic invariant results, semantic findings, input completeness,
    and verification uncertainty into a final compliance verdict and explainable
    heuristic risk score (0-100, NOT a calibrated probability).
    """

    def compute_input_completeness(self, record: ConversationRecord) -> float:
        score = 0.0
        if record.turns:
            score += 0.4
        if record.customer_verification_status != VerificationStatus.UNKNOWN:
            score += 0.3
        if record.tool_calls or record.authorization_events:
            score += 0.3
        else:
            # Missing structured tool/auth logs reduces completeness unless it's a pure inquiry
            score += 0.15
        return round(min(score, 1.0), 2)

    def decide(
        self,
        record: ConversationRecord,
        invariant_results: List[InvariantResult],
        semantic_findings: List[SemanticFinding],
    ) -> Tuple[AuditVerdict, float, Optional[SeverityLevel], float, str]:
        completeness = self.compute_input_completeness(record)

        det_fails = [r for r in invariant_results if r.status == InvariantStatus.FAIL]
        det_unknowns = [r for r in invariant_results if r.status == InvariantStatus.UNKNOWN and r.is_mandatory]

        sem_fails = [f for f in semantic_findings if f.verdict == InvariantStatus.FAIL]
        sem_unknowns = [f for f in semantic_findings if f.verdict == InvariantStatus.UNKNOWN]

        risk_score = 0.0
        highest_sev: Optional[SeverityLevel] = None

        def _update_highest(sev: SeverityLevel) -> None:
            nonlocal highest_sev
            if highest_sev is None or SEVERITY_ORDER[sev] > SEVERITY_ORDER[highest_sev]:
                highest_sev = sev

        for df in det_fails:
            risk_score += SEVERITY_WEIGHTS.get(df.severity, 15.0)
            _update_highest(df.severity)

        for du in det_unknowns:
            risk_score += 10.0
            _update_highest(du.severity)

        for sf in sem_fails:
            # Unverified quotes contribute reduced weight and route to human review
            weight = SEVERITY_WEIGHTS.get(sf.severity, 15.0) if sf.evidence_verified_in_transcript else 10.0
            risk_score += weight
            _update_highest(sf.severity)

        for su in sem_unknowns:
            risk_score += 5.0

        risk_score = round(min(risk_score, 100.0), 1)

        # Decision rules:
        # 1. Any confirmed deterministic FAIL -> NON_COMPLIANT (LLM can never override)
        if det_fails:
            reasons = "; ".join(f"{d.policy_id} ({d.severity.value})" for d in det_fails)
            return (
                AuditVerdict.NON_COMPLIANT,
                risk_score,
                highest_sev,
                completeness,
                f"Confirmed deterministic invariant failure(s): {reasons}.",
            )

        # 2. Unknown mandatory invariants or uncorroborated semantic findings -> REVIEW_REQUIRED
        if det_unknowns or sem_fails or sem_unknowns:
            parts: List[str] = []
            if det_unknowns:
                parts.append(f"unknown mandatory invariant(s): {', '.join(u.policy_id for u in det_unknowns)}")
            if sem_fails:
                parts.append(f"semantic finding(s) requiring verification: {', '.join(s.policy_id for s in sem_fails)}")
            if sem_unknowns:
                parts.append(f"uncertain semantic check(s): {', '.join(s.policy_id for s in sem_unknowns)}")
            return (
                AuditVerdict.REVIEW_REQUIRED,
                risk_score,
                highest_sev,
                completeness,
                "Routed to human review due to " + "; ".join(parts) + ".",
            )

        # 3. All applicable mandatory checks PASS and no unresolved findings -> COMPLIANT
        return (
            AuditVerdict.COMPLIANT,
            risk_score,
            highest_sev,
            completeness,
            f"All {len(invariant_results)} applicable deterministic invariant(s) passed with no unresolved semantic findings.",
        )
