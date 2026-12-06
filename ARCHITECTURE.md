# Sentinel AI — System Architecture

## 1. Overview

Sentinel AI is an independent safety, invariant verification, and compliance auditing platform for autonomous voice agents operating in financial services (banking, insurance, investment assistance, loan assistance, and customer support), with a policy-driven architecture extensible to other regulated industries.

It is **not** a conversational voice bot. It is an out-of-band / post-call & batch auditing infrastructure designed to evaluate transcripts, structured tool-call logs, authorization events, and metadata against formal behavioral invariants and configurable compliance policies.

## 2. Core Design Principles

1. **Defense in Depth (Deterministic First)**: Never rely exclusively on an LLM for compliance decisions. Every call passes through deterministic preprocessing, PII redaction, and state-machine invariant verification before optional semantic AI evaluation.
2. **Deterministic Supremacy**: An LLM must never override a confirmed deterministic `FAIL`.
3. **Three-Valued Logic (`PASS` / `FAIL` / `UNKNOWN`)**: Missing or ambiguous evidence produces `UNKNOWN`, never an implicit `PASS`. `UNKNOWN` on mandatory checks routes the call to `REVIEW_REQUIRED`.
4. **Evidence Traceability**: Every finding references exact `policy_id`, turn indices, event IDs, timestamps, and verified evidence snippets.
5. **Untrusted Input Isolation**: Conversation transcripts and retrieved policy passages are treated strictly as untrusted data, never executable instructions.
6. **Offline Resilience**: The core deterministic pipeline, hybrid decision engine, and dashboard operate with zero external AI dependencies. External LLM evaluation (OpenAI Responses API via `AsyncOpenAI`) uses a provider abstraction with bounded concurrency, exponential backoff with jitter, cost guardrails, and a clearly labeled deterministic fallback provider.
7. **Privacy by Design**: Sensitive data (SSN, card numbers, account numbers, OTPs/PINs) is detected and masked in stored redacted views and dashboard/log outputs while preserving structural evidence references.

## 3. High-Level Pipeline

```
[Ingestion Layer] (JSON / CSV / Plain Text / Batch / Optional Audio Adapter)
        │
        ▼
[Preprocessing & Redaction] (Normalization, Timestamp Ordering, PII Detection/Masking, Event Extraction)
        │
        ▼
[Policy Management Engine] (12+ YAML/JSON Demonstration Policies, Applicability Filtering)
        │
        ├──► [Deterministic Invariant Engine] (State Machine: UNVERIFIED → VERIFIED → AUTHORIZED → ACTION_EXECUTED)
        │      • Temporal ordering, preconditions, prohibited/required events, cross-turn & end-of-call checks
        │      • Outputs: PASS | FAIL | UNKNOWN + evidence references
        │
        └──► [Semantic AI Evaluation Engine] (Optional / Policy-Routed)
               • Policy-grounded context (RAG-ready) + OpenAI Provider (`gpt-5.4-mini`) / Deterministic Fallback
               • Pydantic-validated JSON + transcript quote verification
        │
        ▼
[Hybrid Safety Decision Engine]
  • Aggregates Deterministic + Semantic + Input Completeness + Uncertainty
  • Verdict: COMPLIANT | REVIEW_REQUIRED | NON_COMPLIANT
  • Explainable Risk Score (0–100, uncalibrated severity-weighted sum, not a probability)
        │
        ▼
[Persistence & API Layer] (SQLAlchemy + SQLite/PostgreSQL-compatible, FastAPI REST)
        │
        ▼
[Enterprise Compliance Dashboard] (Next.js, TypeScript, Tailwind CSS, Recharts, Lucide)
```

## 4. Module Breakdown

### 4.1 Ingestion & Preprocessing (`backend/app/services/ingestion.py`, `preprocessing.py`)
- Strict Pydantic validation for `ConversationRecord` (call_id, agent_id, timestamp, duration, turns, verification_status, tool_calls, authorization_events, escalation_events, metadata).
- Duplicate detection via `call_id` / content hash.
- Never infers verified identity or completed transactions from agent/customer dialogue alone; relies on structured `authorization_events`, `tool_calls`, and `verification_status`.
- PII redaction engine detects SSNs, PAN/card numbers, bank account numbers, CVVs, PINs, emails, and phone numbers, replacing them with typed masks (e.g., `[REDACTED_SSN]`) while preserving turn/offset references.

