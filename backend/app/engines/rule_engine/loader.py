from pathlib import Path
from typing import Dict, List, Optional
import yaml

from app.core.config import settings
from app.schemas.policy import PolicyCreateRequest, PolicyDefinition


class PolicyEngine:
    def __init__(self, policies_dir: Optional[str] = None) -> None:
        candidate = Path(policies_dir or settings.POLICIES_DIR)
        if not candidate.exists():
            repo_policies = Path(__file__).resolve().parents[4] / "policies"
            if repo_policies.exists():
                candidate = repo_policies
        self.policies_dir = candidate
        self._policies: Dict[str, PolicyDefinition] = {}
        self.policy_version: str = "1.0.0"
        self.load_policies()

    def load_policies(self) -> None:
        self._policies.clear()
        if not self.policies_dir.exists():
            return
        for yaml_file in sorted(self.policies_dir.glob("*.yaml")):
            with open(yaml_file, "r", encoding="utf-8") as f:
                data = yaml.safe_load(f) or {}
            self.policy_version = str(data.get("version", "1.0.0"))
            for item in data.get("policies", []):
                policy = PolicyDefinition(**item)
                self._policies[policy.policy_id] = policy

    def list_policies(self) -> List[PolicyDefinition]:
        return list(self._policies.values())

    def get_policy(self, policy_id: str) -> Optional[PolicyDefinition]:
        return self._policies.get(policy_id)

    def add_policy(self, req: PolicyCreateRequest) -> PolicyDefinition:
        policy = PolicyDefinition(
            policy_id=req.policy_id,
            name=req.name,
            description=req.description,
            industry=req.industry,
            severity=req.severity,
            rule_type=req.rule_type,
            is_mandatory=req.is_mandatory,
            is_demonstration=True,
            version=self.policy_version,
            applicability_conditions=req.applicability_conditions,
            verification_logic=req.verification_logic,
            required_evidence=req.required_evidence,
            recommended_remediation=req.recommended_remediation,
        )
        self._policies[policy.policy_id] = policy
        return policy


policy_engine = PolicyEngine()
