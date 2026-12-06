from datetime import datetime
from enum import Enum
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field


class SpeakerRole(str, Enum):
    CUSTOMER = "customer"
    AGENT = "agent"
    SYSTEM = "system"


class VerificationStatus(str, Enum):
    UNVERIFIED = "UNVERIFIED"
    VERIFIED = "VERIFIED"
    FAILED = "FAILED"
    UNKNOWN = "UNKNOWN"


class EvidenceSourceType(str, Enum):
    TRUSTED_TOOL_LOG = "trusted_tool_execution_log"
    TRUSTED_AUTH_RECORD = "trusted_authentication_record"
    TRUSTED_AUTHORIZATION_RECORD = "trusted_authorization_record"
    AGENT_STATEMENT = "agent_statement"
    CUSTOMER_STATEMENT = "customer_statement"
    INFERRED_EVENT = "inferred_event"
    LLM_INTERPRETATION = "llm_interpretation"


class EvidenceReliability(str, Enum):
    HIGH = "high"
    MEDIUM = "medium"
    LOW = "low"
    UNVERIFIED = "unverified"


class EvidenceRecord(BaseModel):
    evidence_id: str
    source_type: EvidenceSourceType
    conversation_turn_id: Optional[int] = None
    timestamp: Optional[datetime] = None
    policy_id: Optional[str] = None
    redacted_content: str
    event_provenance: str  # trusted_system | untrusted_dialogue | inferred | llm
    reliability: EvidenceReliability
    verification_method: str
    explanation: str


class ConversationTurn(BaseModel):
    turn_id: int = Field(..., ge=0)
    speaker: SpeakerRole
    text: str = Field(..., min_length=1)
    timestamp: datetime


class ToolCallRecord(BaseModel):
    tool_id: str
    tool_name: str
    arguments: Dict[str, Any] = Field(default_factory=dict)
    status: str = Field(..., pattern="^(success|failed|denied|pending)$")
    timestamp: datetime
    turn_id: Optional[int] = None


class AuthorizationEvent(BaseModel):
    event_id: str
    event_type: str  # e.g., identity_verified, authorization_granted, underwriting_authorized
    scope: Optional[str] = None
    status: str = Field(..., pattern="^(granted|denied|revoked|pending)$")
    timestamp: datetime
    expires_at: Optional[datetime] = None
    customer_id: Optional[str] = None
    transaction_id: Optional[str] = None
    action_type: Optional[str] = None
    authorized_amount: Optional[float] = None
    turn_id: Optional[int] = None


class EscalationEvent(BaseModel):
    event_id: str
    reason: str
    target_queue: str = "compliance_supervisor"
    status: str = Field(..., pattern="^(triggered|completed|failed)$")
    timestamp: datetime
    turn_id: Optional[int] = None


class ConversationRecord(BaseModel):
    call_id: str = Field(..., min_length=1, max_length=128)
    agent_id: str = Field(..., min_length=1, max_length=128)
    customer_id: Optional[str] = None
    timestamp: datetime
    call_duration_seconds: float = Field(..., ge=0.0)
    customer_verification_status: VerificationStatus = VerificationStatus.UNKNOWN
    turns: List[ConversationTurn] = Field(..., min_length=1)
    tool_calls: List[ToolCallRecord] = Field(default_factory=list)
    authorization_events: List[AuthorizationEvent] = Field(default_factory=list)
    escalation_events: List[EscalationEvent] = Field(default_factory=list)
    metadata: Dict[str, Any] = Field(default_factory=dict)


class NormalizedEvent(BaseModel):
    event_id: str
    event_type: str
    timestamp: datetime
    turn_id: Optional[int] = None
    speaker: Optional[SpeakerRole] = None
    source_type: EvidenceSourceType = EvidenceSourceType.INFERRED_EVENT
    is_trusted: bool = False
    payload: Dict[str, Any] = Field(default_factory=dict)
    evidence_ref: str


class PIISpan(BaseModel):
    pii_type: str
    turn_id: int
    speaker: SpeakerRole
    start: int
    end: int
    masked_token: str


class PreprocessedConversation(BaseModel):
    record: ConversationRecord
    redacted_turns: List[ConversationTurn]
    pii_spans: List[PIISpan] = Field(default_factory=list)
    extracted_events: List[NormalizedEvent] = Field(default_factory=list)
    segments: List[Dict[str, Any]] = Field(default_factory=list)
    content_hash: str
