"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FileBarChart2,
  FlaskConical,
  LayoutDashboard,
  ListChecks,
  Menu,
  Mic,
  Radio,
  Scale,
  Shield,
  ShieldCheck,
  X,
} from "lucide-react";

import { sentinelApi } from "@/services/api";
import { ProviderHealth } from "@/types/sentinel";

const NAV_ITEMS = [
  { href: "/", label: "Overview", icon: LayoutDashboard },
  { href: "/live", label: "Live Monitor", icon: Radio },
  { href: "/audits", label: "Audits", icon: ListChecks },
  { href: "/audio", label: "Audio Audit", icon: Mic },
  { href: "/policies", label: "Policies", icon: Scale },
  { href: "/lab", label: "Testing Lab", icon: FlaskConical },
  { href: "/guard", label: "Runtime Guard", icon: Shield },
  { href: "/benchmarks", label: "Performance", icon: Activity },
  { href: "/reports", label: "Reports", icon: FileBarChart2 },
];

export function Sidebar() {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);
  const [backendOnline, setBackendOnline] = useState<boolean | null>(null);
  const [providerHealth, setProviderHealth] = useState<ProviderHealth | null>(null);

  useEffect(() => {
    let active = true;
    sentinelApi
      .health()
      .then((h) => {
        if (!active) return;
        setBackendOnline(true);
        if (h.provider_health) setProviderHealth(h.provider_health);
      })
      .catch(() => {
        if (!active) return;
        setBackendOnline(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const activeProvider = (providerHealth?.active_provider || "").toLowerCase();
  const isLiveProvider =
    (activeProvider === "gemini" || activeProvider === "openai") &&
    providerHealth?.mode === "online" &&
    providerHealth?.api_available !== false &&
    providerHealth?.api_key_configured !== false;

  const configuredModel =
    providerHealth?.configured_model ||
    (providerHealth?.configured_provider === "gemini"
      ? providerHealth?.configured_gemini_model || "gemini-3.5-flash-lite"
      : providerHealth?.configured_openai_model || "gpt-5.4-mini");

  const statusSummary =
    backendOnline === false
      ? "API offline"
      : backendOnline === null
      ? "Checking..."
      : isLiveProvider
      ? activeProvider === "gemini"
        ? "Gemini live"
        : "OpenAI live"
      : "Offline demo mode";

  const statusDotClass =
    backendOnline === false
      ? "bg-[#FB7185]"
      : backendOnline === null
      ? "bg-[#64748B]"
      : isLiveProvider
      ? "bg-[#34D399]"
      : "bg-[#FBBF24]";

  const navContent = (isCompact: boolean) => (
    <div className="flex flex-col h-full">
      {/* Brand Mark */}
      <div className="px-4 py-4 border-b border-[#263243] flex items-center justify-between gap-2">
        <Link href="/" className="flex items-center gap-2.5 min-w-0">
          <div className="h-8 w-8 rounded-lg bg-[#2DD4BF]/12 border border-[#2DD4BF]/30 flex items-center justify-center text-[#2DD4BF] shrink-0">
            <ShieldCheck className="w-4 h-4" />
          </div>
          {!isCompact && (
            <div className="text-[16px] font-semibold tracking-tight text-[#F1F5F9] leading-none">
              sentinel<span className="text-[#2DD4BF]">.</span>
            </div>
          )}
        </Link>
        <button
          type="button"
          onClick={() => setCollapsed(!collapsed)}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          className="hidden lg:flex items-center justify-center w-7 h-7 rounded-lg text-[#64748B] hover:text-[#F1F5F9] hover:bg-[#1C2533] transition-colors shrink-0"
        >
          {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
        </button>
      </div>

      {/* Compact Navigation */}
      <nav className="flex-1 px-2.5 py-3 space-y-0.5 overflow-y-auto" aria-label="Primary Navigation">
        {NAV_ITEMS.map((item) => {
          const active =
            item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setMobileOpen(false)}
              title={isCompact ? item.label : undefined}
              className={`flex items-center gap-3 px-2.5 py-2 rounded-lg text-sm font-medium transition-colors ${
                active
                  ? "bg-[#1C2533] text-[#F1F5F9]"
                  : "text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-[#17202E]"
              } ${isCompact ? "justify-center" : ""}`}
            >
              <Icon
                className={`w-4 h-4 shrink-0 ${
                  active ? "text-[#2DD4BF]" : "text-[#64748B]"
                }`}
              />
              {!isCompact && <span className="truncate">{item.label}</span>}
            </Link>
          );
        })}
      </nav>

      {/* Expandable System Status Footer */}
      <div className="p-2.5 border-t border-[#263243]">
        <button
          type="button"
          onClick={() => !isCompact && setStatusOpen((v) => !v)}
          className={`w-full flex items-center ${
            isCompact ? "justify-center" : "justify-between"
          } gap-2 px-2 py-1.5 rounded-lg text-xs text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-[#17202E] transition-colors`}
          title={statusSummary}
        >
          <span className="inline-flex items-center gap-2 min-w-0">
            <span className={`w-2 h-2 rounded-full shrink-0 ${statusDotClass}`} />
            {!isCompact && <span className="truncate font-medium">{statusSummary}</span>}
          </span>
          {!isCompact && (
            <ChevronDown
              className={`w-3.5 h-3.5 text-[#64748B] shrink-0 transition-transform ${
                statusOpen ? "rotate-180" : ""
              }`}
            />
          )}
        </button>

        {!isCompact && statusOpen && (
          <div className="mt-2 px-2.5 py-2.5 rounded-lg bg-[#090D15] border border-[#263243] space-y-1.5 text-[11px]">
            <div className="flex justify-between gap-2">
              <span className="text-[#64748B]">Backend API</span>
              <span className={backendOnline ? "text-[#34D399]" : "text-[#FB7185]"}>
                {backendOnline ? "Connected" : "Offline"}
              </span>
            </div>
            {providerHealth && (
              <>
                <div className="flex justify-between gap-2">
                  <span className="text-[#64748B]">Configured</span>
                  <span className="font-mono text-[#F1F5F9] truncate">
                    {configuredModel}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#64748B]">Semantic eval</span>
                  <span className="text-[#F1F5F9]">
                    {isLiveProvider
                      ? activeProvider === "gemini"
                        ? "Gemini live"
                        : "OpenAI live"
                      : "Offline fallback"}
                  </span>
                </div>
                {!isLiveProvider && providerHealth.last_error_category && (
                  <div className="pt-1 border-t border-[#263243] text-[#FBBF24] leading-snug">
                    Provider unavailable ({providerHealth.last_error_category}).
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <>
      {/* Mobile Top Bar */}
      <div className="lg:hidden fixed top-0 inset-x-0 z-40 h-14 bg-[#0C111B]/95 backdrop-blur border-b border-[#263243] px-4 flex items-center justify-between print:hidden">
        <Link href="/" className="flex items-center gap-2">
          <div className="h-7 w-7 rounded-lg bg-[#2DD4BF]/12 border border-[#2DD4BF]/30 flex items-center justify-center text-[#2DD4BF]">
            <ShieldCheck className="w-4 h-4" />
          </div>
          <span className="font-semibold text-[#F1F5F9]">
            sentinel<span className="text-[#2DD4BF]">.</span>
          </span>
        </Link>
        <button
          type="button"
          onClick={() => setMobileOpen(!mobileOpen)}
          aria-label="Toggle navigation menu"
          className="p-2 rounded-lg text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-[#1C2533]"
        >
          {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </div>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-30 pt-14 bg-black/60 backdrop-blur-xs">
          <div className="w-60 h-full bg-[#0C111B] border-r border-[#263243]">
            {navContent(false)}
          </div>
        </div>
      )}

      {/* Desktop Collapsible Sidebar */}
      <aside
        className={`hidden lg:flex flex-col shrink-0 border-r border-[#263243] bg-[#0C111B] min-h-screen sticky top-0 h-screen transition-[width] duration-150 ease-out print:hidden ${
          collapsed ? "w-[68px]" : "w-56"
        }`}
      >
        {navContent(collapsed)}
      </aside>
    </>
  );
}
