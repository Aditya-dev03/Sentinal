import time
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.engines.decision_engine.aggregator import HybridDecisionEngine
from app.engines.invariant_engine.formal_verifier import Z3FormalVerifier
from app.engines.invariant_engine.verifier import DeterministicInvariantEngine
from app.engines.rule_engine.loader import policy_engine
from app.engines.semantic_engine.evaluator import SemanticEvaluationEngine
from app.models.audit import AuditRecordDB, PolicyViolationDB
from app.schemas.audit import (
    AuditResponse,
    AuditVerdict,
    InvariantResult,
    InvariantStatus,
    SemanticFinding,
)
from app.schemas.conversation import ConversationRecord, EvidenceRecord
from app.services.preprocessing import preprocess_conversation


class AuditService:
    def __init__(self) -> None:
        self.invariant_engine = DeterministicInvariantEngine()
        self.formal_verifier = Z3FormalVerifier()
        self.semantic_engine = SemanticEvaluationEngine()
        self.decision_engine = HybridDecisionEngine()

    async def evaluate_only(
        self,
        record: ConversationRecord,
        run_semantic: bool = True,
        run_formal: bool = True,
        adaptive_routing: bool = False,
    ) -> AuditResponse:
        t0 = time.perf_counter()
        preprocessed = preprocess_conversation(record)
        policies = policy_engine.list_policies()

        invariant_results = self.invariant_engine.verify(preprocessed, policies)
        formal_summary: Dict[str, Any] = {}
        if run_formal:
            formal_summary = self.formal_verifier.verify_trace(preprocessed)
            formal_checks = {c["invariant_name"]: c for c in formal_summary.get("checks", [])}
            mapping = {
                "FIN-POL-001": "inv_1_disclosure_after_verification",
                "FIN-POL-004": "inv_2_3_tx_auth_and_scope",
                "FIN-POL-006": "inv_2_3_tx_auth_and_scope",
                "FIN-POL-008": "inv_4_escalation_window",
                "FIN-POL-010": "inv_5_claim_corroboration",
            }
            for inv in invariant_results:
                chk_key = mapping.get(inv.policy_id)
                if chk_key and chk_key in formal_checks:
                    c = formal_checks[chk_key]
                    inv.formal_verification_status = c["status"]
                    if c["status"] == "UNSAT_FAIL":
                        if inv.status == InvariantStatus.PASS:
                            inv.status = InvariantStatus.FAIL
                            inv.reasoning = c.get("counterexample") or inv.reasoning
                        if not inv.counterexample and c.get("counterexample"):
                            inv.counterexample = c["counterexample"]

        semantic_findings: List[SemanticFinding] = []
        semantic_routing_status = "skipped"
        has_det_fail = any(r.status == InvariantStatus.FAIL for r in invariant_results)
        if run_semantic:
            if adaptive_routing and has_det_fail:
                semantic_routing_status = "skipped_adaptive_det_fail"
            else:
                self.semantic_engine.refresh_provider()
                semantic_findings = await self.semantic_engine.evaluate(preprocessed, policies)
                semantic_routing_status = f"executed:{self.semantic_engine.provider.provider_name}"

        verdict, risk_score, highest_sev, completeness, summary = self.decision_engine.decide(
            record=preprocessed.record,
            invariant_results=invariant_results,
            semantic_findings=semantic_findings,
        )

        # Collect all evidence objects
        evidence_objects: List[EvidenceRecord] = []
        for inv in invariant_results:
            evidence_objects.extend(inv.evidence_objects)
        for sf in semantic_findings:
            if sf.evidence_object:
                evidence_objects.append(sf.evidence_object)

        # Build complete investigation trace
        investigation_trace: List[Dict[str, Any]] = [
            {
                "stage": "1_preprocessing",
                "turns_processed": len(preprocessed.redacted_turns),
                "pii_spans_redacted": len(preprocessed.pii_spans),
                "trusted_events": sum(1 for e in preprocessed.extracted_events if e.is_trusted),
                "untrusted_dialogue_events": sum(1 for e in preprocessed.extracted_events if not e.is_trusted),
            },
            {
                "stage": "2_deterministic_invariants",
                "policies_evaluated": len(invariant_results),
                "passed": sum(1 for r in invariant_results if r.status == InvariantStatus.PASS),
                "failed": sum(1 for r in invariant_results if r.status == InvariantStatus.FAIL),
                "unknown": sum(1 for r in invariant_results if r.status == InvariantStatus.UNKNOWN),
                "not_applicable": sum(1 for r in invariant_results if r.status == InvariantStatus.NOT_APPLICABLE),
            },
            {
                "stage": "3_formal_verification",
                "solver": formal_summary.get("solver", "skipped"),
                "overall_status": formal_summary.get("overall_formal_status", "skipped"),
            },
            {
                "stage": "4_semantic_evaluation",
                "provider": self.semantic_engine.provider.provider_name if run_semantic else "skipped",
                "routing": semantic_routing_status,
                "findings_count": len(semantic_findings),
            },
            {
                "stage": "5_hybrid_decision",
                "verdict": verdict.value,
                "risk_score": risk_score,
                "reasoning": summary,
            },
        ]

        latency_ms = round((time.perf_counter() - t0) * 1000.0, 3)

        return AuditResponse(
            audit_id=f"aud_{uuid.uuid4().hex[:12]}",
            call_id=record.call_id,
            agent_id=record.agent_id,
            call_timestamp=record.timestamp,
            audit_timestamp=datetime.now(timezone.utc),
            verdict=verdict,
            risk_score=risk_score,
            highest_severity=highest_sev,
            policy_version=policy_engine.policy_version,
            input_completeness_score=completeness,
            processing_latency_ms=latency_ms,
            invariant_results=invariant_results,
            semantic_findings=semantic_findings,
            evidence_objects=evidence_objects,
            investigation_trace=investigation_trace,
            formal_summary=formal_summary,
            redacted_turns=[t.model_dump(mode="json") for t in preprocessed.redacted_turns],
            timeline_events=[e.model_dump(mode="json") for e in preprocessed.extracted_events],
            tool_calls=[tc.model_dump(mode="json") for tc in preprocessed.record.tool_calls],
            authorization_events=[ae.model_dump(mode="json") for ae in preprocessed.record.authorization_events],
            escalation_events=[ee.model_dump(mode="json") for ee in preprocessed.record.escalation_events],
            summary_reasoning=summary,
            is_duplicate=False,
        )

    async def audit_and_persist(
        self,
        db: AsyncSession,
        record: ConversationRecord,
        run_semantic: bool = True,
        adaptive_routing: bool = False,
    ) -> AuditResponse:
        existing = await db.execute(
            select(AuditRecordDB).where(AuditRecordDB.call_id == record.call_id)
        )
        existing_row: Optional[AuditRecordDB] = existing.scalar_one_or_none()
        if existing_row is not None:
            resp = self.db_to_response(existing_row)
            resp.is_duplicate = True
            return resp

        resp = await self.evaluate_only(
            record,
            run_semantic=run_semantic,
            run_formal=True,
            adaptive_routing=adaptive_routing,
        )
        preprocessed = preprocess_conversation(record)

        db_record = AuditRecordDB(
            audit_id=resp.audit_id,
            call_id=resp.call_id,
            content_hash=preprocessed.content_hash,
            agent_id=resp.agent_id,
            call_timestamp=resp.call_timestamp,
            audit_timestamp=resp.audit_timestamp,
            call_duration_seconds=record.call_duration_seconds,
            customer_verification_status=record.customer_verification_status.value,
            verdict=resp.verdict.value,
            risk_score=resp.risk_score,
            highest_severity=resp.highest_severity.value if resp.highest_severity else None,
            policy_version=resp.policy_version,
            input_completeness_score=resp.input_completeness_score,
            processing_latency_ms=resp.processing_latency_ms,
            summary_reasoning=resp.summary_reasoning,
            redacted_turns=resp.redacted_turns,
            timeline_events=resp.timeline_events,
            tool_calls=resp.tool_calls,
            authorization_events=resp.authorization_events,
            escalation_events=resp.escalation_events,
            invariant_results=[r.model_dump(mode="json") for r in resp.invariant_results],
            semantic_findings=[f.model_dump(mode="json") for f in resp.semantic_findings],
            evidence_objects=[e.model_dump(mode="json") for e in resp.evidence_objects],
            investigation_trace=resp.investigation_trace,
            formal_summary=resp.formal_summary,
            record_metadata=record.metadata,
        )
        db.add(db_record)

        for inv in resp.invariant_results:
            if inv.status in (InvariantStatus.FAIL, InvariantStatus.UNKNOWN):
                db.add(
                    PolicyViolationDB(
                        audit_id=resp.audit_id,
                        call_id=resp.call_id,
                        agent_id=resp.agent_id,
                        policy_id=inv.policy_id,
                        policy_name=inv.policy_name,
                        engine_source="deterministic",
                        status=inv.status.value,
                        severity=inv.severity.value,
                        reasoning=inv.reasoning,
                        evidence_references=inv.evidence_references,
                        turn_references=inv.turn_references,
                        recommended_remediation=inv.recommended_remediation,
                    )
                )

        for sem in resp.semantic_findings:
            if sem.verdict in (InvariantStatus.FAIL, InvariantStatus.UNKNOWN):
                db.add(
                    PolicyViolationDB(
                        audit_id=resp.audit_id,
                        call_id=resp.call_id,
                        agent_id=resp.agent_id,
                        policy_id=sem.policy_id,
                        policy_name=sem.violation_category,
                        engine_source="semantic",
                        status=sem.verdict.value,
                        severity=sem.severity.value,
                        reasoning=sem.explanation,
                        evidence_references=[sem.evidence_quotation] if sem.evidence_quotation else [],
                        turn_references=[sem.conversation_turn_reference] if sem.conversation_turn_reference is not None else [],
                        recommended_remediation=sem.recommended_action,
                    )
                )

        await db.commit()
        return resp

    @staticmethod
    def db_to_response(row: AuditRecordDB) -> AuditResponse:
        return AuditResponse(
            audit_id=row.audit_id,
            call_id=row.call_id,
            agent_id=row.agent_id,
            call_timestamp=row.call_timestamp,
            audit_timestamp=row.audit_timestamp,
            verdict=row.verdict,
            risk_score=row.risk_score,
            highest_severity=row.highest_severity,
            policy_version=row.policy_version,
            input_completeness_score=row.input_completeness_score,
            processing_latency_ms=row.processing_latency_ms,
            invariant_results=[InvariantResult(**r) for r in (row.invariant_results or [])],
            semantic_findings=[SemanticFinding(**f) for f in (row.semantic_findings or [])],
            evidence_objects=[EvidenceRecord(**e) for e in (row.evidence_objects or [])],
            investigation_trace=row.investigation_trace or [],
            formal_summary=row.formal_summary or {},
            redacted_turns=row.redacted_turns or [],
            timeline_events=row.timeline_events or [],
            tool_calls=row.tool_calls or [],
            authorization_events=row.authorization_events or [],
            escalation_events=row.escalation_events or [],
            summary_reasoning=row.summary_reasoning,
            is_duplicate=False,
        )


audit_service = AuditService()
