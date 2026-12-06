"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { motion, AnimatePresence } from "motion/react";
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  Clock,
  Cpu,
  Inbox,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  X,
} from "lucide-react";

import { AuditVerdict, EvidenceRecord, ProviderHealth } from "@/types/sentinel";
import { SeverityBadge, VerdictBadge } from "@/components/StatusBadge";

/* 1. AnimatedCounter — smoothly interpolates numeric KPI values */
export function AnimatedCounter({
  value,
  suffix = "",
  prefix = "",
  decimals = 0,
}: {
  value: number;
  suffix?: string;
  prefix?: string;
  decimals?: number;
}) {
  const [display, setDisplay] = useState(value);

  useEffect(() => {
    const start = display;
    const diff = value - start;
    if (Math.abs(diff) < 0.001) {
      setDisplay(value);
      return;
    }
    const duration = 320;
    const startTime = performance.now();
    let frame = 0;

    const tick = (now: number) => {
      const t = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplay(start + diff * eased);
      if (t < 1) {
        frame = requestAnimationFrame(tick);
      } else {
        setDisplay(value);
      }
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const formatted =
    decimals > 0
      ? display.toFixed(decimals)
      : Math.round(display).toLocaleString();

  return (
    <span className="tabular-nums">
      {prefix}
      {formatted}
      {suffix}
    </span>
  );
}

/* 2. StatusIndicator */
export function StatusIndicator({
  status,
  label,
}: {
  status: "online" | "offline" | "warning" | "error";
  label: string;
}) {
  const map = {
    online: {
      pill: "bg-teal-500/10 text-[#2DD4BF] border-teal-500/25",
      dot: "bg-[#2DD4BF]",
    },
    offline: {
      pill: "bg-amber-500/10 text-[#FBBF24] border-amber-500/25",
      dot: "bg-[#FBBF24]",
    },
    warning: {
      pill: "bg-amber-500/10 text-[#FBBF24] border-amber-500/25",
      dot: "bg-[#FBBF24]",
    },
    error: {
      pill: "bg-rose-500/10 text-[#FB7185] border-rose-500/25",
      dot: "bg-[#FB7185]",
    },
  };
  const cfg = map[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border ${cfg.pill}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full ${cfg.dot}`} aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}

/* 3. MetricCard */
export function MetricCard({
  title,
  value,
  subtitle,
  icon,
  accentClass = "text-[#F1F5F9]",
  badge,
}: {
  title: string;
  value: React.ReactNode;
  subtitle?: string;
  icon: React.ReactNode;
  accentClass?: string;
  badge?: string;
  delay?: number;
}) {
  return (
    <div className="sentinel-card p-5 flex flex-col justify-between gap-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium text-[#94A3B8]">{title}</span>
        <span className="text-[#64748B]">{icon}</span>
      </div>
      <div className={`text-3xl font-semibold tracking-tight leading-none mt-1 tabular-nums ${accentClass}`}>
        {value}
      </div>
      <div className="flex items-center justify-between gap-2 mt-1">
        {subtitle ? (
          <span className="text-xs text-[#64748B] truncate">{subtitle}</span>
        ) : (
          <span />
        )}
        {badge && (
          <span className="text-[11px] px-2 py-0.5 rounded bg-[#1C2533] text-[#94A3B8] border border-[#263243] shrink-0">
            {badge}
          </span>
        )}
      </div>
    </div>
  );
}

/* 4. PageHeader */
export function PageHeader({
  breadcrumb,
  title,
  description,
  actions,
  statusPill,
}: {
  breadcrumb?: string;
  title: string;
  description?: string;
  actions?: React.ReactNode;
  statusPill?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 pb-2">
      <div className="space-y-1 min-w-0">
        {breadcrumb && (
          <div className="text-xs font-medium text-[#64748B]">{breadcrumb}</div>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-tight text-[#F1F5F9]">
            {title}
          </h1>
          {statusPill}
        </div>
        {description && (
          <p className="text-sm text-[#94A3B8] max-w-2xl leading-relaxed">{description}</p>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2.5 shrink-0">{actions}</div>}
    </div>
  );
}

/* 5. ProviderStatus — explicit configured vs actual provider & expandable diagnostics */
export function ProviderStatus({
  health,
  compact = false,
}: {
  health: ProviderHealth;
  compact?: boolean;
}) {
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const configuredProvider = (health.configured_provider || "gemini").toLowerCase();
  const activeProvider = (health.active_provider || "deterministic_fallback").toLowerCase();
  const configuredModel =
    health.configured_model ||
    (configuredProvider === "gemini"
      ? health.configured_gemini_model || "gemini-3.5-flash-lite"
      : health.configured_openai_model);
  const providerTitle =
    configuredProvider === "gemini"
      ? "Gemini"
      : configuredProvider === "openai"
      ? "OpenAI"
      : "Offline";

  const isLive =
    (activeProvider === "gemini" || activeProvider === "openai") &&
    health.mode === "online" &&
    health.api_available !== false &&
    health.api_key_configured !== false;

  const isDegraded =
    configuredProvider !== "deterministic_fallback" && !isLive;

  return (
    <div className={`sentinel-card ${compact ? "p-3.5" : "p-4"} space-y-3 text-sm`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              isLive ? "bg-[#34D399]" : "bg-[#FBBF24]"
            }`}
          />
          {isDegraded ? (
            <span className="text-[#F1F5F9] font-medium">
              {health.api_key_configured === false
                ? `${providerTitle} API key not configured. Running in offline demonstration mode.`
                : `${providerTitle} unavailable. Running in offline demonstration mode.`}
            </span>
          ) : isLive ? (
            <span className="text-[#F1F5F9] font-medium">
              {activeProvider === "gemini"
                ? `Gemini connected (${configuredModel} · Free tier)`
                : `OpenAI connected (${configuredModel})`}
            </span>
          ) : (
            <span className="text-[#F1F5F9] font-medium">
              Running in offline deterministic mode
            </span>
          )}
          <span className="text-xs text-[#64748B]">
            Configured: <span className="font-mono text-[#94A3B8]">{configuredModel}</span>
          </span>
        </div>

        <button
          type="button"
          onClick={() => setShowDiagnostics((v) => !v)}
          className="text-xs text-[#94A3B8] hover:text-[#F1F5F9] inline-flex items-center gap-1 transition-colors"
        >
          <span>{showDiagnostics ? "Hide diagnostics" : "Provider diagnostics"}</span>
          <ChevronRight
            className={`w-3.5 h-3.5 transition-transform ${showDiagnostics ? "rotate-90" : ""}`}
          />
        </button>
      </div>

      {showDiagnostics && (
        <div className="pt-3 border-t border-[#263243] grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div>
            <div className="text-[#64748B]">Configured provider</div>
            <div className="font-mono text-[#F1F5F9] mt-0.5">{health.configured_provider}</div>
          </div>
          <div>
            <div className="text-[#64748B]">Semantic evaluation</div>
            <div className="font-mono text-[#F1F5F9] mt-0.5">
              {isLive ? `${activeProvider} (live)` : "offline fallback"}
            </div>
          </div>
          <div>
            <div className="text-[#64748B]">API availability</div>
            <div className="font-mono text-[#F1F5F9] mt-0.5">
              {health.api_key_configured === false
                ? "API key missing"
                : health.api_available === null
                ? "Ready (untested)"
                : health.api_available
                ? "Available"
                : health.last_error_category || "Unavailable"}
            </div>
          </div>
          <div>
            <div className="text-[#64748B]">Usage &amp; latency</div>
            <div className="font-mono text-[#94A3B8] mt-0.5">
              {health.semantic_requests_processed} reqs · {health.total_tokens.toLocaleString()} tok ·{" "}
              {health.free_tier ? "$0.00 (free)" : `$${health.estimated_cost_usd.toFixed(5)}`} ·{" "}
              {health.avg_semantic_latency_ms}ms
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* 6. ChartContainer */
export function ChartContainer({
  title,
  subtitle,
  badge,
  children,
  className = "",
}: {
  title: string;
  subtitle?: string;
  badge?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`sentinel-card p-5 flex flex-col ${className}`}>
      <div className="flex items-start justify-between gap-2 mb-4">
        <div>
          <h2 className="text-sm font-semibold text-[#F1F5F9]">{title}</h2>
          {subtitle && <p className="text-xs text-[#64748B] mt-0.5">{subtitle}</p>}
        </div>
        {badge && (
          <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-[#1E293B] text-[#94A3B8] border border-[#263244]">
            {badge}
          </span>
        )}
      </div>
      <div className="flex-1 min-h-0">{children}</div>
    </div>
  );
}

/* 7. SafetyAlert — Action Intercepted / Critical Violation Card */
export function SafetyAlert({
  title,
  message,
  decision,
  policyId,
  timestamp,
  variant = "blocked",
}: {
  title: string;
  message: string;
  decision: string;
  policyId?: string;
  timestamp?: string;
  variant?: "blocked" | "escalated" | "allowed";
}) {
  const styles = {
    blocked: "bg-rose-500/8 border-rose-500/35",
    escalated: "bg-amber-500/8 border-amber-500/35",
    allowed: "bg-emerald-500/8 border-emerald-500/30",
  };
  const decisionColor = {
    blocked: "text-[#FB7185]",
    escalated: "text-[#FBBF24]",
    allowed: "text-[#34D399]",
  };

  return (
    <div
      role="alert"
      className={`rounded-xl border p-4 space-y-2.5 ${styles[variant]}`}
    >
      <div className="flex items-start gap-2.5">
        {variant === "blocked" ? (
          <ShieldAlert className="w-5 h-5 text-[#F43F5E] shrink-0 mt-0.5" aria-hidden="true" />
        ) : variant === "escalated" ? (
          <AlertTriangle className="w-5 h-5 text-[#FBBF24] shrink-0 mt-0.5" aria-hidden="true" />
        ) : (
          <ShieldCheck className="w-5 h-5 text-[#34D399] shrink-0 mt-0.5" aria-hidden="true" />
        )}
        <div className="min-w-0 flex-1">
          <div className={`text-sm font-semibold ${decisionColor[variant]}`}>{title}</div>
          <p className="text-xs text-[#F1F5F9]/90 mt-0.5 leading-relaxed">{message}</p>
        </div>
      </div>

      <div className="pt-2.5 border-t border-white/10 flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-[11px] font-medium text-[#94A3B8]">
            Guard decision
          </div>
          <div className={`text-sm font-mono font-semibold tracking-wide ${decisionColor[variant]}`}>
            {decision}
          </div>
        </div>
        <div className="text-right font-mono text-[11px] text-[#94A3B8] space-y-0.5">
          {policyId && <div className="text-[#F1F5F9]">{policyId}</div>}
          {timestamp && (
            <div className="text-[10px] text-[#64748B]">
              {new Date(timestamp).toLocaleTimeString()}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/* 8. VerificationStep — Progressive Verification Timeline Step */
export function VerificationStep({
  stepNumber,
  title,
  detail,
  state,
  isLast = false,
}: {
  stepNumber: number;
  title: string;
  detail: string;
  state: "completed" | "failed" | "warning" | "active" | "pending";
  isLast?: boolean;
}) {
  const numColor =
    state === "failed"
      ? "text-[#F43F5E] border-rose-500/40 bg-rose-500/10"
      : state === "warning"
      ? "text-[#FBBF24] border-amber-500/40 bg-amber-500/10"
      : state === "completed"
      ? "text-[#2DD4BF] border-teal-500/40 bg-teal-500/10"
      : state === "active"
      ? "text-[#818CF8] border-indigo-500/40 bg-indigo-500/15 animate-pulse"
      : "text-[#64748B] border-[#263244] bg-[#0B101B]";

  const detailColor =
    state === "failed"
      ? "text-[#F43F5E]"
      : state === "warning"
      ? "text-[#FBBF24]"
      : state === "completed"
      ? "text-[#94A3B8]"
      : "text-[#64748B]";

  return (
    <div className="flex gap-3">
      <div className="flex flex-col items-center">
        <div
          className={`w-6 h-6 rounded-full border text-[11px] font-mono font-semibold flex items-center justify-center shrink-0 ${numColor}`}
        >
          {stepNumber}
        </div>
        {!isLast && <div className="w-px flex-1 bg-[#263244] my-1 min-h-[16px]" />}
      </div>
      <div className="pb-3 min-w-0">
        <div className="text-xs font-medium text-[#F1F5F9]">{title}</div>
        <div className={`text-[11px] font-mono mt-0.5 break-words ${detailColor}`}>{detail}</div>
      </div>
    </div>
  );
}

/* 9. IncidentCard */
export function IncidentCard({
  auditId,
  callId,
  agentId,
  verdict,
  severity,
  riskScore,
  summary,
}: {
  auditId: string;
  callId: string;
  agentId: string;
  verdict: AuditVerdict;
  severity: string | null;
  riskScore: number;
  summary: string;
}) {
  return (
    <Link
      href={`/audits/${auditId}`}
      className="sentinel-card-interactive p-4 flex flex-col gap-2 block group"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-xs font-semibold text-[#2DD4BF] group-hover:underline">
          {callId}
        </span>
        <div className="flex items-center gap-1.5">
          <SeverityBadge severity={severity} />
          <VerdictBadge verdict={verdict} />
        </div>
      </div>
      <p className="text-xs text-[#94A3B8] line-clamp-2">{summary}</p>
      <div className="flex items-center justify-between text-[11px] font-mono text-[#64748B]">
        <span>{agentId}</span>
        <span>Risk {riskScore}/100</span>
      </div>
    </Link>
  );
}

/* 10. EventTimeline */
export function EventTimeline({
  events,
}: {
  events: {
    id: string;
    eventType: string;
    provenance: string;
    description: string;
    timestamp: string;
    badge?: string;
  }[];
}) {
  if (events.length === 0) {
    return <div className="text-xs text-[#64748B] py-3">No events recorded yet.</div>;
  }
  return (
    <div className="space-y-1.5 font-mono text-[11px]">
      {events.map((ev) => {
        const isBlock = ev.badge === "BLOCK";
        const isAllow = ev.badge === "ALLOW";
        const isTrusted = ev.provenance.includes("trusted");
        return (
          <div
            key={ev.id}
            className="px-3 py-2 rounded-lg bg-[#0B101B] border border-[#263244] flex items-start justify-between gap-2.5"
          >
            <div className="min-w-0 space-y-0.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[#2DD4BF] font-medium">{ev.eventType}</span>
                <span
                  className={`px-1.5 py-0.2 rounded text-[10px] border ${
                    isTrusted
                      ? "bg-emerald-500/10 text-[#34D399] border-emerald-500/25"
                      : "bg-slate-800 text-[#94A3B8] border-[#263244]"
                  }`}
                >
                  {ev.provenance}
                </span>
              </div>
              <div className="text-[#94A3B8] font-sans text-xs break-words">{ev.description}</div>
            </div>
            <div className="shrink-0 flex flex-col items-end gap-1">
              {ev.badge && (
                <span
                  className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                    isBlock
                      ? "bg-rose-500/20 text-[#F43F5E]"
                      : isAllow
                      ? "bg-emerald-500/15 text-[#34D399]"
                      : "bg-[#1E293B] text-[#94A3B8]"
                  }`}
                >
                  {ev.badge}
                </span>
              )}
              <span className="text-[10px] text-[#64748B] inline-flex items-center gap-1">
                <Clock className="w-2.5 h-2.5" />
                {new Date(ev.timestamp).toLocaleTimeString()}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* 11. EvidencePanel */
export function EvidencePanel({
  evidence,
  onSelectTurn,
}: {
  evidence: EvidenceRecord[];
  onSelectTurn?: (turnId: number) => void;
}) {
  if (evidence.length === 0) {
    return <div className="text-xs text-[#64748B]">No evidence artifacts attached.</div>;
  }
  return (
    <div className="space-y-2">
      {evidence.map((ev) => {
        const isTrusted = ev.event_provenance === "trusted_system";
        const clickable =
          onSelectTurn && ev.conversation_turn_id !== null && ev.conversation_turn_id !== undefined;
        return (
          <div
            key={ev.evidence_id}
            onClick={() => clickable && onSelectTurn(ev.conversation_turn_id!)}
            className={`p-3 rounded-lg bg-[#0B101B] border border-[#263244] text-xs space-y-1.5 ${
              clickable ? "cursor-pointer hover:border-[#2DD4BF]/50 transition-colors" : ""
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-[#F1F5F9] font-medium">{ev.source_type}</span>
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-mono font-semibold border ${
                  isTrusted
                    ? "bg-emerald-500/12 text-[#34D399] border-emerald-500/30"
                    : ev.event_provenance === "llm"
                    ? "bg-indigo-500/12 text-[#818CF8] border-indigo-500/30"
                    : "bg-amber-500/12 text-[#FBBF24] border-amber-500/30"
                }`}
              >
                {isTrusted ? "TRUSTED SYSTEM" : ev.event_provenance.toUpperCase()} • {ev.reliability}
              </span>
            </div>
            <p className="text-[#94A3B8]">{ev.explanation}</p>
            <div className="flex items-center justify-between gap-2 font-mono text-[11px] text-[#64748B]">
              <span className="truncate">{ev.redacted_content}</span>
              {clickable && (
                <span className="text-[#2DD4BF] shrink-0 inline-flex items-center gap-0.5">
                  Turn {ev.conversation_turn_id} <ChevronRight className="w-3 h-3" />
                </span>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* 12. EmptyState */
export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="sentinel-card p-10 flex flex-col items-center justify-center text-center space-y-3">
      <div className="w-11 h-11 rounded-xl bg-[#1E293B] border border-[#263244] flex items-center justify-center text-[#64748B]">
        <Inbox className="w-5 h-5" />
      </div>
      <div className="space-y-1">
        <h3 className="text-sm font-semibold text-[#F1F5F9]">{title}</h3>
        <p className="text-xs text-[#94A3B8] max-w-md">{description}</p>
      </div>
      {action && <div className="pt-1">{action}</div>}
    </div>
  );
}

/* 13. LoadingSkeleton */
export function LoadingSkeleton({ rows = 4, height = "h-24" }: { rows?: number; height?: string }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4" aria-busy="true">
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className={`${height} rounded-xl bg-[#111827] border border-[#263244] animate-pulse`}
        />
      ))}
    </div>
  );
}

/* 14. ErrorState */
export function ErrorState({
  title = "Backend connection error",
  message,
  onRetry,
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm text-rose-200"
    >
      <div className="flex items-start gap-2.5">
        <AlertOctagon className="w-4 h-4 text-[#F43F5E] shrink-0 mt-0.5" />
        <div>
          <div className="font-semibold text-[#F43F5E] text-xs uppercase tracking-wide">{title}</div>
          <div className="text-xs text-rose-200/90 mt-0.5">{message}</div>
        </div>
      </div>
      {onRetry && (
        <button
          onClick={onRetry}
          className="sentinel-btn-secondary px-3 py-1.5 text-xs inline-flex items-center gap-1.5 shrink-0"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Retry
        </button>
      )}
    </div>
  );
}

/* 15. DataTable */
export function DataTable({
  headers,
  children,
}: {
  headers: string[];
  children: React.ReactNode;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm border-collapse">
        <thead className="bg-[#0B101B] text-[11px] font-mono uppercase tracking-wider text-[#64748B] border-b border-[#263244]">
          <tr>
            {headers.map((h) => (
              <th key={h} className="px-4 py-3 font-medium whitespace-nowrap">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-[#263244]/70">{children}</tbody>
      </table>
    </div>
  );
}

/* 16. ConfirmationModal */
export function ConfirmationModal({
  open,
  title,
  description,
  confirmLabel = "Confirm",
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onCancel]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.18 }}
            className="sentinel-card max-w-md w-full p-5 space-y-4 bg-[#111827]"
            role="dialog"
            aria-modal="true"
          >
            <div className="flex items-start justify-between gap-2">
              <h3 className="text-base font-semibold text-[#F1F5F9]">{title}</h3>
              <button
                onClick={onCancel}
                aria-label="Close modal"
                className="text-[#64748B] hover:text-[#F1F5F9]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[#94A3B8] leading-relaxed">{description}</p>
            <div className="flex justify-end gap-2 pt-2">
              <button onClick={onCancel} className="sentinel-btn-secondary px-3.5 py-2 text-xs">
                Cancel
              </button>
              <button onClick={onConfirm} className="sentinel-btn-primary px-4 py-2 text-xs">
                {confirmLabel}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/* 17. ToastNotification */
export function ToastNotification({
  message,
  type = "info",
  onDismiss,
}: {
  message: string | null;
  type?: "success" | "error" | "info";
  onDismiss: () => void;
}) {
  const icon =
    type === "success" ? (
      <CheckCircle2 className="w-4 h-4 text-[#34D399]" />
    ) : type === "error" ? (
      <AlertOctagon className="w-4 h-4 text-[#F43F5E]" />
    ) : (
      <Cpu className="w-4 h-4 text-[#2DD4BF]" />
    );

  return (
    <AnimatePresence>
      {message && (
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 16 }}
          transition={{ duration: 0.2 }}
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-50 max-w-sm rounded-xl border border-[#263244] bg-[#111827]/95 backdrop-blur-md px-4 py-3 shadow-xl flex items-center gap-3 text-xs text-[#F1F5F9]"
        >
          {icon}
          <span className="flex-1">{message}</span>
          <button
            onClick={onDismiss}
            aria-label="Dismiss notification"
            className="text-[#64748B] hover:text-[#F1F5F9]"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
