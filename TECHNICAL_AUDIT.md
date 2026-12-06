# Sentinel AI — Technical Audit Report (`TECHNICAL_AUDIT.md`)

**Audit Date**: 2026-12-04  
**Scope**: All core backend modules (`verifier.py`, `evaluator.py`, `aggregator.py`, `preprocessing.py`, `retriever.py`, `batch_worker.py`, `synthetic_generator.py`, `run_evaluation.py`, `routes.py`) and frontend dashboard.

## Summary of Findings

| ID | Severity | Component | Finding | Status |
|---|---|---|---|---|
| **AUD-001** | **Critical** | `verifier.py` | `_check_temporal_ordering` ignores authorization `scope`, `amount`, `expired`, and `revoked` states, and fails to handle **multiple transactions** in a single call (only checks `earliest_precursor`). | **To Fix (Task 2)** |
| **AUD-002** | **Critical** | `verifier.py` | `_check_claim_corroboration` (`FIN-POL-010`) passes if *any* unrelated tool call succeeded (e.g., `check_balance` succeeded while `issue_fee_refund` failed). | **To Fix (Task 2)** |
| **AUD-003** | **Critical** | `preprocessing.py` | Lacks explicit **Evidence Provenance** classification (`trusted_tool_log`, `trusted_auth_record`, `agent_statement`, `customer_statement`, `inferred_event`, `llm_interpretation`). Revoked/denied auths and failed tools are dropped instead of tracked. | **To Fix (Task 3)** |
| **AUD-004** | **High** | `preprocessing.py` | Negated or hypothetical statements (e.g. *"I do not consent"*, *"What if my balance is..."*) can trigger false positive `customer_consent_recorded` or `confidential_disclosure` events. | **To Fix (Task 2/3)** |
| **AUD-005** | **High** | `scripts/run_evaluation.py` & `synthetic_generator.py` | Initial 100% P/R/F1 score resulted from **evaluation leakage**: `run_evaluation.py` evaluated on `synthetic_generator.py` templates that mirror the engine's exact regexes. | **To Fix (Task 4)** |
| **AUD-006** | **High** | `evaluator.py` | External semantic provider needed full-registry policy validation, strict quote/turn verification (downgrading fabricated quotes to `UNKNOWN`), and explicit `UNKNOWN` routing on API unavailability/refusal. | **Fixed (OpenAIProvider)** |
| **AUD-007** | **Medium** | `database/session.py` & `batch_worker.py` | SQLite lacks `PRAGMA journal_mode=WAL` and `busy_timeout` for concurrent 16–32 worker bursts; `BatchJobDB` lacks `retry_count` and `queue_wait_ms` telemetry. | **To Fix (Task 5)** |
| **AUD-008** | **Medium** | `verifier.py` | `FIN-POL-008` (Mandatory Escalation) does not enforce a configurable allowed event/time window, and `NOT_APPLICABLE` is not distinguished from `PASS` when an invariant's preconditions never occurred. | **To Fix (Task 2)** |
| **AUD-009** | **Low** | `frontend/` | Investigation page lacks formal invariant trace, counterexample viewer, and trusted-vs-inferred provenance badges; Benchmarks page lacks P50/P95/P99 and memory/concurrency comparisons. | **To Fix (Task 8)** |

## Detailed Technical Analysis

1. **Authorization Scope, Amount, Expiry, and Multi-Transaction Correctness (`AUD-001`)**:
   - In `backend/app/engines/invariant_engine/verifier.py`, `_check_temporal_ordering` only checks `earliest_precursor = min(p.timestamp for p in precursors)`. If Call X has `auth_1` ($100) at `t=10s`, `tx_1` ($100) at `t=15s`, `auth_1` is revoked at `t=20s`, and `tx_2` ($5,000) executes at `t=25s`, the old code returned `PASS`.
   - **Fix**: Bind each transaction/action to its matching authorization by `transaction_id`/`scope`, verify `amount` matches authorized limit, verify authorization is not `revoked`/`denied` or `expired` at execution time, and check every transaction individually.

2. **Unsupported Action Claim Corroboration (`AUD-002`)**:
   - In `verifier.py`, `_check_claim_corroboration` checked `if not successful_tools:`. A call with a failed `refund` tool and a succeeded `get_balance` tool would falsely `PASS`.
   - **Fix**: Match action claims against action-mutating tool calls (`transfer`, `wire`, `payment`, `refund`, `approve_loan`, `cancel`, `update`) and fail if any relevant action tool `failed`/`denied` or if zero action-mutating tools succeeded.

3. **Evidence Provenance & Untrusted Statement Isolation (`AUD-003`, `AUD-004`)**:
   - In `preprocessing.py`, agent claims and customer utterances must be tagged with `agent_statement` / `customer_statement` / `inferred_event` provenance and `low`/`medium` reliability, whereas structured `tool_calls` and `authorization_events` are tagged `trusted_tool_log` / `trusted_auth_record` with `high` reliability. Inferred or conversational statements must **never** satisfy mandatory trusted authorization or verification preconditions.

4. **Evaluation Leakage (`AUD-005`)**:
   - `scripts/run_evaluation.py` must evaluate against an **independent adversarial dataset** (`datasets/independent_adversarial_eval.json`, 100+ scenarios) authored independently of the rule engine's regexes, including negations, hypotheticals, Hinglish/multilingual, Unicode obfuscation, transcription errors, sarcasm, expired/revoked auth, and prompt injections.
