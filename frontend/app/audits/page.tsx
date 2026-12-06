"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { motion } from "motion/react";
import { Filter, RefreshCw, Upload } from "lucide-react";

import { sentinelApi } from "@/services/api";
import { AuditResponse } from "@/types/sentinel";
import { SeverityBadge, VerdictBadge } from "@/components/StatusBadge";
import { DataTable, EmptyState, PageHeader } from "@/components/ui/primitives";

export default function AuditsPage() {
  const [audits, setAudits] = useState<AuditResponse[]>([]);
  const [total, setTotal] = useState(0);
  const [verdictFilter, setVerdictFilter] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [uploadMsg, setUploadMsg] = useState<string | null>(null);

  const fetchAudits = async (verdict?: string) => {
    setLoading(true);
    try {
      const res = await sentinelApi.listAudits({
        verdict: verdict || undefined,
        limit: 100,
      });
      setAudits(res.items);
      setTotal(res.total);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAudits(verdictFilter);
  }, [verdictFilter]);

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22 }}
      className="space-y-6 max-w-7xl mx-auto"
    >
      <PageHeader
        breadcrumb="MONITORING / CONVERSATION AUDITS"
        title="Conversation Audits"
        description={`${total.toLocaleString()} audited voice agent interactions persisted in the compliance ledger.`}
        actions={
          <>
            <div className="flex items-center gap-2 bg-[#0B101B] border border-[#263244] rounded-lg px-3 py-2">
              <Filter className="w-3.5 h-3.5 text-[#64748B]" />
              <select
                value={verdictFilter}
                onChange={(e) => setVerdictFilter(e.target.value)}
                className="bg-transparent text-xs text-[#F1F5F9] focus:outline-none"
              >
                <option value="">All Verdicts</option>
                <option value="COMPLIANT">Compliant</option>
                <option value="NON_COMPLIANT">Non-Compliant</option>
                <option value="REVIEW_REQUIRED">Review Required</option>
              </select>
            </div>
            <label className="sentinel-btn-primary px-3.5 py-2 text-xs inline-flex items-center gap-1.5 cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              Upload JSON/CSV/TXT
              <input
                type="file"
                accept=".json,.csv,.txt"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  try {
                    setUploadMsg("Uploading batch...");
                    const job = await sentinelApi.uploadConversationsFile(file);
                    setUploadMsg(`Batch job ${job.job_id} queued (${job.total_records} call(s)).`);
                    setTimeout(() => fetchAudits(verdictFilter), 500);
                  } catch (err) {
                    setUploadMsg(err instanceof Error ? err.message : "Upload failed");
                  }
                }}
                className="hidden"
              />
            </label>
            <button
              onClick={() => fetchAudits(verdictFilter)}
              className="sentinel-btn-secondary px-3 py-2 text-xs inline-flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh
            </button>
          </>
        }
      />

      {uploadMsg && (
        <div className="p-3 rounded-xl border border-[#2DD4BF]/35 bg-[#2DD4BF]/10 text-xs text-[#2DD4BF] font-mono">
          {uploadMsg}
        </div>
      )}

      <div className="sentinel-card overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-xs text-[#64748B] font-mono">
            Loading audit records...
          </div>
        ) : audits.length === 0 ? (
          <div className="p-6">
            <EmptyState
              title="No audits found"
              description="Upload a conversation batch, launch a Live Voice Session, or click Launch Judge Demo on the Overview page."
            />
          </div>
        ) : (
          <DataTable
            headers={["Call ID", "Agent ID", "Verdict", "Severity", "Risk Score", "Latency", "Reasoning"]}
          >
            {audits.map((a) => (
              <tr key={a.audit_id} className="hover:bg-[#192334]/70 transition-colors">
                <td className="px-4 py-3 font-mono text-xs whitespace-nowrap">
                  <Link
                    href={`/audits/${a.audit_id}`}
                    className="text-[#2DD4BF] hover:underline font-medium"
                  >
                    {a.call_id}
                  </Link>
                </td>
                <td className="px-4 py-3 text-xs font-mono text-[#94A3B8]">{a.agent_id}</td>
                <td className="px-4 py-3 whitespace-nowrap">
                  <VerdictBadge verdict={a.verdict} />
                </td>
                <td className="px-4 py-3 whitespace-nowrap">
                  <SeverityBadge severity={a.highest_severity} />
                </td>
                <td className="px-4 py-3 font-mono text-xs text-[#F1F5F9]">{a.risk_score}</td>
                <td className="px-4 py-3 font-mono text-xs text-[#64748B]">
                  {a.processing_latency_ms}ms
                </td>
                <td className="px-4 py-3 text-xs text-[#94A3B8] max-w-md truncate">
                  {a.summary_reasoning}
                </td>
              </tr>
            ))}
          </DataTable>
        )}
      </div>
    </motion.div>
  );
}
