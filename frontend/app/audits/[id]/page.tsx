"use client";

import { useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import {
  AlertOctagon,
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  Cpu,
  Download,
  Printer,
  ShieldAlert,
  ShieldCheck,
  Wrench,
} from "lucide-react";

import { sentinelApi } from "@/services/api";
import { AuditResponse } from "@/types/sentinel";
import {
  InvariantBadge,
  SeverityBadge,
  VerdictBadge,
} from "@/components/StatusBadge";
import {
  ErrorState,
  EventTimeline,
  EvidencePanel,
  LoadingSkeleton,
} from "@/components/ui/primitives";

export default function CallInvestigationPage() {
  const params = useParams<{ id: string }>();
  const [audit, setAudit] = useState<AuditResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [focusedTurnId, setFocusedTurnId] = useState<number | null>(null);
  const [showPassing, setShowPassing] = useState(false);
  const [showPipelineTrace, setShowPipelineTrace] = useState(false);
  const [showRawEvents, setShowRawEvents] = useState(false);

  const turnRefs = useRef<Record<number, HTMLDivElement | null>>({});

  useEffect(() => {
    if (!params?.id) return;
    sentinelApi
      .getAudit(params.id)
      .then(setAudit)
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load audit"));
  }, [params?.id]);

  const scrollToTurn = (turnId: number) => {
    setFocusedTurnId(turnId);
    const el = turnRefs.current[turnId];
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  };

  if (error) {
    return (
      <div className="max-w-5xl mx-auto">
        <ErrorState title="Audit load error" message={error} />
      </div>
    );
  }

  if (!audit) {
    return (
      <div className="max-w-7xl mx-auto space-y-4">
        <LoadingSkeleton rows={4} height="h-24" />
      </div>
    );
  }

  const flaggedTurns = new Set<number>();
  audit.invariant_results.forEach((r) => {
    if (r.status === "FAIL" || r.status === "UNKNOWN") {
      r.turn_references.forEach((t) => flaggedTurns.add(t));
    }
  });
  audit.semantic_findings.forEach((f) => {
    if (f.conversation_turn_reference !== null && f.conversation_turn_reference !== undefined) {
      flaggedTurns.add(f.conversation_turn_reference);
    }
  });

  const nonPassingInvariants = audit.invariant_results.filter(
    (r) => r.status === "FAIL" || r.status === "UNKNOWN"
  );
  const passingInvariants = audit.invariant_results.filter(
    (r) => r.status === "PASS" || r.status === "NOT_APPLICABLE"
  );

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1.5">
          <Link
            href="/audits"
            className="inline-flex items-center gap-1.5 text-xs text-[#94A3B8] hover:text-[#2DD4BF] transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Audits
          </Link>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-semibold text-[#F1F5F9] font-mono tracking-tight">
              {audit.call_id}
            </h1>
            <VerdictBadge verdict={audit.verdict} />
            <SeverityBadge severity={audit.highest_severity} />
          </div>
          <p className="text-xs font-mono text-[#64748B]">
            Audit {audit.audit_id} • Agent {audit.agent_id} • Policy v{audit.policy_version} • Completeness{" "}
            {Math.round(audit.input_completeness_score * 100)}% • {audit.processing_latency_ms}ms
          </p>
        </div>

        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2 print:hidden">
            <button
              onClick={() => window.print()}
              className="sentinel-btn-secondary px-3 py-2 text-xs inline-flex items-center gap-1.5"
            >
              <Printer className="w-3.5 h-3.5" />
              Print / Save PDF
            </button>
            <button
              onClick={() => {
                const reportObj = {
                  report_version: "2.1.0",
                  generated_at: new Date().toISOString(),
                  known_limitations: [
                    "Guarantees apply strictly to modeled structured events and bounded Z3 trace constraints.",
                    "Demonstration policies do not constitute legal or regulatory counsel.",
                  ],
                  audit,
                };
                const blob = new Blob([JSON.stringify(reportObj, null, 2)], { type: "application/json" });
                const url = URL.createObjectURL(blob);
                const a = document.createElement("a");
                a.href = url;
                a.download = `audit-report-${audit.call_id}.json`;
                a.click();
                URL.revokeObjectURL(url);
              }}
              className="sentinel-btn-primary px-3.5 py-2 text-xs inline-flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              Export JSON
            </button>
          </div>
          <div className="sentinel-card px-5 py-3 text-right">
            <div className="text-[10px] font-mono text-[#64748B] uppercase tracking-wider">
              Risk Score
            </div>
            <div className="text-2xl font-bold font-mono text-[#F1F5F9]">
              {audit.risk_score}
              <span className="text-xs font-normal text-[#64748B]"> / 100</span>
            </div>
          </div>
        </div>
      </div>

      {/* Decision Summary */}
      <div className="sentinel-card p-4 text-sm text-[#94A3B8] border-l-2 border-l-[#2DD4BF]">
        <span className="font-semibold text-[#F1F5F9]">Decision Summary: </span>
        {audit.summary_reasoning}
      </div>

      {/* Collapsible Pipeline Trace (Closed by default) */}
      {audit.investigation_trace && audit.investigation_trace.length > 0 && (
        <div className="sentinel-card p-4">
          <button
            type="button"
            onClick={() => setShowPipelineTrace((v) => !v)}
            className="w-full flex items-center justify-between text-xs font-medium text-[#94A3B8] hover:text-[#F1F5F9]"
          >
            <span>Audit investigation pipeline trace ({audit.investigation_trace.length} stages)</span>
            <ChevronRight
              className={`w-4 h-4 transition-transform ${showPipelineTrace ? "rotate-90" : ""}`}
            />
          </button>
          {showPipelineTrace && (
            <div className="grid grid-cols-1 sm:grid-cols-5 gap-2.5 text-xs mt-3">
              {audit.investigation_trace.map((st, idx) => (
                <div key={idx} className="p-3 rounded-lg bg-[#090D15] border border-[#263243]">
                  <div className="font-mono text-[#2DD4BF] text-[11px] font-medium">
                    {String(st.stage)}
                  </div>
                  <div className="text-[#94A3B8] mt-1.5 space-y-0.5 text-[11px]">
                    {Object.entries(st)
                      .filter(([k]) => k !== "stage" && k !== "reasoning")
                      .map(([k, v]) => (
                        <div key={k} className="flex justify-between gap-2">
                          <span className="text-[#64748B] truncate">{k}:</span>
                          <span className="font-mono text-[#F1F5F9]">{String(v)}</span>
                        </div>
                      ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Main Split Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Redacted Transcript + Evidence Provenance */}
        <div className="lg:col-span-6 space-y-6">
          <div className="sentinel-card p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#F1F5F9]">
                Redacted Conversation Transcript
              </h2>
              <span className="text-[11px] font-mono text-[#64748B]">
                PII masked • Click any finding to highlight turn
              </span>
            </div>
            <div className="space-y-2.5">
              {audit.redacted_turns.map((turn) => {
                const isFlagged = flaggedTurns.has(turn.turn_id);
                const isFocused = focusedTurnId === turn.turn_id;
                const isAgent = turn.speaker === "agent";
                return (
                  <div
                    key={turn.turn_id}
                    ref={(el) => {
                      turnRefs.current[turn.turn_id] = el;
                    }}
                    className={`p-3.5 rounded-xl border text-sm transition-all ${
                      isFocused
                        ? "border-[#2DD4BF] bg-[#2DD4BF]/10 ring-1 ring-[#2DD4BF]/50"
                        : isFlagged
                        ? "border-rose-500/45 bg-rose-500/8"
                        : isAgent
                        ? "border-[#263244] bg-[#0B101B]"
                        : "border-[#263244]/70 bg-[#080C14]/70"
                    }`}
                  >
                    <div className="flex items-center justify-between text-[11px] font-mono text-[#64748B] mb-1">
                      <span className="font-semibold uppercase">
                        Turn {turn.turn_id} • {turn.speaker}
                      </span>
                      <span>{new Date(turn.timestamp).toLocaleTimeString()}</span>
                    </div>
                    <p className="text-[#F1F5F9] leading-relaxed">{turn.text}</p>
                  </div>
                );
              })}
            </div>
          </div>

          {audit.evidence_objects && audit.evidence_objects.length > 0 && (
            <div className="sentinel-card p-5 space-y-3">
              <h2 className="text-sm font-semibold text-[#F1F5F9]">
                Evidence Provenance ({audit.evidence_objects.length})
              </h2>
              <EvidencePanel evidence={audit.evidence_objects} onSelectTurn={scrollToTurn} />
            </div>
          )}
        </div>

        {/* Right: Z3 Formal Trace, Policy Findings, Semantic Findings, Events */}
        <div className="lg:col-span-6 space-y-6">
          {/* Z3 Formal Summary */}
          {audit.formal_summary && audit.formal_summary.checks && (
            <div className="sentinel-card p-5 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Cpu className="w-4 h-4 text-[#A78BFA]" />
                  <h2 className="text-sm font-semibold text-[#F1F5F9]">
                    Formal Verification (Z3 Bounded Trace)
                  </h2>
                </div>
                <span className="text-[11px] font-mono px-2.5 py-0.5 rounded bg-violet-500/12 text-[#A78BFA] border border-violet-500/30">
                  {audit.formal_summary.overall_formal_status}
                </span>
              </div>
              <div className="space-y-2">
                {audit.formal_summary.checks.map((chk) => (
                  <div
                    key={chk.invariant_name}
                    className="p-3 rounded-lg bg-[#0B101B] border border-[#263244] text-xs space-y-1.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-[#F1F5F9]">{chk.invariant_name}</span>
                      <span
                        className={`font-mono text-[11px] font-semibold ${
                          chk.status === "UNSAT_FAIL"
                            ? "text-[#F43F5E]"
                            : chk.status === "SAT_PASS"
                            ? "text-[#34D399]"
                            : "text-[#64748B]"
                        }`}
                      >
                        {chk.status}
                      </span>
                    </div>
                    {chk.counterexample && (
                      <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300 font-mono text-[11px] flex items-start gap-2">
                        <AlertOctagon className="w-3.5 h-3.5 text-[#F43F5E] shrink-0 mt-0.5" />
                        <span>{chk.counterexample}</span>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Deterministic Findings */}
          <div className="sentinel-card p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#2DD4BF]" />
                <h2 className="text-sm font-semibold text-[#F1F5F9]">
                  Deterministic Rule Engine ({audit.invariant_results.length})
                </h2>
              </div>
              {passingInvariants.length > 0 && (
                <button
                  onClick={() => setShowPassing(!showPassing)}
                  className="text-xs font-mono text-[#94A3B8] hover:text-[#2DD4BF] inline-flex items-center gap-1"
                >
                  {showPassing ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                  {showPassing ? "Hide" : "Show"} {passingInvariants.length} passing
                </button>
              )}
            </div>

            <div className="space-y-2.5">
              {(showPassing ? audit.invariant_results : nonPassingInvariants.length > 0 ? nonPassingInvariants : audit.invariant_results).map(
                (inv) => {
                  const firstTurn = inv.turn_references[0];
                  return (
                    <div
                      key={inv.policy_id}
                      onClick={() => firstTurn !== undefined && scrollToTurn(firstTurn)}
                      className={`p-3.5 rounded-lg border bg-[#0B101B] space-y-1.5 transition-colors ${
                        inv.status === "FAIL"
                          ? "border-rose-500/35"
                          : inv.status === "UNKNOWN"
                          ? "border-amber-500/35"
                          : "border-[#263244]"
                      } ${firstTurn !== undefined ? "cursor-pointer hover:border-[#2DD4BF]/50" : ""}`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="font-mono text-xs text-[#2DD4BF]">
                          {inv.policy_id} —{" "}
                          <span className="text-[#F1F5F9] font-sans font-medium">{inv.policy_name}</span>
                        </div>
                        <InvariantBadge status={inv.status} />
                      </div>
                      <p className="text-xs text-[#94A3B8]">{inv.reasoning}</p>
                      {inv.counterexample && (
                        <div className="text-[11px] font-mono text-rose-300 bg-rose-500/10 border border-rose-500/25 rounded px-2.5 py-1.5">
                          Counterexample: {inv.counterexample}
                        </div>
                      )}
                      {inv.status !== "PASS" && inv.status !== "NOT_APPLICABLE" && inv.recommended_remediation && (
                        <div className="text-[11px] text-[#FBBF24] bg-amber-500/10 border border-amber-500/25 rounded px-2.5 py-1.5">
                          Remediation: {inv.recommended_remediation}
                        </div>
                      )}
                    </div>
                  );
                }
              )}
            </div>
          </div>

          {/* Semantic Findings */}
          {audit.semantic_findings.length > 0 && (
            <div className="sentinel-card p-5 space-y-3">
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-[#818CF8]" />
                <h2 className="text-sm font-semibold text-[#F1F5F9]">
                  Semantic AI Analysis ({audit.semantic_findings.length})
                </h2>
              </div>
              <div className="space-y-2.5">
                {audit.semantic_findings.map((sf, idx) => {
                  const isOfflineFallback =
                    (sf.provider_name !== "gemini" && sf.provider_name !== "openai") ||
                    /offline fallback|permanent (?:openai|gemini)|unavailable|quota/i.test(sf.explanation || "");
                  return (
                    <div
                      key={idx}
                      onClick={() =>
                        sf.conversation_turn_reference !== null &&
                        sf.conversation_turn_reference !== undefined &&
                        scrollToTurn(sf.conversation_turn_reference)
                      }
                      className="p-3.5 rounded-lg border border-indigo-500/30 bg-[#090D15] space-y-1.5 cursor-pointer hover:border-[#818CF8]"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs text-[#818CF8]">
                            {sf.policy_id} ({sf.violation_category})
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-mono border ${
                              !isOfflineFallback
                                ? "bg-teal-500/12 text-[#2DD4BF] border-teal-500/30"
                                : "bg-[#1C2533] text-[#FBBF24] border-[#263243]"
                            }`}
                          >
                            {!isOfflineFallback
                              ? sf.provider_name === "gemini"
                                ? "Gemini live"
                                : "OpenAI live"
                              : "Offline fallback"}
                          </span>
                        </div>
                        <InvariantBadge status={sf.verdict} />
                      </div>
                      <p className="text-xs text-[#94A3B8]">{sf.explanation}</p>
                      {sf.evidence_quotation && (
                        <div className="text-xs font-mono text-[#F1F5F9] bg-[#111722] border border-[#263243] px-2.5 py-1.5 rounded">
                          &ldquo;{sf.evidence_quotation}&rdquo; (Verified:{" "}
                          {sf.evidence_verified_in_transcript ? "Yes" : "No"})
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Collapsible Structured Events Timeline */}
          <div className="sentinel-card p-5 space-y-3">
            <button
              type="button"
              onClick={() => setShowRawEvents((v) => !v)}
              className="w-full flex items-center justify-between text-sm font-semibold text-[#F1F5F9]"
            >
              <span className="inline-flex items-center gap-2">
                <Wrench className="w-4 h-4 text-[#64748B]" />
                Structured events &amp; tool logs ({audit.timeline_events.length})
              </span>
              <ChevronRight
                className={`w-4 h-4 text-[#94A3B8] transition-transform ${
                  showRawEvents ? "rotate-90" : ""
                }`}
              />
            </button>
            {showRawEvents && (
              <EventTimeline
                events={audit.timeline_events.map((ev, i) => ({
                  id: `${String(ev.event_id || i)}-${i}`,
                  eventType: String(ev.event_type),
                  provenance: String(ev.is_trusted ? "trusted_system" : ev.source_type || "dialogue"),
                  description: `Ref: ${String(ev.evidence_ref)}`,
                  timestamp: String(ev.timestamp),
                }))}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
