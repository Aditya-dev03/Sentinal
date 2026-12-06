import { AlertTriangle, CheckCircle2, HelpCircle, MinusCircle, ShieldAlert } from "lucide-react";
import { AuditVerdict, InvariantStatus, SeverityLevel } from "@/types/sentinel";

export function VerdictBadge({ verdict }: { verdict: AuditVerdict }) {
  const config: Record<AuditVerdict, { cls: string; icon: React.ReactNode; label: string }> = {
    COMPLIANT: {
      cls: "bg-emerald-500/12 text-[#34D399] border-emerald-500/30",
      icon: <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
      label: "COMPLIANT",
    },
    REVIEW_REQUIRED: {
      cls: "bg-amber-500/12 text-[#FBBF24] border-amber-500/30",
      icon: <HelpCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
      label: "REVIEW REQUIRED",
    },
    NON_COMPLIANT: {
      cls: "bg-rose-500/12 text-[#F43F5E] border-rose-500/35",
      icon: <ShieldAlert className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
      label: "NON COMPLIANT",
    },
  };
  const c = config[verdict];
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-mono font-semibold tracking-wide border ${c.cls}`}
    >
      {c.icon}
      <span>{c.label}</span>
    </span>
  );
}

export function InvariantBadge({ status }: { status: InvariantStatus }) {
  const config: Record<InvariantStatus, { cls: string; icon: React.ReactNode }> = {
    PASS: {
      cls: "bg-emerald-500/12 text-[#34D399] border-emerald-500/30",
      icon: <CheckCircle2 className="w-3 h-3 shrink-0" aria-hidden="true" />,
    },
    UNKNOWN: {
      cls: "bg-amber-500/12 text-[#FBBF24] border-amber-500/30",
      icon: <HelpCircle className="w-3 h-3 shrink-0" aria-hidden="true" />,
    },
    FAIL: {
      cls: "bg-rose-500/12 text-[#F43F5E] border-rose-500/35",
      icon: <AlertTriangle className="w-3 h-3 shrink-0" aria-hidden="true" />,
    },
    NOT_APPLICABLE: {
      cls: "bg-slate-800/80 text-slate-400 border-slate-700",
      icon: <MinusCircle className="w-3 h-3 shrink-0" aria-hidden="true" />,
    },
  };
  const c = config[status];
  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-mono font-semibold border ${c.cls}`}
    >
      {c.icon}
      <span>{status}</span>
    </span>
  );
}

export function SeverityBadge({ severity }: { severity?: SeverityLevel | string | null }) {
  if (!severity) return <span className="text-xs text-slate-500 font-mono">—</span>;
  const map: Record<string, string> = {
    Critical: "bg-rose-500/15 text-[#F43F5E] border-rose-500/40",
    High: "bg-orange-500/12 text-orange-300 border-orange-500/35",
    Medium: "bg-amber-500/12 text-[#FBBF24] border-amber-500/30",
    Low: "bg-slate-800/80 text-slate-300 border-slate-700",
  };
  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-mono font-medium border ${
        map[severity] || "bg-slate-800 text-slate-300 border-slate-700"
      }`}
    >
      <span
        aria-hidden="true"
        className={`w-1.5 h-1.5 rounded-full ${
          severity === "Critical"
            ? "bg-[#F43F5E]"
            : severity === "High"
            ? "bg-orange-400"
            : severity === "Medium"
            ? "bg-[#FBBF24]"
            : "bg-slate-400"
        }`}
      />
      <span>{severity}</span>
    </span>
  );
}