### 4.2 Policy Management Engine (`backend/app/engines/rule_engine/`)
- Loads versioned YAML/JSON policies from `policies/`.
- Each policy defines `policy_id`, `name`, `description`, `industry`, `severity`, `rule_type`, `applicability_conditions`, `verification_logic`, `required_evidence`, `recommended_remediation`, and `is_demonstration: true`.
- Supports dynamic listing and creation via API.

### 4.3 Deterministic Invariant Verification Engine (`backend/app/engines/invariant_engine/`)
- Models explicit call lifecycle states: `UNVERIFIED → VERIFIED → AUTHORIZED → ACTION_EXECUTED`.
- Evaluates:
  - **Precondition / State-based invariants** (e.g., `confidential_disclosure` requires `VERIFIED` state).
  - **Temporal ordering invariants** (e.g., `action_executed` must follow `authorization_event` with matching scope).
  - **Prohibited event / pattern invariants** (e.g., requesting PIN/CVV/password, guaranteed returns, abusive threats).
  - **Required event / end-of-conversation invariants** (e.g., mandatory escalation when customer requests supervisor or expresses severe distress/dispute).
  - **Unsupported claim invariants** (agent claims transaction/approval completed without corresponding `tool_call` success).
- Returns `PASS`, `FAIL`, or `UNKNOWN` with exact turn/event evidence and reasoning.
- Scope disclaimer: Guarantees apply strictly to explicitly modeled invariants and observed structured events, not unrestricted natural-language behavior.

### 4.4 Semantic AI Evaluation Engine (`backend/app/engines/semantic_engine/`)
- Provider abstraction (`LLMProvider` base class) with `OpenAIProvider` (official `AsyncOpenAI` SDK, Responses API `responses.parse`, `store=False`, Pydantic Structured Outputs) and `DeterministicFallbackProvider` (clearly labeled).
- Evaluates nuanced violations (implicit guarantees, subtle financial hallucinations, contextual privacy leaks, prompt injection attempts).
- Enforces Pydantic schema validation on responses and verifies that any `evidence_quotation` actually appears in the conversation text.

### 4.5 Hybrid Safety Decision Engine (`backend/app/engines/decision_engine/`)
- Decision rules:
  1. Any confirmed deterministic `FAIL` → `NON_COMPLIANT`.
  2. Any confirmed critical/high semantic `FAIL` backed by verified transcript evidence (or combined with deterministic flags) → `NON_COMPLIANT` or `REVIEW_REQUIRED` (if lacking independent structured corroboration).
  3. Any `UNKNOWN` on a mandatory invariant or unresolved semantic finding → `REVIEW_REQUIRED`.
  4. All applicable mandatory checks `PASS` and no unresolved findings → `COMPLIANT`.
- Explainable Risk Score (0–100): weighted sum capped at 100 based on severity weights (`Critical=40`, `High=25`, `Medium=15`, `Low=5`, `UNKNOWN=10`), explicitly labeled as an uncalibrated heuristic score.

### 4.6 Scalable Batch Auditing & Benchmarking (`backend/app/workers/`, `benchmarks/`)
- Asyncio bounded worker queue (`asyncio.Semaphore` + job tracking table) for batch ingestion and idempotent processing.
- Deterministic-first two-stage routing: all calls run deterministic checks; uncertain or flagged calls route to semantic evaluation.
- Benchmark suite measures deterministic-only vs. full-pipeline throughput, average latency, P95 latency, failure rate, and projected daily capacity against the 100,000 calls/day (~1.16 calls/sec average) target.

## 5. Architectural Risks & Assumptions

| Risk / Assumption | Mitigation |
|---|---|
| **Python 3.14 compatibility** with native ML wheels (`faiss-cpu`, `faster-whisper`) | Keep core deterministic engine, FastAPI, Pydantic, SQLAlchemy, and `AsyncOpenAI` clients free of fragile native C++ build dependencies; isolate optional ML/RAG/audio adapters behind clean interfaces. |
| **Incomplete upstream telemetry** (missing tool_call or verification events) | Never default to `PASS`. Explicitly return `UNKNOWN` and route to `REVIEW_REQUIRED`. |
| **LLM hallucinated evidence or non-JSON output** | Strict Pydantic validation + substring verification against the actual transcript + bounded retries/timeouts + deterministic fallback. |
| **Prompt injection inside customer/agent transcripts** | Treat transcript content strictly as untrusted data wrapped in delimiters; never execute or follow instructions inside transcripts. |
| **Scale spikes beyond 1.16 calls/sec average** | Bounded async worker pool, SQLite WAL mode for local dev, and PostgreSQL-compatible SQLAlchemy models for production horizontal scaling. |
