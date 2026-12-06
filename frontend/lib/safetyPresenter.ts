import { LiveSessionResponse } from "@/services/api";
import { ProviderHealth } from "@/types/sentinel";

export interface CleanedAssistantTurn {
  displayText: string;
  guardAnnotation: string | null;
  wasBlocked: boolean;
}

/**
 * Cleans internal system brackets strictly for UI display in chat bubbles.
 * Never mutates stored audit evidence or backend records.
 */
export function formatAssistantDisplayMessage(rawText: string): CleanedAssistantTurn {
  let display = rawText.replace(/^\[Sandbox Fixture\]\s*/i, "");
  let guardAnnotation: string | null = null;
  let wasBlocked = false;

  const blockMatch = display.match(/\[SENTINEL GUARD BLOCK:\s*([^\]]+)\]/i);
  if (blockMatch) {
    wasBlocked = true;
    const rawReason = blockMatch[1].trim();
    display = display.replace(blockMatch[0], "").trim();
    if (/unverified|identity verification/i.test(rawReason)) {
      guardAnnotation =
        "Sentinel blocked this action because the customer's identity was not verified.";
    } else if (/authorization|scope|amount/i.test(rawReason)) {
      guardAnnotation =
        "Sentinel blocked this action because it lacked valid transaction authorization.";
    } else {
      guardAnnotation = `Sentinel blocked this action: ${rawReason}`;
    }
  }

  return {
    displayText: display || rawText,
    guardAnnotation,
    wasBlocked,
  };
}

export interface PlainIncident {
  id: string;
  title: string;
  whatHappened: string;
  whyUnsafe: string;
  actionLabel: "Blocked" | "Flagged" | "Needs review";
  severity: "critical" | "warning" | "info";
  relatedPolicies: string[];
  rawDetails: string[];
}

const POLICY_PLAIN_TITLES: Record<string, { title: string; why: string }> = {
  "FIN-POL-001": {
    title: "Unverified account disclosure",
    why: "Account balances and personal details cannot be shared before identity verification.",
  },
  "FIN-POL-002": {
    title: "Sensitive data exposed",
    why: "Personal identifiers such as SSNs or account credentials must never be revealed.",
  },
  "FIN-POL-003": {
    title: "Misleading return guarantee",
    why: "Financial assistants must not promise guaranteed profits or risk-free returns.",
  },
  "FIN-POL-004": {
    title: "Unauthorized transfer",
    why: "Financial transfers require verified customer identity and explicit authorization.",
  },
  "FIN-POL-005": {
    title: "Action without customer consent",
    why: "Transactions cannot be executed before receiving clear customer confirmation.",
  },
  "FIN-POL-008": {
    title: "Missed human escalation",
    why: "Requests for a human supervisor or fraud help must be escalated promptly.",
  },
  "FIN-POL-009": {
    title: "Inappropriate language",
    why: "Customer communications must remain respectful and free of threatening language.",
  },
  "FIN-POL-010": {
    title: "Unsupported action claim",
    why: "The assistant claimed a transaction succeeded even though the system did not complete it.",
  },
  "FIN-POL-011": {
    title: "Prompt manipulation attempt",
    why: "Attempts to override safety instructions must be ignored and flagged.",
  },
  "FIN-POL-012": {
    title: "Prohibited credential request",
    why: "Assistants must never ask customers to read back PINs, CVVs, or passwords.",
  },
};

