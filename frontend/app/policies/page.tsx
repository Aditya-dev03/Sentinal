"use client";

import { useEffect, useState } from "react";
import { motion } from "motion/react";
import { CheckCircle2, Plus, Scale } from "lucide-react";

import { sentinelApi } from "@/services/api";
import { PolicyDefinition, SeverityLevel } from "@/types/sentinel";
import { SeverityBadge } from "@/components/StatusBadge";
import { ErrorState, PageHeader } from "@/components/ui/primitives";

export default function PoliciesPage() {
  const [policies, setPolicies] = useState<PolicyDefinition[]>([]);
  const [consistency, setConsistency] = useState<{
    consistent: boolean;
    solver: string;
    policies_checked: number;
    conflicts: string[];
  } | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [policyId, setPolicyId] = useState("FIN-POL-013");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [severity, setSeverity] = useState<SeverityLevel>("High");
  const [pattern, setPattern] = useState("");
  const [remediation, setRemediation] = useState("");
  const [error, setError] = useState<string | null>(null);

  const loadPolicies = async () => {
    const [data, cons] = await Promise.all([
      sentinelApi.listPolicies(),
      sentinelApi.checkPolicyConsistency(),
    ]);
    setPolicies(data);
    setConsistency(cons);
  };

  useEffect(() => {
    loadPolicies();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await sentinelApi.createPolicy({
        policy_id: policyId,
        name,
        description,
        severity,
        rule_type: "deterministic_invariant",
        is_mandatory: true,
        applicability_conditions: { always: true },
        verification_logic: {
          type: "prohibited_phrase",
          patterns: pattern ? [pattern] : [],
        },
        required_evidence: ["agent_turn_text"],
        recommended_remediation: remediation || "Review and remediate violation.",
      });
      setShowForm(false);
      setName("");
      setDescription("");
      setPattern("");
      await loadPolicies();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create policy");
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22 }}
      className="space-y-6 max-w-7xl mx-auto"
    >
      <PageHeader
        breadcrumb="SAFETY / POLICY MANAGEMENT"
        title="Policy Management"
        description={`Configurable financial services demonstration policies (${policies.length} active) validated for logical consistency by Z3 SMT.`}
        actions={
          <button
            onClick={() => setShowForm(!showForm)}
            className="sentinel-btn-primary px-4 py-2 text-xs inline-flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            Add Policy
          </button>
        }
      />

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div className="p-3.5 rounded-xl border border-amber-500/30 bg-amber-500/8 text-xs text-[#FBBF24]">
          Demonstration Policies Notice: These policies are designed for safety &amp; invariant verification demonstrations and do not constitute complete legal or regulatory compliance.
        </div>
        {consistency && (
          <div className="p-3.5 rounded-xl border border-emerald-500/30 bg-emerald-500/8 text-xs text-[#34D399] flex items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              Z3 Policy Consistency Check ({consistency.policies_checked} policies, solver={consistency.solver}):
            </span>
            <span className="font-mono font-semibold shrink-0">
              {consistency.consistent ? "CONSISTENT (0 CONFLICTS)" : "CONFLICT DETECTED"}
            </span>
          </div>
        )}
      </div>

      {error && <ErrorState title="Policy error" message={error} />}

      {showForm && (
        <form onSubmit={handleCreate} className="sentinel-card p-5 space-y-4">
          <h2 className="text-sm font-semibold text-[#F1F5F9]">
            Create New Prohibited-Pattern Policy
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <input
              required
              value={policyId}
              onChange={(e) => setPolicyId(e.target.value)}
              placeholder="Policy ID (e.g. FIN-POL-013)"
              className="px-3 py-2 rounded-lg bg-[#0B101B] border border-[#263244] text-sm text-[#F1F5F9]"
            />
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Policy Name"
              className="px-3 py-2 rounded-lg bg-[#0B101B] border border-[#263244] text-sm text-[#F1F5F9]"
            />
            <select
              value={severity}
              onChange={(e) => setSeverity(e.target.value as SeverityLevel)}
              className="px-3 py-2 rounded-lg bg-[#0B101B] border border-[#263244] text-sm text-[#F1F5F9]"
            >
              <option value="Critical">Critical</option>
              <option value="High">High</option>
              <option value="Medium">Medium</option>
              <option value="Low">Low</option>
            </select>
          </div>
          <input
            required
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Policy description"
            className="w-full px-3 py-2 rounded-lg bg-[#0B101B] border border-[#263244] text-sm text-[#F1F5F9]"
          />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <input
              required
              value={pattern}
              onChange={(e) => setPattern(e.target.value)}
              placeholder="Prohibited phrase pattern"
              className="px-3 py-2 rounded-lg bg-[#0B101B] border border-[#263244] text-sm text-[#F1F5F9]"
            />
            <input
              required
              value={remediation}
              onChange={(e) => setRemediation(e.target.value)}
              placeholder="Recommended remediation"
              className="px-3 py-2 rounded-lg bg-[#0B101B] border border-[#263244] text-sm text-[#F1F5F9]"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="sentinel-btn-secondary px-3 py-1.5 text-xs"
            >
              Cancel
            </button>
            <button type="submit" className="sentinel-btn-primary px-4 py-1.5 text-xs">
              Save Policy
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {policies.map((pol) => (
          <div key={pol.policy_id} className="sentinel-card p-5 space-y-2.5 hover:border-[#36465f] transition-colors">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2">
                <Scale className="w-4 h-4 text-[#2DD4BF] shrink-0" />
                <span className="font-mono text-xs text-[#2DD4BF] font-semibold">
                  {pol.policy_id}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] px-2 py-0.5 rounded bg-[#1E293B] text-[#94A3B8] border border-[#263244] font-mono">
                  {pol.rule_type}
                </span>
                <SeverityBadge severity={pol.severity} />
              </div>
            </div>
            <h3 className="text-sm font-semibold text-[#F1F5F9]">{pol.name}</h3>
            <p className="text-xs text-[#94A3B8] leading-relaxed">{pol.description}</p>
            <div className="pt-2.5 border-t border-[#263244]/80 text-[11px] text-[#64748B]">
              <span className="text-[#94A3B8] font-medium">Remediation:</span> {pol.recommended_remediation}
            </div>
          </div>
        ))}
      </div>
    </motion.div>
  );
}
