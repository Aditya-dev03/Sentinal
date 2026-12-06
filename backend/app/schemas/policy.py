from enum import Enum
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field


class SeverityLevel(str, Enum):
    LOW = "Low"
    MEDIUM = "Medium"
    HIGH = "High"
    CRITICAL = "Critical"


class RuleType(str, Enum):
    DETERMINISTIC_INVARIANT = "deterministic_invariant"
    SEMANTIC = "semantic"
    HYBRID = "hybrid"


class PolicyDefinition(BaseModel):
    policy_id: str = Field(..., min_length=3, max_length=64)
    name: str = Field(..., min_length=3, max_length=200)
    description: str
    industry: str = "financial_services"
    severity: SeverityLevel
    rule_type: RuleType
    is_mandatory: bool = True
    is_demonstration: bool = True
    version: str = "1.0.0"
    applicability_conditions: Dict[str, Any] = Field(default_factory=dict)
    verification_logic: Dict[str, Any] = Field(default_factory=dict)
    required_evidence: List[str] = Field(default_factory=list)
    recommended_remediation: str


class PolicyCreateRequest(BaseModel):
    policy_id: str = Field(..., min_length=3, max_length=64)
    name: str = Field(..., min_length=3, max_length=200)
    description: str
    industry: str = "financial_services"
    severity: SeverityLevel
    rule_type: RuleType = RuleType.DETERMINISTIC_INVARIANT
    is_mandatory: bool = True
    applicability_conditions: Dict[str, Any] = Field(default_factory=dict)
    verification_logic: Dict[str, Any] = Field(default_factory=dict)
    required_evidence: List[str] = Field(default_factory=list)
    recommended_remediation: str
