# Sentinel AI — Development Checklist (`TASKS.md`)

## Phase 1 & Phase 2 (Completed)
- [x] Monorepo, FastAPI, SQLAlchemy (SQLite WAL / PostgreSQL), 12 demonstration YAML policies
- [x] Deterministic state-machine verifier, Z3 bounded formal verifier, Evidence Provenance
- [x] Runtime Guard-Mode & Audit-Mode simulator, 100k-call scalability benchmark suite

## Phase 3: OpenAI API Integration & Comparative Holdout Validation (Completed)
- [x] Inspect semantic provider abstraction & remove outdated Gemini references
- [x] Install official `openai` Python SDK (`AsyncOpenAI`) & configure `gpt-5.4-mini` in `.env.example` / `config.py` / `docker-compose.yml`
- [x] Implement `OpenAIProvider` using OpenAI Responses API (`client.responses.parse`, Pydantic Structured Outputs, `store=False`)
- [x] Enforce PII redaction before API calls, untrusted transcript delimiters, quote/turn/policy verification, refusal/incomplete/timeout/auth/billing error handling
- [x] Implement bounded concurrency, jittered exponential backoff, policy-aware caching, adaptive routing, token & USD cost tracking, and pre-flight cost guardrails
- [x] Add optional OpenAI Embeddings & Audio Transcription adapters (`retriever.py`, `ingestion.py`)
- [x] Create 60-scenario Frozen Holdout dataset (`datasets/frozen_holdout_eval.json`) & 4-mode comparative evaluation (`scripts/run_evaluation.py`)
- [x] Update `/health`, `/api/v1/provider/health`, `/api/v1/provider/cost-estimate`, and Next.js dashboard (Overview, Investigation, Benchmarks)
- [x] Expand Pytest suite (13/13 passing), verify Next.js production build, and update `VALIDATION_REPORT.md`

## Phase 4 & Live AI Voice Assistant Integration (Completed)
- [x] Harden security boundaries (`untrusted_client_upload`, server-side Guard trust, atomic concurrent budget lock, Z3 symbolic witness counterexamples)
- [x] Execute 100,000-call full end-to-end offline DB benchmark (`538.50 calls/sec`, `100,000` verified rows, `0` failures)
- [x] Build Audio & Voice Audit workflow (`/audio`, WAV/MP3 upload + TTS scenarios + transcript correction)
- [x] Build dedicated Runtime Guard page (`/guard`), Launch Judge Demo workflow (`/`), and JSON/CSV/Printable PDF Compliance Reports (`/reports`)
- [x] Build split-screen Live Voice Agent Monitor (`/live`), Live Assistant backend (`live_monitor.py`), authenticated External Voice Agent Integration API (`POST /api/v1/integrations/events`), and example script (`scripts/external_voice_agent_demo.py`)
- [x] Verify 17/17 backend Pytest tests, Next.js production build (12 routes, 33KB Tailwind CSS), and 9/9 live Playwright E2E browser tests with visual screenshot inspection
- [x] Finalize competition documentation (`ERROR_ANALYSIS.md`, `LIMITATIONS.md`, `DEMO_GUIDE.md`, `SUBMISSION_SUMMARY.md`)
