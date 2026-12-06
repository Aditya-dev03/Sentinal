export type AuditVerdict = "COMPLIANT" | "REVIEW_REQUIRED" | "NON_COMPLIANT";
export type InvariantStatus = "PASS" | "FAIL" | "UNKNOWN" | "NOT_APPLICABLE";
export type SeverityLevel = "Low" | "Medium" | "High" | "Critical";

export interface EvidenceRecord {
  evidence_id: string;
  source_type: string;
  conversation_turn_id?: number | null;
  timestamp?: string | null;
  policy_id?: string | null;
  redacted_content: string;
  event_provenance: string;
  reliability: string;
  verification_method: string;
  explanation: string;
}

export interface InvariantResult {
  policy_id: string;
  policy_name: string;
  status: InvariantStatus;
  severity: SeverityLevel;
  is_mandatory: boolean;
  event_timestamps: string[];
  evidence_references: string[];
  evidence_objects?: EvidenceRecord[];
  turn_references: number[];
  reasoning: string;
  counterexample?: string | null;
  formal_verification_status?: string | null;
  recommended_remediation?: string | null;
  state_trace: string[];
}

export interface SemanticFinding {
  policy_id: string;
  verdict: InvariantStatus;
  violation_category: string;
  severity: SeverityLevel;
  confidence_indicator: number;
  evidence_quotation: string;
  evidence_verified_in_transcript: boolean;
  conversation_turn_reference?: number | null;
  relevant_policy_reference?: string;
  explanation: string;
  recommended_action: string;
  provider_name: string;
}

export interface ProviderHealth {
  active_provider: string;
  configured_provider: string;
  selected_model: string;
  configured_model?: string;
  configured_gemini_model?: string;
  configured_openai_model: string;
  free_tier?: boolean;
  mode: string;
  api_key_configured: boolean;
  api_available: boolean | null;
  semantic_requests_processed: number;
  cache_hits: number;
  input_tokens: number;
  output_tokens: number;
  total_tokens: number;
  estimated_cost_usd: number;
  avg_semantic_latency_ms: number;
  api_failure_rate_pct: number;
  last_error_category?: string | null;
  max_concurrency: number;
  max_eval_requests_per_run: number;
  max_estimated_cost_usd: number;
}

export interface ConversationTurn {
  turn_id: number;
  speaker: "customer" | "agent" | "system";
  text: string;
  timestamp: string;
}

export interface AuditResponse {
  audit_id: string;
  call_id: string;
  agent_id: string;
  call_timestamp: string;
  audit_timestamp: string;
  verdict: AuditVerdict;
  risk_score: number;
  highest_severity?: SeverityLevel | null;
  policy_version: string;
  input_completeness_score: number;
  processing_latency_ms: number;
  invariant_results: InvariantResult[];
  semantic_findings: SemanticFinding[];
  evidence_objects?: EvidenceRecord[];
  investigation_trace?: Record<string, unknown>[];
  formal_summary?: {
    solver?: string;
    bounded_scope_note?: string;
    overall_formal_status?: string;
    checks?: {
      invariant_name: string;
      status: string;
      counterexample?: string | null;
      solver_used?: string;
    }[];
  };
  redacted_turns: ConversationTurn[];
  timeline_events: Record<string, unknown>[];
  tool_calls: Record<string, unknown>[];
  authorization_events: Record<string, unknown>[];
  escalation_events: Record<string, unknown>[];
  summary_reasoning: string;
  is_duplicate: boolean;
}

export interface DashboardMetrics {
  total_calls_audited: number;
  compliant_calls: number;
  non_compliant_calls: number;
  calls_requiring_review: number;
  compliance_rate_pct: number;
  violations_detected: number;
  critical_violations: number;
  avg_processing_latency_ms: number;
  measured_throughput_cps: number | null;
  violation_distribution: {
    policy_id: string;
    policy_name: string;
    severity: string;
    count: number;
  }[];
  severity_distribution: { severity: string; count: number }[];
  recent_incidents: {
    audit_id: string;
    call_id: string;
    agent_id: string;
    verdict: AuditVerdict;
    risk_score: number;
    highest_severity: string | null;
    summary_reasoning: string;
    audit_timestamp: string;
  }[];
  verdict_breakdown: { name: string; value: number }[];
  provider_health?: ProviderHealth;
}

export interface PolicyDefinition {
  policy_id: string;
  name: string;
  description: string;
  industry: string;
  severity: SeverityLevel;
  rule_type: "deterministic_invariant" | "semantic" | "hybrid";
  is_mandatory: boolean;
  is_demonstration: boolean;
  version: string;
  applicability_conditions: Record<string, unknown>;
  verification_logic: Record<string, unknown>;
  required_evidence: string[];
  recommended_remediation: string;
}

export interface BenchmarkRun {
  run_id: string;
  mode: string;
  dataset_size: number;
  calls_per_second: number;
  avg_latency_ms: number;
  p95_latency_ms: number;
  failed_audit_pct: number;
  queue_duration_ms: number;
  estimated_daily_capacity: number;
  is_simulated: boolean;
  notes?: string;
  created_at?: string;
}