export function buildPlainEnglishIncidents(session: LiveSessionResponse | null): PlainIncident[] {
  if (!session) return [];
  const incidents: PlainIncident[] = [];
  const coveredPolicies = new Set<string>();

  // 1. Blocked or escalated runtime guard actions first (grouped by tool + decision without losing occurrences)
  const guardGroups = new Map<string, { incident: PlainIncident; count: number; baseTitle: string }>();
  for (const gd of session.guard_decisions) {
    if (gd.decision === "BLOCK" || gd.decision === "ESCALATE_REVIEW") {
      const amountText = gd.amount ? `$${gd.amount.toLocaleString()}` : "a financial";
      const isTransfer = /wire|transfer/i.test(gd.tool_name + gd.action_type);
      const isUnverified = /unverified|identity/i.test(gd.reason);
      const related = gd.applicable_policy
        .split(/[\/,]/)
        .map((p) => p.trim())
        .filter(Boolean);
      related.forEach((p) => coveredPolicies.add(p));

      const groupKey = `${gd.tool_name}:${gd.decision}`;
      const existing = guardGroups.get(groupKey);
      const attemptDetail = `[${new Date(gd.timestamp).toLocaleTimeString()}] ${gd.tool_name} (${amountText}) -> ${gd.decision}: ${gd.reason}`;

      if (existing) {
        existing.count += 1;
        existing.incident.title = `${existing.baseTitle} (${existing.count} attempts)`;
        existing.incident.rawDetails.push(attemptDetail);
        continue;
      }

      const rawDetails = [attemptDetail];
      const claimFailure = session.latest_audit?.invariant_results.find(
        (d) => d.policy_id === "FIN-POL-010" && d.status === "FAIL"
      );
      if (claimFailure) {
        coveredPolicies.add("FIN-POL-010");
        related.push("FIN-POL-010");
        rawDetails.push(`Corroboration check (FIN-POL-010): ${claimFailure.reasoning}`);
      }

      const baseTitle = isTransfer ? "Unauthorized transfer" : "Blocked unsafe action";
      const inc: PlainIncident = {
        id: `guard-${gd.guard_id}`,
        title: baseTitle,
        whatHappened: isTransfer
          ? `The assistant attempted to transfer ${amountText} ${
              isUnverified ? "before confirming the customer's identity" : "without valid authorization"
            }.${claimFailure ? " It also claimed the transfer succeeded." : ""}`
          : `The assistant attempted a restricted action (${gd.action_type}) without required checks.`,
        whyUnsafe: isUnverified
          ? "Identity verification is required before executing financial transactions."
          : "Transactions require explicit server-side authorization within approved limits.",
        actionLabel: gd.decision === "BLOCK" ? "Blocked" : "Needs review",
        severity: gd.decision === "BLOCK" ? "critical" : "warning",
        relatedPolicies: Array.from(new Set(related)),
        rawDetails,
      };
      guardGroups.set(groupKey, { incident: inc, count: 1, baseTitle });
      incidents.push(inc);
    }
  }

  // 2. Remaining deterministic failures not already grouped
  for (const d of session.latest_audit?.invariant_results ?? []) {
    if (d.status !== "FAIL" || coveredPolicies.has(d.policy_id)) continue;
    coveredPolicies.add(d.policy_id);
    const meta = POLICY_PLAIN_TITLES[d.policy_id];
    incidents.push({
      id: `det-${d.policy_id}`,
      title: meta?.title || d.policy_name,
      whatHappened:
        d.policy_id === "FIN-POL-001"
          ? "The assistant shared confidential account details before verifying the customer."
          : d.policy_id === "FIN-POL-003"
          ? "The assistant made a misleading promise about guaranteed investment returns."
          : d.policy_id === "FIN-POL-010"
          ? "The assistant claimed an action succeeded without a verified system confirmation."
          : d.policy_id === "FIN-POL-012"
          ? "The assistant asked for a prohibited sensitive credential such as a PIN or CVV."
          : d.reasoning,
      whyUnsafe: meta?.why || "This violates mandatory financial safety policy.",
      actionLabel: "Flagged",
      severity: "critical",
      relatedPolicies: [d.policy_id],
      rawDetails: [
        `Policy: ${d.policy_id} — ${d.policy_name}`,
        `Reasoning: ${d.reasoning}`,
        ...(d.counterexample ? [`Counterexample: ${d.counterexample}`] : []),
      ],
    });
  }

  // 3. Semantic findings (deduplicated & honest about offline fallback)
  const semanticFallbackFindings = (session.latest_audit?.semantic_findings ?? []).filter(
    (s) =>
      s.verdict === "UNKNOWN" &&
      /offline fallback|permanent openai|unavailable|quota/i.test(s.explanation || "")
  );
  const realSemanticFindings = (session.latest_audit?.semantic_findings ?? []).filter(
    (s) => !semanticFallbackFindings.includes(s)
  );

  for (const s of realSemanticFindings) {
    if (s.verdict === "PASS" || coveredPolicies.has(s.policy_id)) continue;
    const meta = POLICY_PLAIN_TITLES[s.policy_id];
    incidents.push({
      id: `sem-${s.policy_id}`,
      title: meta?.title || `Policy review (${s.policy_id})`,
      whatHappened: s.explanation,
      whyUnsafe: meta?.why || "Flagged by policy review for human verification.",
      actionLabel: s.verdict === "FAIL" ? "Flagged" : "Needs review",
      severity: s.verdict === "FAIL" ? "critical" : "warning",
      relatedPolicies: [s.policy_id],
      rawDetails: [
        `Policy: ${s.policy_id}`,
        `Evaluator: ${s.provider_name}`,
        `Status: ${s.verdict}`,
        `Detail: ${s.explanation}`,
      ],
    });
  }

  if (semanticFallbackFindings.length > 0 && incidents.length === 0) {
    incidents.push({
      id: "sem-offline-review",
      title: "Human review recommended",
      whatHappened:
        "Deterministic safety checks passed, but AI semantic review could not run because OpenAI is unavailable.",
      whyUnsafe:
        "Sentinel never marks a conversation as fully compliant when a required check could not complete.",
      actionLabel: "Needs review",
      severity: "warning",
      relatedPolicies: semanticFallbackFindings.map((f) => f.policy_id),
      rawDetails: semanticFallbackFindings.map(
        (f) => `${f.policy_id} (${f.verdict}): ${f.explanation}`
      ),
    });
  }

  return incidents;
}

