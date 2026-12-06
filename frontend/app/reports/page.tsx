"use client";

import { useEffect, useState } from "react";
import { motion } from "motion/react";
import { Download, FileBarChart2, Printer } from "lucide-react";

import { sentinelApi } from "@/services/api";
import { AuditResponse, DashboardMetrics } from "@/types/sentinel";
import { SeverityBadge, VerdictBadge } from "@/components/StatusBadge";
import { EmptyState, PageHeader } from "@/components/ui/primitives";

const KNOWN_LIMITATIONS = [
  "Deterministic and Z3 SMT guarantees apply strictly to explicitly modeled invariants and observed structured event traces, not unrestricted natural-language behavior.",
  "All 12 included financial policies are demonstration policies and do not constitute legal or regulatory compliance.",
  "Heuristic Risk Scores (0-100) are severity-weighted indicators, not statistically calibrated probabilities.",
  "When OPENAI_API_KEY is unconfigured or quota-limited, semantic evaluation uses the labeled offline deterministic fallback provider and routes unverified checks to REVIEW_REQUIRED.",
];

export default function ReportsPage() {
  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null);
  const [audits, setAudits] = useState<AuditResponse[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([
      sentinelApi.getDashboardMetrics(),
      sentinelApi.listAudits({ limit: 200 }),
    ])
      .then(([m, a]) => {
        setMetrics(m);
        setAudits(a.items);
      })
      .finally(() => setLoading(false));
  }, []);

  const downloadJson = () => {
    const payload = {
      report_metadata: {
        platform: "sentinel. — Autonomous Voice Agent Safety & Compliance Engine",
        evaluator_version: "2.1.0",
        generated_at: new Date().toISOString(),
        semantic_provider: metrics?.provider_health?.active_provider || "deterministic_fallback",
        configured_openai_model: metrics?.provider_health?.configured_openai_model || "gpt-5.4-mini",
        pii_redaction_enforced: true,
        known_limitations: KNOWN_LIMITATIONS,
      },
      summary_metrics: metrics,
      audit_dossiers: audits.map((a) => ({
        audit_id: a.audit_id,
        call_metadata: {
          call_id: a.call_id,
          agent_id: a.agent_id,
          call_timestamp: a.call_timestamp,
          audit_timestamp: a.audit_timestamp,
          input_completeness_score: a.input_completeness_score,
          processing_latency_ms: a.processing_latency_ms,
        },
        policy_version: a.policy_version,
        final_compliance_verdict: a.verdict,
        heuristic_risk_score: a.risk_score,
        highest_severity: a.highest_severity,
        summary_reasoning: a.summary_reasoning,
        individual_policy_findings: a.invariant_results,
        semantic_findings: a.semantic_findings,
        evidence_provenance: a.evidence_objects || [],
        formal_verification_trace: a.formal_summary || {},
        redacted_transcript: a.redacted_turns,
      })),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `sentinel-compliance-report-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const downloadCsv = () => {
    const headers = [
      "audit_id",
      "call_id",
      "agent_id",
      "call_timestamp",
      "audit_timestamp",
      "policy_version",
      "verdict",
      "risk_score",
      "highest_severity",
      "formal_status",
      "semantic_provider",
      "failed_policies",
      "recommended_remediation",
      "summary_reasoning",
    ];
    const rows = audits.map((a) => {
      const failedPols = a.invariant_results
        .filter((r) => r.status === "FAIL" || r.status === "UNKNOWN")
        .map((r) => `${r.policy_id}:${r.status}`)
        .join(";");
      const remediations = a.invariant_results
        .filter((r) => (r.status === "FAIL" || r.status === "UNKNOWN") && r.recommended_remediation)
        .map((r) => r.recommended_remediation)
        .join(" | ");
      const semProv =
        a.semantic_findings[0]?.provider_name ||
        metrics?.provider_health?.active_provider ||
        "deterministic_fallback";
      return [
        a.audit_id,
        a.call_id,
        a.agent_id,
        a.call_timestamp,
        a.audit_timestamp,
        a.policy_version,
        a.verdict,
        a.risk_score,
        a.highest_severity || "",
        a.formal_summary?.overall_formal_status || "PASS",
        semProv,
        `"${failedPols.replace(/"/g, '""')}"`,
        `"${remediations.replace(/"/g, '""')}"`,
        `"${a.summary_reasoning.replace(/"/g, '""')}"`,
      ].join(",");
    });
    const csv = [headers.join(","), ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `sentinel-audits-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22 }}
      className="space-y-6 max-w-6xl mx-auto"
    >
      <PageHeader
        breadcrumb="INTELLIGENCE / REPORTS"
        title="Evidence-Backed Compliance Reports"
        description="Export PII-redacted JSON, CSV, or printable PDF compliance dossiers with formal traces and provenance."
        actions={
          <div className="flex flex-wrap gap-2 print:hidden">
            <button
              onClick={downloadJson}
              disabled={loading}
              className="sentinel-btn-primary px-4 py-2 text-xs inline-flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              Export Full JSON Report
            </button>
            <button
              onClick={downloadCsv}
              disabled={loading}
              className="sentinel-btn-secondary px-3.5 py-2 text-xs inline-flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV Ledger
            </button>
            <button
              onClick={() => window.print()}
              disabled={loading}
              className="px-3.5 py-2 rounded-lg border border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/20 text-xs font-medium text-[#34D399] inline-flex items-center gap-1.5 transition-colors"
            >
              <Printer className="w-3.5 h-3.5" />
              Print / Save PDF Dossier
            </button>
          </div>
        }
      />

      <div className="sentinel-card p-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#263244] pb-4">
          <div className="flex items-center gap-3">
            <FileBarChart2 className="w-5 h-5 text-[#2DD4BF]" />
            <div>
              <h2 className="text-sm font-semibold text-[#F1F5F9]">
                sentinel. Executive Compliance Dossier (v2.1.0)
              </h2>
              <p className="text-xs text-[#94A3B8]">
                Generated {new Date().toUTCString()} • Semantic Provider:{" "}
                <span className="font-mono text-[#F1F5F9]">
                  {metrics?.provider_health?.active_provider || "deterministic_fallback"}
                </span>{" "}
                • PII Redaction: Active
              </p>
            </div>
          </div>
        </div>

        {metrics && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div className="p-3.5 rounded-xl bg-[#0B101B] border border-[#263244]">
              <div className="text-xs text-[#94A3B8]">Total Calls Audited</div>
              <div className="text-xl font-semibold font-mono text-[#F1F5F9] mt-1">
                {metrics.total_calls_audited}
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-[#0B101B] border border-[#263244]">
              <div className="text-xs text-[#94A3B8]">Compliance Rate</div>
              <div className="text-xl font-semibold font-mono text-[#34D399] mt-1">
                {metrics.compliance_rate_pct}%
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-[#0B101B] border border-[#263244]">
              <div className="text-xs text-[#94A3B8]">Confirmed Non-Compliant</div>
              <div className="text-xl font-semibold font-mono text-[#F43F5E] mt-1">
                {metrics.non_compliant_calls}
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-[#0B101B] border border-[#263244]">
              <div className="text-xs text-[#94A3B8]">Escalated for Review</div>
              <div className="text-xl font-semibold font-mono text-[#FBBF24] mt-1">
                {metrics.calls_requiring_review}
              </div>
            </div>
          </div>
        )}

        <div className="space-y-3">
          <h3 className="text-[11px] font-mono uppercase tracking-[0.14em] text-[#64748B]">
            Audited Call Findings &amp; Remediation Ledger ({audits.length} Records)
          </h3>
          {audits.length === 0 ? (
            <EmptyState
              title="No audited calls yet"
              description="Click Launch Judge Demo on Overview or complete a Live Voice Session to generate compliance dossiers."
            />
          ) : (
            <div className="space-y-3">
              {audits.slice(0, 25).map((a) => {
                const flagged = a.invariant_results.filter(
                  (r) => r.status === "FAIL" || r.status === "UNKNOWN"
                );
                return (
                  <div
                    key={a.audit_id}
                    className="p-4 rounded-xl bg-[#0B101B] border border-[#263244] space-y-2 text-xs break-inside-avoid"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span className="font-mono font-semibold text-[#2DD4BF]">{a.call_id}</span>
                        <span className="text-[#64748B] font-mono">({a.audit_id})</span>
                        <VerdictBadge verdict={a.verdict} />
                        <SeverityBadge severity={a.highest_severity} />
                      </div>
                      <div className="font-mono text-[#64748B] text-[11px]">
                        Risk {a.risk_score}/100 • Policy v{a.policy_version} • Z3{" "}
                        {a.formal_summary?.overall_formal_status || "PASS"}
                      </div>
                    </div>
                    <p className="text-[#94A3B8]">{a.summary_reasoning}</p>
                    {flagged.map((f) => (
                      <div
                        key={f.policy_id}
                        className="pl-3 border-l-2 border-rose-500/45 text-[11px] text-[#94A3B8] space-y-0.5"
                      >
                        <div className="text-[#F1F5F9] font-medium">
                          {f.policy_id} ({f.status}): {f.reasoning}
                        </div>
                        {f.counterexample && (
                          <div className="font-mono text-rose-300">{f.counterexample}</div>
                        )}
                        {f.recommended_remediation && (
                          <div className="text-[#FBBF24]">Remediation: {f.recommended_remediation}</div>
                        )}
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="pt-4 border-t border-[#263244] space-y-1.5 text-[11px] text-[#64748B]">
          <div className="font-mono font-semibold text-[#94A3B8] uppercase tracking-wider">
            Scope &amp; Known Limitations
          </div>
          <ul className="list-disc pl-4 space-y-1">
            {KNOWN_LIMITATIONS.map((lim, i) => (
              <li key={i}>{lim}</li>
            ))}
          </ul>
        </div>
      </div>
    </motion.div>
  );
}
