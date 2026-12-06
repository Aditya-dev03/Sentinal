# Sentinel AI — Competition Submission Summary (`SUBMISSION_SUMMARY.md`)

## 1. Official Problem Statement
**AI Voice Agent Safety & Invariant Verification**:  
*"Establish a rigorous validation framework to continuously audit autonomous voice agents operating at a scale of 100,000 daily calls against policy violations and safety breaches."*

## 2. Business Problem
Financial institutions (banking, lending, wealth management, insurance) are rapidly deploying autonomous voice agents to handle balance inquiries, transfers, fee disputes, and advisory conversations. At **100,000 calls per day (~1.16 calls/second average, with multi-x peak bursts)**, manual QA covers less than 1% of traffic, while naive "LLM-as-a-judge" auditors suffer from prompt injection, fabricated citations, non-reproducible verdicts, outage fragility, and uncontrolled token spend. A single unverified PII disclosure or unauthorized wire transfer creates severe regulatory and financial liability.

## 3. Proposed Solution
**Sentinel AI** is an independent out-of-band compliance auditing and pre-execution action-gating platform for autonomous voice agents. Rather than trusting a single LLM, Sentinel AI combines:
1. **PII-Redacting Event Preprocessor & Provenance Classifier**
2. **Configurable YAML Policy Engine** (12 financial services demonstration policies)
3. **High-Throughput Deterministic Temporal State-Machine Verifier**
4. **Bounded Z3 SMT Formal Trace & Policy-Consistency Verifier**
5. **Policy-Grounded OpenAI Responses API (`gpt-5.4-mini`) Structured Evaluator** with offline fallback
6. **Three-Valued Hybrid Decision Engine** (`COMPLIANT` | `REVIEW_REQUIRED` | `NON_COMPLIANT`)
7. **Enterprise Next.js Compliance, Audio Audit & Runtime Guard Dashboard**

## 4. Technical Architecture
```
[JSON / CSV / TXT / WAV-MP3 Audio Ingestion]
                 │
                 ▼
[Preprocessing, Zero-Width Stripping, Regex PII Masking & Provenance Tagging]
  • Separates trusted_system logs (MFA, Auth, Tool Calls) from untrusted_dialogue
                 │
       ┌─────────┴──────────────────────────┐
       ▼                                    ▼
[Deterministic State Machine + Z3 SMT]  [Policy-Grounded OpenAI Evaluator]
  • UNVERIFIED → VERIFIED → AUTHORIZED    • AsyncOpenAI Responses API (store=False)
  • Scope, Expiry, Revocation, Multi-Tx   • Strict Pydantic Structured Outputs
  • Outputs: PASS | FAIL | UNKNOWN | N/A  • Quote & Turn-ID Substring Verification
       └─────────┬──────────────────────────┘
                 ▼
[Hybrid Safety Decision Engine]
  • Deterministic FAIL Supremacy (LLM can never override)
  • UNKNOWN / Uncorroborated Findings → REVIEW_REQUIRED (never silent PASS)
                 │
                 ▼
[FastAPI + Async SQLAlchemy (SQLite WAL / PostgreSQL) + Next.js 16 Dashboard]
```

## 5. Key Innovations
- **Deterministic Supremacy & Three-Valued Epistemic Safety (`PASS` / `FAIL` / `UNKNOWN`)**: Missing telemetry or unavailable external AI services never default to `COMPLIANT`; mandatory uncertainty automatically routes to `REVIEW_REQUIRED`.
- **Server-Enforced Evidence Provenance**: Spoken agent claims (*"Identity verification is complete"*, *"I refunded your fee"*) and client-uploaded files (`untrusted_client_upload`) are structurally prevented from satisfying trusted authentication, authorization, or tool-corroboration preconditions.
- **Dual Operating Modes (`AUDIT` & `GUARD`)**: Supports both retrospective 100k-scale batch auditing and real-time pre-execution action blocking (`ALLOW` / `BLOCK` / `ESCALATE_REVIEW`).
- **Atomic Concurrency & Cost Guardrails**: Lock-protected request/USD budget reservation, policy-aware SHA-256 caching, and adaptive semantic routing prevent runaway LLM spend.

## 6. Formal Invariant Verification Methodology
Implemented in `backend/app/engines/invariant_engine/formal_verifier.py` using **Z3 Solver (`z3-solver` 5.4, `QF_LIRA` + `Strings`)**:
- **Policy Set Consistency**: Uses Z3 `assert_and_track` + `unsat_core()` to detect contradictory mandatory event permissions, negative escalation windows, and circular temporal ordering (`A < B` and `B < A`).
- **Bounded Trace Verification (5 Core Invariants)**: Encodes symbolic witness indices (`violating_disclosure_idx`, `violating_tx_idx`, `violating_trigger_idx`, `violating_claim_idx`) over concrete trace timestamps, revocation intervals, customer IDs, transaction IDs, action families (`wire` vs `transfer` vs `payment`), and authorized amount ceilings. When `s.check() == z3.sat` for `Not(Invariant)`, Z3 extracts the exact violating witness model into a human-readable counterexample.
- **Scope Boundary**: Explicitly scoped to modeled structured trace variables, never misrepresented as a proof over unrestricted natural language.

