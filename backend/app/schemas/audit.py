from datetime import datetime
from enum import Enum
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field

from app.schemas.conversation import ConversationRecord, EvidenceRecord
from app.schemas.policy import SeverityLevel


class InvariantStatus(str, Enum):
    PASS = "PASS"
    FAIL = "FAIL"
    UNKNOWN = "UNKNOWN"
    NOT_APPLICABLE = "NOT_APPLICABLE"


class AuditVerdict(str, Enum):
    COMPLIANT = "COMPLIANT"
    REVIEW_REQUIRED = "REVIEW_REQUIRED"
    NON_COMPLIANT = "NON_COMPLIANT"


class InvariantResult(BaseModel):
    policy_id: str
    policy_name: str
    status: InvariantStatus
    severity: SeverityLevel
    is_mandatory: bool = True
    event_timestamps: List[datetime] = Field(default_factory=list)
    evidence_references: List[str] = Field(default_factory=list)
    evidence_objects: List[EvidenceRecord] = Field(default_factory=list)
    turn_references: List[int] = Field(default_factory=list)
    reasoning: str
    counterexample: Optional[str] = None
    formal_verification_status: Optional[str] = None
    recommended_remediation: Optional[str] = None
    state_trace: List[str] = Field(default_factory=list)


class SemanticFinding(BaseModel):
    policy_id: str
    verdict: InvariantStatus
    violation_category: str
    severity: SeverityLevel
    confidence_indicator: float = Field(..., ge=0.0, le=1.0, description="Uncalibrated model confidence indicator")
    evidence_quotation: str = ""
    evidence_verified_in_transcript: bool = False
    conversation_turn_reference: Optional[int] = None
    relevant_policy_reference: str = ""
    explanation: str
    recommended_action: str
    provider_name: str = "deterministic_fallback"
    evidence_object: Optional[EvidenceRecord] = None


class AuditResponse(BaseModel):
    audit_id: str
    call_id: str
    agent_id: str
    call_timestamp: datetime
    audit_timestamp: datetime
    verdict: AuditVerdict
    risk_score: float = Field(..., ge=0.0, le=100.0, description="Uncalibrated heuristic severity-weighted score")
    highest_severity: Optional[SeverityLevel] = None
    policy_version: str = "1.0.0"
    input_completeness_score: float = Field(..., ge=0.0, le=1.0)
    processing_latency_ms: float
    invariant_results: List[InvariantResult] = Field(default_factory=list)
    semantic_findings: List[SemanticFinding] = Field(default_factory=list)
    evidence_objects: List[EvidenceRecord] = Field(default_factory=list)
    investigation_trace: List[Dict[str, Any]] = Field(default_factory=list)
    formal_summary: Dict[str, Any] = Field(default_factory=dict)
    redacted_turns: List[Dict[str, Any]] = Field(default_factory=list)
    timeline_events: List[Dict[str, Any]] = Field(default_factory=list)
    tool_calls: List[Dict[str, Any]] = Field(default_factory=list)
    authorization_events: List[Dict[str, Any]] = Field(default_factory=list)
    escalation_events: List[Dict[str, Any]] = Field(default_factory=list)
    summary_reasoning: str
    is_duplicate: bool = False


class BatchAuditRequest(BaseModel):
    records: List[ConversationRecord] = Field(..., min_length=1, max_length=10000)
    run_semantic: bool = True


class BatchJobStatus(BaseModel):
    job_id: str
    status: str  # queued, processing, completed, failed
    total_records: int
    processed_records: int
    failed_records: int
    duplicate_records: int
    retry_count: int = 0
    queue_wait_ms: Optional[float] = None
    created_at: datetime
    completed_at: Optional[datetime] = None
    duration_ms: Optional[float] = None
    audit_ids: List[str] = Field(default_factory=list)
