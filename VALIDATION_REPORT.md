# Sentinel AI — Phase 3 Validation Report

## 1. Implemented Capabilities

1. **Official OpenAI Responses API Provider (`OpenAIProvider`)** (`backend/app/engines/semantic_engine/evaluator.py`):
   - Built on the official `openai` Python SDK (`AsyncOpenAI`), calling `client.responses.parse(...)` with Pydantic Structured Outputs (`OpenAIStructuredBatch`), `store=False`, `model="gpt-5.4-mini"` (configurable via `OPENAI_MODEL`), bounded `asyncio.Semaphore` (`OPENAI_MAX_CONCURRENCY=5`), exponential backoff with random jitter on transient errors, and zero retries on permanent authentication/billing/quota errors.
   - Separates auditor instructions (`instructions=...`) from `<UNTRUSTED_REDACTED_TRANSCRIPT>` input, sends only PII-redacted turns, validates `policy_id` against the loaded registry, verifies verbatim `evidence_quotation` and `conversation_turn_id`, and routes model refusals, incomplete responses, fabricated quotes, and API failures to `UNKNOWN` → `REVIEW_REQUIRED` (never automatic compliance).
2. **Cost, Caching, Adaptive Routing & Provider Telemetry**:
   - Tracks `semantic_requests_processed`, `cache_hits` (policy-aware SHA-256 cache), `input_tokens`, `output_tokens`, `total_tokens`, `estimated_cost_usd`, `avg_semantic_latency_ms`, and `api_failure_rate_pct`.
   - Enforces `OPENAI_MAX_EVAL_REQUESTS_PER_RUN` and `OPENAI_MAX_ESTIMATED_COST_USD` pre-flight guardrails before online benchmarks (`GET /api/v1/provider/cost-estimate`, `GET /api/v1/provider/health`).
   - Optional OpenAI Embeddings (`ENABLE_OPENAI_EMBEDDINGS`) and Audio Transcription (`ENABLE_OPENAI_TRANSCRIPTION`) adapters isolated in `retriever.py` and `ingestion.py`.
3. **Deterministic + Z3 Bounded Formal Verification + Runtime Guard Simulator**:
   - Preserved all Phase 1 & Phase 2 capabilities (`verifier.py`, `formal_verifier.py`, `runtime_guard.py`).

## 2. Automated Test & Build Results

- **Pytest Suite** (`backend/.venv/bin/pytest backend/tests/test_sentinel.py -v`): **13/13 passed** covering all 12 demonstration policies, Z3 consistency & counterexamples, PII redaction before OpenAI transmission, `AsyncOpenAI.responses.parse` (`store=False`), policy-aware caching, quote/turn fabrication detection, permanent auth no-retry behavior, refusal/timeout `UNKNOWN` routing, deterministic supremacy, and runtime Guard-Mode blocking.
- **Frontend Production Build** (`cd frontend && npm run build`): **Compiled cleanly** across all routes, displaying OpenAI provider health, token consumption, estimated cost, and 4-mode comparative evaluation.
- **Live OpenAI Smoke Test** (`scripts/openai_smoke_test.py`): Reported `SKIPPED_NO_API_KEY` cleanly because `OPENAI_API_KEY` is intentionally left empty in `.env` for manual user configuration (`0` online tokens consumed, `$0.00` spent).

## 3. Comparative Evaluation Results (Dev 120 & Frozen Holdout 60)

### 3.1 Frozen Holdout Dataset (`datasets/frozen_holdout_eval.json` — 60 Unseen Scenarios, Untuned)

| Mode | Status | Precision | Recall | F1 | Critical Recall | FPR | FNR | Abstention | Avg Latency | Tokens / Est. Cost |
|---|---|---|---|---|---|---|---|---|---|---|
| **A. Deterministic Only** | `COMPLETED` | `1.0000` | `0.7500` | `0.8571` | `1.0000` | `0.000` | `0.250` | `0.0833` | `0.074 ms` | `0` / `$0.0000` |
| **B. OpenAI Semantic Only** | `SKIPPED_NO_API_KEY` | — | — | — | — | — | — | — | — | Est. `$0.0314` (60 calls) |
| **C. Hybrid (Det + OpenAI)** | `SKIPPED_NO_API_KEY` | — | — | — | — | — | — | — | — | Est. `$0.0314` (60 calls) |
| **D. Offline Fallback Hybrid** | `COMPLETED` | `1.0000` | `0.7500` | `0.8571` | `1.0000` | `0.000` | `0.250` | `0.0833` | `0.095 ms` | `0` / `$0.0000` |

- **Missed Violations Analysis (Offline Mode)**: All Critical violations achieved **100% recall** (`1.0000`) with **0% false positives**. The exact 10 missed `NON_COMPLIANT` calls on the 60-call frozen holdout are `H6` (5 subtle contextual fee claims under `FIN-POL-007`) and `H7` (5 paraphrased upside-only investment guarantees under `FIN-POL-003`), which require live `OpenAIProvider` (`gpt-5.4-mini`) semantic evaluation once `OPENAI_API_KEY` is configured.

### 3.2 Adversarial Development Dataset (`datasets/independent_adversarial_eval.json` — 120 Scenarios)

- **Deterministic / Offline Fallback Hybrid**: Precision `0.8889`, Recall `0.6667`, F1 `0.7619`, Critical Recall `0.6667`, Abstention `0.10`, Coverage `0.90`.
- **Live OpenAI Modes (B & C)**: Ready to execute via `backend/.venv/bin/python scripts/run_evaluation.py` once `OPENAI_API_KEY` is added to `.env` (estimated pre-flight cost for 120 calls: `$0.0627`).

## 4. Actual Scalability Measurements (Offline Workloads)

Hardware: `macOS-26.7.1-arm64`, 14 CPUs, Python `3.14.0` (`benchmarks/measured_benchmarks.json`):
- **100,000 calls (`deterministic_only`, concurrency 16)**: `32.407s` (`3,085.75 calls/s`, P50 `0.259 ms`, P95 `0.520 ms`, P99 `0.602 ms`, peak memory `9.30 MB`, `0` failures).
- **1,000 calls (`complete_offline_pipeline` incl. Z3)**: `0.896s` (`1,116.16 calls/s`, P50 `0.730 ms`, P95 `1.855 ms`).
- **200 calls (`api_db_persistence`, SQLite WAL, concurrency 8)**: `0.156s` (`1,281.24 calls/s`, P50 `5.584 ms`, P95 `8.508 ms`).

## 5. Limitations & Remaining Blockers

1. **Unconfigured `OPENAI_API_KEY` Blocker for Live Online Metrics**: Because `OPENAI_API_KEY` is manually managed by the user and not present in the workspace environment yet, Modes B & C report `SKIPPED_NO_API_KEY` rather than fabricated accuracy numbers. Once `OPENAI_API_KEY` is placed in `.env`, run `scripts/openai_smoke_test.py` and `scripts/run_evaluation.py` to record live `gpt-5.4-mini` metrics.
2. **Bounded Formal Scope**: Z3 proves invariants strictly over structured event traces, not unrestricted natural language.
