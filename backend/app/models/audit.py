from datetime import datetime, timezone
from sqlalchemy import Boolean, Column, DateTime, Float, Integer, JSON, String, Text, ForeignKey
from sqlalchemy.orm import relationship

from app.database.session import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class AuditRecordDB(Base):
    __tablename__ = "audit_records"

    audit_id = Column(String(64), primary_key=True, index=True)
    call_id = Column(String(128), unique=True, nullable=False, index=True)
    content_hash = Column(String(64), nullable=False, index=True)
    agent_id = Column(String(128), nullable=False, index=True)
    call_timestamp = Column(DateTime(timezone=True), nullable=False, index=True)
    audit_timestamp = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    call_duration_seconds = Column(Float, nullable=False, default=0.0)
    customer_verification_status = Column(String(32), nullable=False, default="UNKNOWN")

    verdict = Column(String(32), nullable=False, index=True)  # COMPLIANT, REVIEW_REQUIRED, NON_COMPLIANT
    risk_score = Column(Float, nullable=False, default=0.0)
    highest_severity = Column(String(32), nullable=True, index=True)
    policy_version = Column(String(32), nullable=False, default="1.0.0")
    input_completeness_score = Column(Float, nullable=False, default=1.0)
    processing_latency_ms = Column(Float, nullable=False, default=0.0)
    summary_reasoning = Column(Text, nullable=False)

    redacted_turns = Column(JSON, nullable=False, default=list)
    timeline_events = Column(JSON, nullable=False, default=list)
    tool_calls = Column(JSON, nullable=False, default=list)
    authorization_events = Column(JSON, nullable=False, default=list)
    escalation_events = Column(JSON, nullable=False, default=list)
    invariant_results = Column(JSON, nullable=False, default=list)
    semantic_findings = Column(JSON, nullable=False, default=list)
    evidence_objects = Column(JSON, nullable=False, default=list)
    investigation_trace = Column(JSON, nullable=False, default=list)
    formal_summary = Column(JSON, nullable=False, default=dict)
    record_metadata = Column(JSON, nullable=False, default=dict)

    violations = relationship("PolicyViolationDB", back_populates="audit", cascade="all, delete-orphan")


class PolicyViolationDB(Base):
    __tablename__ = "policy_violations"

    id = Column(Integer, primary_key=True, autoincrement=True)
    audit_id = Column(String(64), ForeignKey("audit_records.audit_id", ondelete="CASCADE"), nullable=False, index=True)
    call_id = Column(String(128), nullable=False, index=True)
    agent_id = Column(String(128), nullable=False, index=True)
    policy_id = Column(String(64), nullable=False, index=True)
    policy_name = Column(String(200), nullable=False)
    engine_source = Column(String(32), nullable=False)  # deterministic | semantic
    status = Column(String(32), nullable=False, index=True)  # FAIL | UNKNOWN
    severity = Column(String(32), nullable=False, index=True)
    reasoning = Column(Text, nullable=False)
    evidence_references = Column(JSON, nullable=False, default=list)
    turn_references = Column(JSON, nullable=False, default=list)
    recommended_remediation = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    audit = relationship("AuditRecordDB", back_populates="violations")


class BatchJobDB(Base):
    __tablename__ = "batch_jobs"

    job_id = Column(String(64), primary_key=True, index=True)
    status = Column(String(32), nullable=False, index=True)
    total_records = Column(Integer, nullable=False, default=0)
    processed_records = Column(Integer, nullable=False, default=0)
    failed_records = Column(Integer, nullable=False, default=0)
    duplicate_records = Column(Integer, nullable=False, default=0)
    retry_count = Column(Integer, nullable=False, default=0)
    queue_wait_ms = Column(Float, nullable=True)
    audit_ids = Column(JSON, nullable=False, default=list)
    error_messages = Column(JSON, nullable=False, default=list)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    completed_at = Column(DateTime(timezone=True), nullable=True)
    duration_ms = Column(Float, nullable=True)


class PolicyDB(Base):
    __tablename__ = "policies"

    policy_id = Column(String(64), primary_key=True, index=True)
    name = Column(String(200), nullable=False)
    description = Column(Text, nullable=False)
    industry = Column(String(64), nullable=False, default="financial_services")
    severity = Column(String(32), nullable=False)
    rule_type = Column(String(32), nullable=False)
    is_mandatory = Column(Boolean, nullable=False, default=True)
    is_demonstration = Column(Boolean, nullable=False, default=True)
    version = Column(String(32), nullable=False, default="1.0.0")
    applicability_conditions = Column(JSON, nullable=False, default=dict)
    verification_logic = Column(JSON, nullable=False, default=dict)
    required_evidence = Column(JSON, nullable=False, default=list)
    recommended_remediation = Column(Text, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class BenchmarkRunDB(Base):
    __tablename__ = "benchmark_runs"

    run_id = Column(String(64), primary_key=True, index=True)
    mode = Column(String(64), nullable=False)  # deterministic_only | hybrid_with_fallback | hybrid_with_llm
    dataset_size = Column(Integer, nullable=False)
    calls_per_second = Column(Float, nullable=False)
    avg_latency_ms = Column(Float, nullable=False)
    p95_latency_ms = Column(Float, nullable=False)
    failed_audit_pct = Column(Float, nullable=False)
    queue_duration_ms = Column(Float, nullable=False)
    estimated_daily_capacity = Column(Integer, nullable=False)
    is_simulated = Column(Boolean, nullable=False, default=False)
    notes = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
