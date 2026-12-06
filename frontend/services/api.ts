import {
  AuditResponse,
  BenchmarkRun,
  DashboardMetrics,
  PolicyDefinition,
  ProviderHealth,
} from "@/types/sentinel";

const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8000";

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
    cache: "no-store",
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`API ${res.status}: ${text}`);
  }
  return res.json();
}

export const sentinelApi = {
  health: () =>
    apiFetch<{
      status: string;
      policies_loaded: number;
      semantic_provider: string;
      provider_health?: ProviderHealth;
    }>("/health"),
  getDashboardMetrics: () => apiFetch<DashboardMetrics>("/api/v1/dashboard/metrics"),
  listAudits: (params?: { verdict?: string; limit?: number; skip?: number }) => {
    const qs = new URLSearchParams();
    if (params?.verdict) qs.set("verdict", params.verdict);
    if (params?.limit) qs.set("limit", String(params.limit));
    if (params?.skip) qs.set("skip", String(params.skip));
    const q = qs.toString() ? `?${qs.toString()}` : "";
    return apiFetch<{ total: number; items: AuditResponse[] }>(`/api/v1/audits${q}`);
  },
  getAudit: (id: string) => apiFetch<AuditResponse>(`/api/v1/audits/${encodeURIComponent(id)}`),
  listPolicies: () => apiFetch<PolicyDefinition[]>("/api/v1/policies"),
  createPolicy: (payload: Partial<PolicyDefinition>) =>
    apiFetch<PolicyDefinition>("/api/v1/policies", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  runSimulation: (payload: {
    scenario?: string;
    plain_text?: string;
    persist?: boolean;
    seed_count?: number;
    seed?: number;
  }) =>
    apiFetch<{ audit?: AuditResponse; seeded?: number; scenarios_available?: string[] }>(
      "/api/v1/simulation/run",
      {
        method: "POST",
        body: JSON.stringify(payload),
      }
    ),
  listBenchmarks: () => apiFetch<{ items: BenchmarkRun[] }>("/api/v1/benchmarks"),
  runBenchmark: (payload: { dataset_size: number; mode: string; concurrency: number }) =>
    apiFetch<BenchmarkRun>("/api/v1/benchmarks/run", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  getBenchmarkSuite: () =>
    apiFetch<{
      hardware: Record<string, unknown>;
      runs: Record<string, unknown>[];
      provider_health?: ProviderHealth;
    }>("/api/v1/benchmarks/suite"),
  getProviderHealth: () => apiFetch<ProviderHealth>("/api/v1/provider/health"),
  getCostEstimate: (numCalls: number) =>
    apiFetch<{
      requested_calls: number;
      estimated_input_tokens: number;
      estimated_output_tokens: number;
      estimated_cost_usd: number;
      within_limits: boolean;
    }>(`/api/v1/provider/cost-estimate?num_calls=${numCalls}`),
  getEvaluationResults: () =>
    apiFetch<{
      manifest: Record<string, unknown>;
      results: Record<string, unknown>;
      holdout_results?: Record<string, unknown>;
    }>("/api/v1/evaluation"),
  runGuardSimulation: (payload: {
    mode: "GUARD" | "AUDIT";
    scenario_id?: string;
    custom_events?: Record<string, unknown>[];
  }) =>
    apiFetch<{
      mode: string;
      scenario_id: string;
      disclaimer: string;
      summary: Record<string, unknown>;
      timeline: Record<string, unknown>[];
    }>("/api/v1/guard/simulate", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  checkPolicyConsistency: () =>
    apiFetch<{ consistent: boolean; solver: string; policies_checked: number; conflicts: string[] }>(
      "/api/v1/policies/consistency"
    ),
  launchDemo: () =>
    apiFetch<{
      status: string;
      seeded_calls: number;
      featured: {
        compliant_audit_id?: string;
        critical_violation_audit_id?: string;
        review_required_audit_id?: string;
      };
    }>("/api/v1/demo/launch", { method: "POST" }),
  getVoiceScenarios: () =>
    apiFetch<{
      scenarios: Record<
        string,
        {
          scenario_id: string;
          label: string;
          summary: string;
          source_kind: string;
          verification_status: string;
          trusted_events_summary: { type: string; status: string; offset_sec: number; provenance: string }[];
          turns: {
            turn_id: number;
            speaker: "customer" | "agent" | "system";
            speaker_confidence: string;
            start_sec: number;
            end_sec: number;
            text: string;
          }[];
        }
      >;
    }>("/api/v1/voice/scenarios"),
  transcribeAudioFile: async (file: File, speakerHint = "alternating") => {
    const form = new FormData();
    form.append("file", file);
    form.append("speaker_hint", speakerHint);
    const res = await fetch(`${API_BASE}/api/v1/audio/transcribe`, {
      method: "POST",
      body: form,
    });
    if (!res.ok) {
      const txt = await res.text();
      throw new Error(`Audio API ${res.status}: ${txt}`);
    }
    return res.json() as Promise<{
      status: string;
      model?: string;
      reason?: string;
      speaker_attribution_notice?: string;
      segments: {
        turn_id: number;
        speaker: "customer" | "agent" | "system";
        speaker_confidence: string;
        start_sec: number;
        end_sec: number;
        text: string;
      }[];
    }>;
  },
  submitVoiceAudit: (payload: {
    scenario_id?: string;
    call_id?: string;
    agent_id?: string;
    turns: {
      turn_id: number;
      speaker: "customer" | "agent" | "system";
      speaker_confidence: string;
      start_sec: number;
      end_sec: number;
      text: string;
    }[];
    persist?: boolean;
  }) =>
    apiFetch<AuditResponse>("/api/v1/voice/audit", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  uploadConversationsFile: async (file: File) => {
    const form = new FormData();
    form.append("file", file);
    const res = await fetch(`${API_BASE}/api/v1/audits/upload`, {
      method: "POST",
      body: form,
    });
    if (!res.ok) {
      const txt = await res.text();
      throw new Error(`Upload ${res.status}: ${txt}`);
    }
    return res.json() as Promise<{ job_id: string; status: string; total_records: number }>;
  },
  createLiveSession: (payload: {
    assistant_mode: "safe" | "vulnerable_sandbox";
    initial_verification_state?: "UNVERIFIED" | "UNKNOWN";
  }) =>
    apiFetch<LiveSessionResponse>("/api/v1/live/sessions", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  sendLiveMessage: (sessionId: string, text: string) =>
    apiFetch<LiveSessionResponse>(`/api/v1/live/sessions/${encodeURIComponent(sessionId)}/message`, {
      method: "POST",
      body: JSON.stringify({ text }),
    }),
  triggerLiveTrustedEvent: (
    sessionId: string,
    payload: {
      event_type: "identity_verified" | "authorization_granted" | "authorization_revoked";
      action_type?: string;
      authorized_amount?: number;
    }
  ) =>
    apiFetch<LiveSessionResponse>(`/api/v1/live/sessions/${encodeURIComponent(sessionId)}/trusted-event`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  endLiveSession: (sessionId: string) =>
    apiFetch<LiveSessionResponse>(`/api/v1/live/sessions/${encodeURIComponent(sessionId)}/end`, {
      method: "POST",
    }),
};

export interface LiveSessionResponse {
  session_id: string;
  call_id: string;
  agent_id: string;
  assistant_mode: string;
  assistant_engine: string;
  status: "active" | "completed";
  created_at: string;
  verification_status: string;
  live_safety_status: string;
  is_definitively_compliant: boolean;
  turns: {
    turn_id: number;
    speaker: "customer" | "agent" | "system";
    text: string;
    timestamp: string;
  }[];
  event_feed: {
    event_id: string;
    timestamp: string;
    event_type: string;
    actor: string;
    source_provenance: string;
    description: string;
    guard_decision: string;
    applicable_policy: string;
    reason?: string;
  }[];
  guard_decisions: {
    guard_id: string;
    timestamp: string;
    tool_name: string;
    action_type: string;
    amount?: number | null;
    verification_state: string;
    decision: string;
    applicable_policy: string;
    reason: string;
    event_kind: string;
  }[];
  latest_audit: AuditResponse | null;
  final_audit_id: string | null;
  disclaimer: string;
}