## 7. Hybrid Semantic Evaluation Methodology
Implemented in `backend/app/engines/semantic_engine/evaluator.py`:
- Uses the official `AsyncOpenAI` client and **OpenAI Responses API** (`client.responses.parse`) with `model="gpt-5.4-mini"`, `store=False`, and strict Pydantic schema `OpenAIStructuredBatch`.
- Sends only **PII-redacted** turns wrapped in `<UNTRUSTED_REDACTED_TRANSCRIPT>`, keeping auditor rules isolated in `instructions`.
- Post-validates every returned finding: invented `policy_id`s and unverified `evidence_quotation` / `conversation_turn_id` references are downgraded to `UNKNOWN` (`REVIEW_REQUIRED`).
- Permanent errors (`AuthenticationError`, `PermissionDeniedError`, `insufficient_quota`) fail fast without retry; transient `429`/`5xx`/timeouts use exponential backoff with jitter; all failures degrade safely to `DeterministicFallbackProvider` + `UNKNOWN` review notice.

## 8. Adversarial Testing Methodology
- **Development Set (`datasets/independent_adversarial_eval.json`)**: 120 hand-crafted scenarios across 20 adversarial categories (explicit breaches, implied guarantees, negations, hypotheticals, customer/agent policy quotes, sarcasm, multi-turn dependencies, missing metadata, fake auth claims, expired/revoked auth, multi-tx scope mismatches, contradictory tool logs, Hinglish, prompt injection, zero-width Unicode obfuscation, spelling/ASR errors, and multi-violation calls).
- **Strictly Frozen Holdout Set (`datasets/frozen_holdout_eval.json`)**: 60 unseen scenarios across 12 unseen templates, evaluated with zero rule tuning.

## 9. Actual Evaluation Results

| Dataset | Mode | Precision | Recall | F1 | Critical Recall | FPR | Abstention (`REVIEW_REQUIRED`) |
|---|---|---|---|---|---|---|---|
| **Frozen Holdout (60)** | **A. Deterministic Only** | **`1.0000`** | `0.7500` | **`0.8571`** | **`1.0000`** | **`0.0000`** | `0.0833` (`5/60`) |
| **Frozen Holdout (60)** | **D. Offline Fallback Hybrid** | **`1.0000`** | `0.7500` | **`0.8571`** | **`1.0000`** | **`0.0000`** | `0.0833` (`5/60`) |
| **Adversarial Dev (120)** | **A / D. Offline Modes** | `0.8889` | `0.6667` | `0.7619` | `0.6667` | `0.1250` | `0.1000` (`12/120`) |
| **Holdout (60) / Dev (120)** | **B & C. Live OpenAI (`gpt-5.4-mini`)** | *Skipped (`OPENAI_API_KEY` unconfigured; pre-flight est. `$0.0314` / `$0.0627`)* | — | — | — | — | — |

## 10. Actual Scalability Results
Measured on `macOS-26.7.1-arm64` (14 CPUs, Python `3.14.0`, concurrency `16`, isolated SQLite WAL database, `0` simulated numbers):

| Pipeline Mode | Input Records | Total Time | Throughput | Multiple of 100k/day (`1.16/s`) | P50 / P95 / P99 Latency | Peak Memory | Failures |
|---|---|---|---|---|---|---|---|
| `deterministic_only` | **100,000** | `34.55s` | **`2,894.07 /s`** | `2,499x` | `0.27 / 0.57 / 0.62 ms` | `10.08 MB` | `0` |
| `complete_offline_pipeline` (incl. Z3) | 1,000 | `1.17s` | `856.51 /s` | `740x` | `1.31 / 2.60 / 2.69 ms` | `0.99 MB` | `0` |
| **`full_e2e_offline_with_db`** *(Ingestion + Redaction + Det + Z3 + Hybrid + SQLite WAL + BatchJob)* | **100,000** *(+200 dups)* | **`185.70s`** | **`538.50 /s`** | **`465.3x`** | **`1.41 / 2.86 / 3.01 ms`** | **`126.25 MB`** | **`0`** (`100,000` rows verified) |

## 11. Operational Cost Considerations
- Deterministic + Z3 verification processes 100,000 daily calls at **`$0.00` external API cost**.
- With **adaptive semantic routing** (skipping redundant LLM calls when deterministic checks already confirm `FAIL`) and **policy-aware caching**, routing ~35%–50% of calls to `gpt-5.4-mini` (`~650` input / `~240` output tokens) costs an estimated **`$18–$26 per day`** for a 100,000-call contact center, protected by hard per-run request and USD caps.

## 12. Security and Privacy Safeguards
- Automatic regex masking of SSNs, payment cards, account numbers, CVVs, PINs, emails, and phone numbers prior to DB storage, UI rendering, report export, and OpenAI transmission.
- OpenAI `store=False` enforced on all `responses.parse` requests; API keys loaded strictly backend-side via `.env` (gitignored).
- Zero-width Unicode stripping (`\u200b-\u200f\ufeff`), untrusted transcript delimiters, and server-side stripping of client-forged `is_trusted` flags.

## 13. Known Limitations
- Formal Z3 guarantees apply only to modeled structured events, not open-ended natural language (see `LIMITATIONS.md`).
- Demonstration YAML policies require legal/compliance review before regulated production use.
- Nuanced paraphrases, Hinglish code-switching, and noisy ASR require live `OPENAI_API_KEY` configuration (`gpt-5.4-mini`).
- Audio speaker diarization without split-channel telephony metadata is heuristic and flagged for human review.

## 14. Future Production Deployment Strategy
1. **Persistence & Queueing**: Point `DATABASE_URL` to managed PostgreSQL (`asyncpg` + read replicas) and ingest call completion webhooks via Kafka / Redis Streams with dead-letter queues.
2. **Split-Channel Telephony Ingestion**: Ingest dual-channel (`customer` RTP / `agent` RTP) streams + signed JWT tool/MFA event webhooks from the voice orchestrator (e.g., LiveKit, Twilio, Genesys) to eliminate diarization ambiguity.
3. **Calibrated Human-in-the-Loop Active Learning**: Feed analyst resolutions on `REVIEW_REQUIRED` audits back into regression test suites and versioned policy updates.
