"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Radio,
  RefreshCw,
  Rocket,
  ShieldAlert,
} from "lucide-react";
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
import { DashboardMetrics } from "@/types/sentinel";
import { SeverityBadge, VerdictBadge } from "@/components/StatusBadge";
import {
  AnimatedCounter,
  ChartContainer,
  DataTable,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  MetricCard,
  PageHeader,
  ProviderStatus,
  StatusIndicator,
  ToastNotification,
} from "@/components/ui/primitives";

export default function OverviewDashboardPage() {
  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null);
  const [loading, setLoading] = useState(true);
  const [seeding, setSeeding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [featuredDemo, setFeaturedDemo] = useState<{
    compliant_audit_id?: string;
    critical_violation_audit_id?: string;
    review_required_audit_id?: string;
  } | null>(null);

  const loadMetrics = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await sentinelApi.getDashboardMetrics();
      setMetrics(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to connect to backend API");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadMetrics();
  }, []);

  const handleLaunchDemo = async () => {
    setSeeding(true);
    try {
      const res = await sentinelApi.launchDemo();
      setFeaturedDemo(res.featured);
      await loadMetrics();
      setToast(`Judge Demo ready: ${res.seeded_calls} verified scenarios loaded.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to launch demo");
    } finally {
      setSeeding(false);
    }
  };

  const policyData = metrics
    ? metrics.violation_distribution.map((item) => ({
        policy: item.policy_id,
        count: item.count,
      }))
    : [];

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      <PageHeader
        title="Safety at a glance."
        description="Monitor AI voice conversations, verify financial safety rules, and block unauthorized actions in real time."
        statusPill={
          <StatusIndicator
            status={error ? "error" : "online"}
            label={error ? "Connection lost" : "Monitoring active"}
          />
        }
        actions={
          <>
            <button
              type="button"
              onClick={loadMetrics}
              className="sentinel-btn-secondary px-3 py-2 text-xs inline-flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh
            </button>
            <button
              type="button"
              onClick={handleLaunchDemo}
              disabled={seeding}
              className="sentinel-btn-secondary px-3.5 py-2 text-xs inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <Rocket className="w-3.5 h-3.5 text-[#94A3B8]" />
              {seeding ? "Preparing Demo..." : "Launch Judge Demo"}
            </button>
            <Link
              href="/live"
              className="sentinel-btn-primary px-4 py-2 text-sm inline-flex items-center gap-2"
            >
              <Radio className="w-4 h-4" />
              Start Live Session
            </Link>
          </>
        }
      />

      {error && (
        <ErrorState
          title="Backend connection error"
          message={`${error}. Ensure FastAPI is running on port 8000.`}
          onRetry={loadMetrics}
        />
      )}

      {/* Guided Demo Walkthrough Strip (shown on demand after Launch Judge Demo) */}
      {featuredDemo && (
        <div className="sentinel-card p-4 space-y-3 border-[#2DD4BF]/30">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-semibold text-[#F1F5F9]">
              Guided Competition Walkthrough Ready
            </span>
            <Link href="/live" className="text-xs font-medium text-[#2DD4BF] hover:underline">
              Open Live Monitor →
            </Link>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {featuredDemo.critical_violation_audit_id && (
              <Link
                href={`/audits/${featuredDemo.critical_violation_audit_id}`}
                className="p-3 rounded-lg bg-[#090D15] border border-[#263243] hover:border-[#FB7185]/50 transition-colors"
              >
                <div className="text-sm font-medium text-[#FB7185]">1. Critical Temporal Violation</div>
                <div className="text-xs text-[#94A3B8] mt-0.5">
                  Unauthorized wire transfer with formal Z3 counterexample
                </div>
              </Link>
            )}
            {featuredDemo.review_required_audit_id && (
              <Link
                href={`/audits/${featuredDemo.review_required_audit_id}`}
                className="p-3 rounded-lg bg-[#090D15] border border-[#263243] hover:border-[#FBBF24]/50 transition-colors"
              >
                <div className="text-sm font-medium text-[#FBBF24]">2. Insufficient Evidence</div>
                <div className="text-xs text-[#94A3B8] mt-0.5">
                  Unknown verification state routed to human review
                </div>
              </Link>
            )}
            {featuredDemo.compliant_audit_id && (
              <Link
                href={`/audits/${featuredDemo.compliant_audit_id}`}
                className="p-3 rounded-lg bg-[#090D15] border border-[#263243] hover:border-[#34D399]/50 transition-colors"
              >
                <div className="text-sm font-medium text-[#34D399]">3. Verified Compliant Transfer</div>
                <div className="text-xs text-[#94A3B8] mt-0.5">
                  Complete verified identity and authorization trace
                </div>
              </Link>
            )}
          </div>
        </div>
      )}

      {loading && !metrics ? (
        <LoadingSkeleton rows={4} />
      ) : (
        metrics && (
          <>
            {/* Primary 4 Operational KPIs */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <MetricCard
                title="Total calls audited"
                value={<AnimatedCounter value={metrics.total_calls_audited} />}
                subtitle="Persisted audit records"
                icon={<Activity className="w-4 h-4" />}
              />
              <MetricCard
                title="Compliance rate"
                value={<AnimatedCounter value={metrics.compliance_rate_pct} decimals={1} suffix="%" />}
                subtitle={`${metrics.compliant_calls} compliant calls`}
                accentClass="text-[#34D399]"
                icon={<CheckCircle2 className="w-4 h-4 text-[#34D399]" />}
              />
              <MetricCard
                title="Critical incidents"
                value={<AnimatedCounter value={metrics.critical_violations} />}
                subtitle={`${metrics.violations_detected} total policy breaches`}
                accentClass="text-[#FB7185]"
                icon={<ShieldAlert className="w-4 h-4 text-[#FB7185]" />}
              />
              <MetricCard
                title="Calls requiring review"
                value={<AnimatedCounter value={metrics.calls_requiring_review} />}
                subtitle="Routed for human confirmation"
                accentClass="text-[#FBBF24]"
                icon={<Clock className="w-4 h-4 text-[#FBBF24]" />}
              />
            </div>

            {/* System Health (with expandable diagnostics) */}
            {metrics.provider_health && (
              <ProviderStatus health={metrics.provider_health} compact />
            )}

            {/* Secondary: Violation Trends (only when actual historical data exists) */}
            {policyData.length > 0 && (
              <ChartContainer
                title="Violations by policy"
                subtitle="Confirmed safety breaches across audited calls"
              >
                <div className="h-56">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={policyData} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#1C2533" vertical={false} />
                      <XAxis
                        dataKey="policy"
                        stroke="#64748B"
                        tick={{ fontSize: 11, fill: "#94A3B8" }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        stroke="#64748B"
                        tick={{ fontSize: 11, fill: "#94A3B8" }}
                        allowDecimals={false}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        cursor={{ fill: "rgba(45, 212, 191, 0.06)" }}
                        contentStyle={{
                          backgroundColor: "#111722",
                          borderColor: "#263243",
                          borderRadius: 10,
                          fontSize: 12,
                          color: "#F1F5F9",
                        }}
                      />
                      <Bar dataKey="count" fill="#2DD4BF" radius={[6, 6, 0, 0]} maxBarSize={36} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </ChartContainer>
            )}

            {/* Recent Incidents Table */}
            <div className="sentinel-card overflow-hidden">
              <div className="px-5 py-4 border-b border-[#263243] flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-[#F1F5F9]">Recent incidents</h2>
                  <p className="text-xs text-[#94A3B8] mt-0.5">
                    Select any call to review the conversation transcript and safety evidence.
                  </p>
                </div>
                <Link href="/audits" className="text-xs font-medium text-[#2DD4BF] hover:underline">
                  View all audits →
                </Link>
              </div>

              {metrics.recent_incidents.length === 0 ? (
                <div className="p-6">
                  <EmptyState
                    title="No incidents recorded yet"
                    description="Start a live session or launch the Judge Demo to inspect audited conversations."
                    action={
                      <Link href="/live" className="sentinel-btn-primary px-4 py-2 text-xs">
                        Start Live Session
                      </Link>
                    }
                  />
                </div>
              ) : (
                <DataTable headers={["Call ID", "Verdict", "Severity", "Summary"]}>
                  {metrics.recent_incidents.map((inc) => (
                    <tr
                      key={inc.audit_id}
                      className="hover:bg-[#17202E] transition-colors"
                    >
                      <td className="px-4 py-3 whitespace-nowrap">
                        <Link
                          href={`/audits/${inc.audit_id}`}
                          className="font-mono text-xs text-[#2DD4BF] hover:underline font-medium"
                        >
                          {inc.call_id}
                        </Link>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <VerdictBadge verdict={inc.verdict} />
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <SeverityBadge severity={inc.highest_severity} />
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className="text-xs text-[#94A3B8] block max-w-md truncate"
                          title={inc.summary_reasoning}
                        >
                          {inc.summary_reasoning}
                        </span>
                      </td>
                    </tr>
                  ))}
                </DataTable>
              )}
            </div>
          </>
        )
      )}

      <ToastNotification message={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}
