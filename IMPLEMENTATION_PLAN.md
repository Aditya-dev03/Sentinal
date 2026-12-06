# Sentinel AI — Implementation Plan

## Prioritized Delivery Roadmap (48-Hour Hackathon Scope)

### Phase 1: P0 Foundation & Core Verification MVP (Immediate Priority)
- **Task 1.1: Repository Scaffolding & Environment**
  - Create monorepo directory structure (`backend/`, `frontend/`, `policies/`, `datasets/`, `scripts/`, `benchmarks/`, `docs/`).
  - Configure `.env.example`, `backend/requirements.txt`, and `docker-compose.yml`.
  - *Acceptance Criteria*: Virtual environment created, dependencies installed, directories in place.
- **Task 1.2: Database & Schemas**
  - Implement SQLAlchemy models (`AuditRecord`, `PolicyViolationRecord`, `InvariantResultRecord`, `BatchJob`, `PolicyRecord`, `BenchmarkRun`) compatible with SQLite and PostgreSQL.
  - Implement Pydantic schemas for conversation ingestion, events, policies, invariant results, semantic findings, and API responses.
  - *Acceptance Criteria*: DB initializes cleanly; schemas validate sample records and reject malformed inputs.
- **Task 1.3: Policy Management Engine & 12 Demonstration Policies**
  - Author 12 structured YAML demonstration policies covering all 12 required financial services scenarios.
  - Implement policy loader, validator, and applicability matcher.
  - *Acceptance Criteria*: All 12 policies load cleanly and are queryable via API.
- **Task 1.4: Preprocessing & PII Redaction**
  - Implement text normalization, timestamp sorting, structured event extraction, and PII redaction (SSN, card, account, PIN/CVV, email, phone).
  - *Acceptance Criteria*: Sensitive fields masked in redacted transcript while preserving turn IDs and offsets.
- **Task 1.5: Deterministic Invariant Verification Engine**
  - Implement state machine (`UNVERIFIED → VERIFIED → AUTHORIZED → ACTION_EXECUTED`), temporal ordering checks, precondition checks, prohibited/required event checks, and unsupported claim detection.
  - Ensure `PASS` / `FAIL` / `UNKNOWN` outputs with evidence references.
  - *Acceptance Criteria*: Unit tests verify compliant, violation, and insufficient-evidence scenarios.
- **Task 1.6: Hybrid Decision Engine & Semantic Fallback**
  - Implement semantic evaluator interface with deterministic fallback provider + optional OpenAI Responses API provider (`gpt-5.4-mini`).
  - Implement hybrid verdict aggregator (`COMPLIANT`, `REVIEW_REQUIRED`, `NON_COMPLIANT`) and explainable risk score (0–100).
  - *Acceptance Criteria*: Deterministic `FAIL` always yields `NON_COMPLIANT`; `UNKNOWN` yields `REVIEW_REQUIRED`.
- **Task 1.7: Synthetic Dataset Generator & Automated Tests**
  - Build seeded synthetic generator producing compliant, explicit violation, subtle violation, multi-violation, prompt-injection, and insufficient-evidence calls with ground truth.
  - Write Pytest unit and integration tests.
  - *Acceptance Criteria*: `pytest` passes 100%; 3+ end-to-end scenarios demonstrated via API.
- **Task 1.8: FastAPI REST API & Batch Worker**
  - Implement all required `/api/v1/*` and `/health` endpoints with Swagger docs, pagination, and async batch job queue.
  - *Acceptance Criteria*: API serves real audit data, batch jobs complete idempotently.

### Phase 2: P0/P1 Dashboard & Operational Visibility
- **Task 2.1: Next.js Enterprise Dashboard**
  - Build dark-themed fintech UI with Overview, Conversation Audits, Call Investigation, Policy Management, Adversarial Testing Lab, Performance Benchmarks, and Reports pages.
  - Connect all metrics and views to live FastAPI endpoints.
  - *Acceptance Criteria*: `npm run build` succeeds; all pages render live backend data.
- **Task 2.2: Evaluation & Benchmarking**
  - Run evaluation script (precision, recall, F1, confusion matrix, critical recall, unknown rate) and batch throughput benchmarks (100, 1,000, 10,000+ records) recording actual measured timings.
  - *Acceptance Criteria*: Measured benchmark results stored and displayed in UI.

### Phase 3: P1/P2 Enhancements (After P0/P1 Verified)
- **Task 3.1: Policy-Grounded RAG & OpenAI Semantic Integration**
  - Implement TF-IDF / optional OpenAI embedding policy retriever + `AsyncOpenAI` Responses API Structured Outputs evaluator when `OPENAI_API_KEY` is configured.
- **Task 3.2: Optional Audio Transcription Adapter**
  - Stub/implement Faster-Whisper adapter interface without making GPU/audio mandatory.
