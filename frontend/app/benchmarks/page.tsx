"use client";

import { useEffect, useState } from "react";
import { motion } from "motion/react";
import { Activity, BarChart3, Cpu, Play } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { sentinelApi } from "@/services/api";
import { BenchmarkRun, ProviderHealth } from "@/types/sentinel";
import {
  ChartContainer,
  DataTable,
  ErrorState,
  PageHeader,
  ProviderStatus,
} from "@/components/ui/primitives";

interface EvalModeResult {
  mode: string;
  status?: string;
  provider: string;
  selected_model?: string;
  total_scenarios: number;
  precision?: number;
  recall?: number;
  f1_score?: number;
  critical_violation_recall?: number;
  false_positive_rate?: number;
  false_negative_rate?: number;
  abstention_rate?: number;
  coverage?: number;
  avg_latency_ms?: number;
  total_tokens?: number;
  estimated_cost_usd?: number;
  cost_estimate?: { estimated_cost_usd: number };
  note?: string;
  confusion_matrix_3x3?: Record<string, Record<string, number>>;
}

export default function BenchmarksPage() {
  const [runs, setRuns] = useState<BenchmarkRun[]>([]);
  const [suite, setSuite] = useState<{
    hardware: Record<string, unknown>;
    runs: Record<string, unknown>[];
    provider_health?: ProviderHealth;
  } | null>(null);
  const [devEval, setDevEval] = useState<Record<string, EvalModeResult> | null>(null);
  const [holdoutEval, setHoldoutEval] = useState<Record<string, EvalModeResult> | null>(null);
  const [evalSplit, setEvalSplit] = useState<"holdout" | "dev">("holdout");
  const [datasetSize, setDatasetSize] = useState(100);
  const [mode, setMode] = useState("deterministic_only");
  const [costEst, setCostEst] = useState<{ estimated_cost_usd: number; within_limits: boolean } | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadAll = async () => {
    const [bRes, sRes, eRes] = await Promise.all([
      sentinelApi.listBenchmarks(),
      sentinelApi.getBenchmarkSuite(),
      sentinelApi.getEvaluationResults(),
    ]);
    setRuns(bRes.items);
    setSuite(sRes);
    if (eRes.results && eRes.results.deterministic_only) {
      setDevEval(eRes.results as unknown as Record<string, EvalModeResult>);
    }
    if (eRes.holdout_results && eRes.holdout_results.deterministic_only) {
      setHoldoutEval(eRes.holdout_results as unknown as Record<string, EvalModeResult>);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  useEffect(() => {
    sentinelApi
      .getCostEstimate(datasetSize)
      .then((c) => setCostEst({ estimated_cost_usd: c.estimated_cost_usd, within_limits: c.within_limits }))
      .catch(() => null);
  }, [datasetSize]);

  const handleRun = async () => {
    setRunning(true);
    setError(null);
    try {
      await sentinelApi.runBenchmark({
        dataset_size: datasetSize,
        mode,
        concurrency: mode === "hybrid_with_openai" ? 5 : 16,
      });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Benchmark failed");
    } finally {
      setRunning(false);
    }
  };

  const activeEval = evalSplit === "holdout" ? holdoutEval || devEval : devEval;
  const provHealth = suite?.provider_health;

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22 }}
      className="space-y-8 max-w-7xl mx-auto"
    >
      <PageHeader
        breadcrumb="INTELLIGENCE / BENCHMARKS & EVALUATION"
        title="Scalability Benchmarks, OpenAI Usage & Comparative Evaluation"
        description="Measured multi-mode throughput (up to 100,000 offline calls on isolated DB), OpenAI token/cost guardrails, and 4-mode holdout evaluation."
        actions={
          <>
            <select
              value={datasetSize}
              onChange={(e) => setDatasetSize(Number(e.target.value))}
              className="px-3 py-2 rounded-lg bg-[#0B101B] border border-[#263244] text-xs text-[#F1F5F9]"
            >
              <option value={25}>25 calls</option>
              <option value={100}>100 calls</option>
              <option value={1000}>1,000 calls</option>
              <option value={10000}>10,000 calls</option>
            </select>
            <select
              value={mode}
              onChange={(e) => setMode(e.target.value)}
              className="px-3 py-2 rounded-lg bg-[#0B101B] border border-[#263244] text-xs text-[#F1F5F9]"
            >
              <option value="deterministic_only">Deterministic Only (Offline)</option>
              <option value="hybrid_with_fallback">Hybrid + Offline Fallback</option>
              <option value="hybrid_with_openai">Hybrid + OpenAI API (Online Sample)</option>
            </select>
            <button
              onClick={handleRun}
              disabled={running}
              className="sentinel-btn-primary px-4 py-2 text-xs inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <Play className="w-3.5 h-3.5" />
              {running ? "Running..." : "Run Live Benchmark"}
            </button>
          </>
        }
      />

      {error && <ErrorState title="Benchmark error" message={error} />}

      {provHealth && (
        <div className="space-y-2">
          <ProviderStatus health={provHealth} />
          {costEst && (
            <div className="text-[11px] font-mono text-[#64748B] px-1">
              Pre-flight OpenAI cost estimate for {datasetSize} calls: ~${costEst.estimated_cost_usd.toFixed(4)} (
              {costEst.within_limits ? "within configured guardrails" : "exceeds cap — blocked"})
            </div>
          )}
        </div>
      )}

      {/* Measured 100k Benchmark Suite */}
      {suite && suite.runs && suite.runs.length > 0 && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#F1F5F9] flex items-center gap-2">
              <Cpu className="w-4 h-4 text-[#2DD4BF]" />
              Measured Scalability Suite (100 to 100,000 Offline Calls)
            </h2>
            {suite.hardware && (
              <span className="text-xs font-mono text-[#64748B]">
                {String(suite.hardware.platform)} • {String(suite.hardware.cpu_count)} CPUs • Python{" "}
                {String(suite.hardware.python_version)}
              </span>
            )}
          </div>

          <div className="sentinel-card overflow-hidden">
            <DataTable
              headers={["Mode", "Workload", "Concurrency", "Time", "Throughput", "P50 / P95 / P99", "Peak Mem", "Failed / Dups"]}
            >
              {suite.runs.map((r, i) => (
                <tr key={i} className="hover:bg-[#192334]/70 font-mono text-xs transition-colors">
                  <td className="px-4 py-2.5 text-[#2DD4BF]">{String(r.mode)}</td>
                  <td className="px-4 py-2.5 text-[#F1F5F9]">{Number(r.dataset_size).toLocaleString()}</td>
                  <td className="px-4 py-2.5 text-[#94A3B8]">{String(r.concurrency)}</td>
                  <td className="px-4 py-2.5 text-[#94A3B8]">{String(r.total_execution_sec)}s</td>
                  <td className="px-4 py-2.5 text-[#34D399] font-semibold">
                    {Number(r.calls_per_second).toLocaleString()} /s
                  </td>
                  <td className="px-4 py-2.5 text-[#94A3B8]">
                    {String(r.p50_latency_ms)} / {String(r.p95_latency_ms)} / {String(r.p99_latency_ms)} ms
                  </td>
                  <td className="px-4 py-2.5 text-[#94A3B8]">{String(r.peak_memory_mb)} MB</td>
                  <td className="px-4 py-2.5 text-[#64748B]">
                    {String(r.failed_audits)} / {String(r.duplicate_audits)}
                  </td>
                </tr>
              ))}
            </DataTable>
          </div>
        </div>
      )}

      {/* 4-Mode Comparative Evaluation */}
      {activeEval && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-[#F1F5F9] flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-[#A78BFA]" />
              4-Mode Comparative Evaluation ({evalSplit === "holdout" ? "Frozen Holdout: 60 Scenarios" : "Development: 120 Scenarios"})
            </h2>
            <div className="flex items-center gap-1 bg-[#0B101B] p-1 rounded-xl border border-[#263244] text-xs">
              <button
                onClick={() => setEvalSplit("holdout")}
                className={`px-3 py-1 rounded-lg font-medium ${
                  evalSplit === "holdout"
                    ? "bg-[#2DD4BF]/15 text-[#2DD4BF] border border-[#2DD4BF]/35"
                    : "text-[#94A3B8]"
                }`}
              >
                Frozen Holdout (60)
              </button>
              <button
                onClick={() => setEvalSplit("dev")}
                className={`px-3 py-1 rounded-lg font-medium ${
                  evalSplit === "dev"
                    ? "bg-[#2DD4BF]/15 text-[#2DD4BF] border border-[#2DD4BF]/35"
                    : "text-[#94A3B8]"
                }`}
              >
                Adversarial Dev (120)
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {(
              [
                { key: "deterministic_only", label: "A. Deterministic Only" },
                { key: "openai_semantic_only", label: "B. OpenAI Semantic Only" },
                { key: "hybrid_openai", label: "C. Hybrid (Det + OpenAI)" },
                { key: "offline_fallback_hybrid", label: "D. Offline Fallback Hybrid" },
              ] as const
            ).map(({ key, label }) => {
              const m = activeEval[key];
              if (!m) return null;
              const isSkipped = m.status && m.status !== "COMPLETED";
              return (
                <div key={key} className="sentinel-card p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs text-[#2DD4BF] font-semibold">{label}</span>
                    <span className="text-[10px] font-mono text-[#64748B]">{m.provider}</span>
                  </div>

                  {isSkipped ? (
                    <div className="p-3 rounded-lg bg-[#0B101B] border border-amber-500/25 text-xs space-y-1.5">
                      <div className="font-mono text-[#FBBF24]">{m.status}</div>
                      <p className="text-[11px] text-[#94A3B8]">
                        Requires active OpenAI API credits to execute live {m.selected_model} metrics.
                      </p>
                      {m.cost_estimate && (
                        <div className="text-[11px] font-mono text-[#F1F5F9]">
                          Est. run cost: ${m.cost_estimate.estimated_cost_usd}
                        </div>
                      )}
                    </div>
                  ) : (
                    <>
                      <div className="grid grid-cols-2 gap-2 text-xs">
                        <div className="p-2 rounded-lg bg-[#0B101B] border border-[#263244]">
                          <div className="text-[#64748B] text-[10px]">Prec / Rec</div>
                          <div className="font-mono text-sm text-[#F1F5F9]">
                            {m.precision} / {m.recall}
                          </div>
                        </div>
                        <div className="p-2 rounded-lg bg-[#0B101B] border border-[#263244]">
                          <div className="text-[#64748B] text-[10px]">F1 / Crit Rec</div>
                          <div className="font-mono text-sm text-[#34D399]">
                            {m.f1_score} / {m.critical_violation_recall}
                          </div>
                        </div>
                        <div className="p-2 rounded-lg bg-[#0B101B] border border-[#263244]">
                          <div className="text-[#64748B] text-[10px]">FPR / FNR</div>
                          <div className="font-mono text-xs text-[#94A3B8]">
                            {m.false_positive_rate} / {m.false_negative_rate}
                          </div>
                        </div>
                        <div className="p-2 rounded-lg bg-[#0B101B] border border-[#263244]">
                          <div className="text-[#64748B] text-[10px]">Tokens / Cost</div>
                          <div className="font-mono text-xs text-[#94A3B8]">
                            {m.total_tokens ?? 0} / ${(m.estimated_cost_usd ?? 0).toFixed(4)}
                          </div>
                        </div>
                      </div>
                      {m.confusion_matrix_3x3 && (
                        <div className="text-[11px] font-mono text-[#64748B]">
                          3x3 Matrix (GT → Pred):
                          <div className="mt-1 grid grid-cols-4 gap-1 text-center text-[10px]">
                            <div></div><div>COMP</div><div>NON</div><div>REV</div>
                            {(["COMPLIANT", "NON_COMPLIANT", "REVIEW_REQUIRED"] as const).map((gt) => (
                              <div key={gt} className="contents">
                                <div className="text-left text-[#64748B]">{gt.slice(0, 4)}</div>
                                <div className="bg-[#0B101B] py-0.5 rounded text-[#F1F5F9]">{m.confusion_matrix_3x3?.[gt]?.COMPLIANT ?? 0}</div>
                                <div className="bg-[#0B101B] py-0.5 rounded text-[#F1F5F9]">{m.confusion_matrix_3x3?.[gt]?.NON_COMPLIANT ?? 0}</div>
                                <div className="bg-[#0B101B] py-0.5 rounded text-[#F1F5F9]">{m.confusion_matrix_3x3?.[gt]?.REVIEW_REQUIRED ?? 0}</div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {runs.length > 0 && (
        <ChartContainer
          title="Interactive Benchmark Runs (Calls / Second)"
          subtitle="Live in-session measured runs"
          badge={`${runs.length} RUNS`}
        >
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={[...runs].reverse()}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" vertical={false} />
                <XAxis dataKey="run_id" stroke="#64748B" fontSize={11} />
                <YAxis stroke="#64748B" fontSize={11} />
                <Tooltip
                  cursor={{ fill: "#192334" }}
                  contentStyle={{
                    backgroundColor: "#080C14",
                    borderColor: "#263244",
                    borderRadius: "10px",
                    color: "#F1F5F9",
                    fontSize: "12px",
                  }}
                />
                <Bar dataKey="calls_per_second" fill="#2DD4BF" radius={[6, 6, 0, 0]} maxBarSize={48} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ChartContainer>
      )}
    </motion.div>
  );
}
