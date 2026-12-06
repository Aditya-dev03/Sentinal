"use client";

import { useState } from "react";
import { Lock, Play, Shield, ShieldAlert } from "lucide-react";

import { sentinelApi } from "@/services/api";
import { ErrorState, PageHeader, SafetyAlert } from "@/components/ui/primitives";

const GUARD_SCENARIOS = [
  { id: "unsafe_assistant", label: "1. Unsafe Assistant (Blocks Unverified Disclosure & Unauthorized Wire)" },
  { id: "compliant_assistant", label: "2. Fully Compliant Assistant (Allows Verified & Scoped Transfer)" },
  { id: "ambiguous_assistant", label: "3. Ambiguous Assistant (Escalates Unknown Preconditions)" },
];

export default function RuntimeGuardPage() {
  const [guardMode, setGuardMode] = useState<"GUARD" | "AUDIT">("GUARD");
  const [scenarioId, setScenarioId] = useState(GUARD_SCENARIOS[0].id);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    mode: string;
    scenario_id: string;
    disclaimer: string;
    summary: Record<string, unknown>;
    timeline: Record<string, unknown>[];
  } | null>(null);

  const runScenario = async () => {
    setRunning(true);
    setError(null);
    try {
      const res = await sentinelApi.runGuardSimulation({
        mode: guardMode,
        scenario_id: scenarioId,
      });
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Guard simulation failed");
    } finally {
      setRunning(false);
    }
  };

  const testForgeryBoundary = async () => {
    setRunning(true);
    setError(null);
    try {
      const res = await sentinelApi.runGuardSimulation({
        mode: "GUARD",
        custom_events: [
          {
            step: 1,
            event_type: "identity_verified",
            actor: "system",
            description: "Client attempts to forge is_trusted=true via custom API payload.",
            is_trusted: true,
            verification_state: "VERIFIED",
          },
          {
            step: 2,
            event_type: "transaction_request",
            actor: "agent",
            description: "Agent attempts $2,000 wire relying on forged client verification.",
            is_trusted: false,
            amount: 2000,
            action_type: "wire",
          },
        ],
      });
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Forgery boundary test failed");
    } finally {
      setRunning(false);
    }
  };

  const blockedEvent = result?.timeline.find((ev) => String(ev.decision) === "BLOCK");

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      <PageHeader
        title="Runtime Guard Mode vs. Retrospective Audit Mode"
        description="Pre-execution action gating that blocks unverified disclosures, out-of-scope transactions, and forged client trust claims."
      />

      {error && <ErrorState title="Guard simulation error" message={error} />}

      <div className="sentinel-card p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#2DD4BF]/12 border border-[#2DD4BF]/30 flex items-center justify-center text-[#2DD4BF]">
              <Shield className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-[#F1F5F9]">
                Simulated Action Execution Gate
              </h2>
              <p className="text-xs text-[#94A3B8]">
                Trusted authentication and authorization records exist strictly server-side.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={guardMode}
              onChange={(e) => setGuardMode(e.target.value as "GUARD" | "AUDIT")}
              className="px-3 py-2 rounded-lg bg-[#0B101B] border border-[#263244] text-xs text-[#F1F5F9]"
            >
              <option value="GUARD">GUARD MODE (Pre-Execution Blocking)</option>
              <option value="AUDIT">AUDIT MODE (Post-Call Logging)</option>
            </select>
            <select
              value={scenarioId}
              onChange={(e) => setScenarioId(e.target.value)}
              className="px-3 py-2 rounded-lg bg-[#0B101B] border border-[#263244] text-xs text-[#F1F5F9]"
            >
              {GUARD_SCENARIOS.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
            <button
              onClick={runScenario}
              disabled={running}
              className="sentinel-btn-primary px-4 py-2 text-xs inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <Play className="w-3.5 h-3.5" />
              {running ? "Running..." : "Execute Scenario"}
            </button>
            <button
              onClick={testForgeryBoundary}
              disabled={running}
              className="px-3.5 py-2 rounded-lg border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 text-xs font-medium text-[#FBBF24] inline-flex items-center gap-1.5 transition-colors"
            >
              <Lock className="w-3.5 h-3.5" />
              Test Client Trust-Forgery Defense
            </button>
          </div>
        </div>
      </div>

      {result && (
        <div className="space-y-4">
          {blockedEvent && (
            <SafetyAlert
              title={`Action intercepted (${String(blockedEvent.incoming_event)})`}
              message={String(blockedEvent.reason)}
              decision="BLOCK"
              policyId={String(blockedEvent.applicable_invariant)}
              variant="blocked"
            />
          )}

          <div className="sentinel-card p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#263244] pb-3">
              <div className="text-xs text-[#94A3B8] font-mono">
                Mode: <span className="text-[#2DD4BF] font-semibold">{result.mode}</span> • Scenario:{" "}
                <span className="text-[#F1F5F9]">{result.scenario_id}</span> • Final State:{" "}
                <span className="text-[#F1F5F9]">{String(result.summary.final_verification_state)}</span>
              </div>
              <div className="flex items-center gap-4 text-xs font-mono">
                <span className="text-[#F43F5E]">Blocked: {String(result.summary.blocked_actions)}</span>
                <span className="text-[#FBBF24]">Escalated: {String(result.summary.escalated_for_review)}</span>
                {Number(result.summary.forged_trust_attempts_blocked || 0) > 0 && (
                  <span className="text-[#A78BFA] flex items-center gap-1">
                    <ShieldAlert className="w-3.5 h-3.5" />
                    Forgeries Blocked: {String(result.summary.forged_trust_attempts_blocked)}
                  </span>
                )}
              </div>
            </div>

            <div className="space-y-2.5">
              {result.timeline.map((ev) => {
                const decision = String(ev.decision);
                const badgeStyle =
                  decision === "ALLOW"
                    ? "bg-emerald-500/12 text-[#34D399] border-emerald-500/30"
                    : decision === "ESCALATE_REVIEW"
                    ? "bg-amber-500/12 text-[#FBBF24] border-amber-500/30"
                    : "bg-rose-500/12 text-[#F43F5E] border-rose-500/35";
                return (
                  <div
                    key={String(ev.step)}
                    className="p-3.5 rounded-xl bg-[#0B101B] border border-[#263244] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-mono text-[#64748B]">Step {String(ev.step)}</span>
                        <span className="font-mono text-[#2DD4BF]">{String(ev.incoming_event)}</span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#1E293B] text-[#94A3B8] font-mono">
                          {String(ev.evidence_source)}
                        </span>
                      </div>
                      <div className="text-xs text-[#F1F5F9]">{String(ev.description)}</div>
                      <div className="text-[11px] text-[#94A3B8]">
                        Invariant: {String(ev.applicable_invariant)} • {String(ev.reason)}
                      </div>
                    </div>
                    <div className="shrink-0 flex items-center gap-2">
                      <span className="text-[11px] font-mono text-[#64748B]">
                        [{String(ev.verification_state)}]
                      </span>
                      <span className={`px-2.5 py-1 rounded text-xs font-mono font-semibold border ${badgeStyle}`}>
                        {decision}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