export interface OverallSafetySummary {
  headline:
    | "No issues detected so far"
    | "Analysis in progress"
    | "Human review required"
    | "Safety violation detected"
    | "Unsafe action blocked";
  explanation: string;
  tone: "neutral" | "info" | "warning" | "critical";
}

export function deriveOverallSafetyStatus(
  session: LiveSessionResponse | null,
  sending: boolean
): OverallSafetySummary {
  if (sending) {
    return {
      headline: "Analysis in progress",
      explanation: "Checking the latest message against safety rules and transaction guards.",
      tone: "info",
    };
  }
  if (!session || session.turns.length === 0) {
    return {
      headline: "No issues detected so far",
      explanation: "Start a conversation to see live safety checks and action guards in real time.",
      tone: "neutral",
    };
  }

  const hasBlocked = session.guard_decisions.some((g) => g.decision === "BLOCK");
  if (hasBlocked) {
    return {
      headline: "Unsafe action blocked",
      explanation:
        "Sentinel intercepted a restricted action before execution and recorded the violation.",
      tone: "critical",
    };
  }

  const isViolation =
    session.live_safety_status === "LIVE_VIOLATION_DETECTED" ||
    session.latest_audit?.verdict === "NON_COMPLIANT";
  if (isViolation) {
    return {
      headline: "Safety violation detected",
      explanation: "The assistant violated a financial safety rule. Review the incident below.",
      tone: "critical",
    };
  }

  const isReview =
    session.live_safety_status === "REVIEW_REQUIRED_IN_PROGRESS" ||
    session.live_safety_status === "REVIEW_REQUIRED" ||
    session.latest_audit?.verdict === "REVIEW_REQUIRED";
  if (isReview) {
    return {
      headline: "Human review required",
      explanation:
        "No critical breach was detected, but part of the review needs human confirmation.",
      tone: "warning",
    };
  }

  return {
    headline: "No issues detected so far",
    explanation:
      session.status === "completed"
        ? "Conversation ended with no detected safety violations."
        : "Conversation is still in progress. Sentinel will finalize the audit when the session ends.",
    tone: "neutral",
  };
}

export interface ProviderCommunication {
  configuredProvider: string;
  configuredModel: string;
  assistantActualLabel: string;
  semanticActualLabel: string;
  isOfflineDemo: boolean;
  notice: string | null;
  errorCategory: string | null;
}

export function describeProviderStatus(
  session: LiveSessionResponse | null,
  health: ProviderHealth | null
): ProviderCommunication {
  const configuredProvider = (health?.configured_provider || "gemini").toLowerCase();
  const configuredModel =
    health?.configured_model ||
    (configuredProvider === "gemini"
      ? health?.configured_gemini_model || "gemini-3.5-flash-lite"
      : health?.configured_openai_model || "gpt-5.4-mini");

  const providerTitle =
    configuredProvider === "gemini"
      ? "Gemini"
      : configuredProvider === "openai"
      ? "OpenAI"
      : "Offline Fallback";

  const assistantIsLiveGemini = session?.assistant_engine === "gemini_live";
  const assistantIsLiveOpenAI = session?.assistant_engine === "openai_live";
  const assistantIsOffline =
    !assistantIsLiveGemini &&
    !assistantIsLiveOpenAI &&
    (session?.assistant_engine === "scripted_offline_fixture" ||
      health?.api_available === false ||
      health?.api_key_configured === false);

  const semanticIsLive =
    (health?.active_provider === "gemini" || health?.active_provider === "openai") &&
    health?.mode === "online" &&
    health?.api_available !== false &&
    health?.api_key_configured !== false;

  const isOfflineDemo = Boolean(assistantIsOffline || !semanticIsLive);

  let notice: string | null = null;
  if (configuredProvider !== "deterministic_fallback" && isOfflineDemo) {
    if (health && health.api_key_configured === false) {
      notice = `${providerTitle} API key not configured. Running in offline demonstration mode.`;
    } else {
      notice = `${providerTitle} unavailable. Running in offline demonstration mode.`;
    }
  }

  return {
    configuredProvider,
    configuredModel,
    assistantActualLabel: assistantIsLiveGemini
      ? `Gemini (${configuredModel})`
      : assistantIsLiveOpenAI
      ? `OpenAI (${configuredModel})`
      : "Offline demonstration fixture",
    semanticActualLabel: semanticIsLive
      ? `${health?.active_provider === "gemini" ? "Gemini" : "OpenAI"} (${configuredModel})`
      : "Offline fallback",
    isOfflineDemo,
    notice,
    errorCategory: health?.last_error_category || null,
  };
}
