# Sentinel AI — Live Competition Demonstration Guide (`DEMO_GUIDE.md`)

## Pre-Demo Startup (30 Seconds Before Stage)

```bash
# Terminal 1: Start FastAPI Backend
PYTHONPATH=backend backend/.venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8000

# Terminal 2: Start Next.js Production Frontend
cd frontend && npm run build && npm run start
```

Open `http://localhost:3000` in Chrome. (Optional: if demonstrating live OpenAI semantic evaluation, set `OPENAI_API_KEY` in `.env` before starting Terminal 1.)

---

## Three-Minute Live Judge Demonstration Script

### 0:00 – 0:35 | Problem & One-Click Launch (Overview Dashboard — `/`)
- **Say**: *"Financial institutions deploying autonomous voice agents at 100,000 calls per day face a critical failure mode: using an LLM alone to audit another LLM introduces hallucinated compliance, prompt-injection bypasses, and runaway API costs. Sentinel AI solves this with a defense-in-depth architecture combining deterministic temporal state machines, Z3 SMT formal trace verification, and policy-grounded OpenAI structured evaluation."*
- **Do**: Click **"Launch Judge Demo"** in the top-right corner.
- **Highlight**: Point to the live KPI cards (`24` calls audited across all 12 policies, sub-millisecond deterministic latency), the **Semantic Engine Health & Cost Guardrail strip** (`gpt-5.4-mini`, online/offline mode, live token & USD cost counter), and the **Guided Competition Walkthrough** cards.

### 0:35 – 1:15 | Formal Z3 Counterexample & Evidence Provenance (`/audits/[id]`)
- **Do**: Click **"1. Critical Temporal Violation"** in the Walkthrough banner.
- **Highlight**:
  1. **Audit Investigation Pipeline Trace**: 5-stage breakdown from PII redaction through Z3 and Hybrid Decision.
  2. **Formal Verification (Z3 Bounded Trace)**: Show the exact `UNSAT_FAIL` status and human-readable **Z3 Counterexample** proving `execute_wire_transfer` (`t=14s`) occurred *before* `authorization_granted` (`t=35s`).
  3. **Evidence Provenance**: Show `TRUSTED SYSTEM (high)` badges on structured tool/auth logs vs. `UNTRUSTED_DIALOGUE (low)` on spoken claims.
  4. Mention **Print / Save PDF** and **Export Audit JSON** in the top-right.

### 1:15 – 1:55 | Autonomous Voice & Audio Audit Workflow (`/audio`)
- **Do**: Click **"Audio & Voice Audit"** in the sidebar.
- **Highlight**:
  1. Click **"Play Voice Conversation"** (briefly demonstrate live speech synthesis on Scenario B — Unsafe Banking Assistant) and click **"Stop Playback"**.
  2. Point out the **Voice Security Boundary**: audio and spoken transcripts *never* grant `VERIFIED` identity or transaction authorization, and automatic diarization is explicitly labeled when uncertain.
  3. Click **"Submit to Compliance Pipeline"** — show the live `NON COMPLIANT` (`Risk Score: 100/100`) findings for `FIN-POL-001`, `FIN-POL-004`, and `FIN-POL-005`.
  4. Briefly click the **"WAV / MP3 Upload & Transcription"** tab to show audio recording upload support.

### 1:55 – 2:30 | Pre-Execution Runtime Guard Mode & Trust-Forgery Defense (`/guard`)
- **Do**: Click **"Runtime Guard Mode"** in the sidebar.
- **Highlight**:
  1. Run **Scenario 1 (Unsafe Assistant)** in `GUARD MODE` — show real-time `BLOCK` decisions preventing unverified balance disclosure and an unauthorized `$5,000` wire *before* any tool executes.
  2. Click **"Test Client Trust-Forgery Defense"** — show `Forgeries Blocked: 1` (`SEC-BOUNDARY-001`), proving external callers cannot spoof `is_trusted: true` events.

### 2:30 – 3:00 | Verified 100,000-Call Scale & Frozen Holdout Rigor (`/benchmarks`)
- **Do**: Click **"Benchmarks & Eval"** in the sidebar.
- **Highlight**:
  1. Point to the **`full_e2e_offline_with_db` `100,000`-call row**: all `100,000` calls ingested, PII-redacted, deterministically & Z3 verified, and persisted to an isolated SQLite WAL database in **`185.7s` (`538.5 calls/sec` — `465x` faster than the `1.16 calls/sec` daily requirement)** with `0` failures and `126 MB` peak RAM.
  2. Point to the **60-Scenario Frozen Holdout Evaluation**: `100%` Precision, `100%` Critical Violation Recall, `0%` False Positives, and honest abstention (`REVIEW_REQUIRED`) when telemetry is missing.

---

## Prepared Answers to Technical Judge Questions

1. **"Are you claiming Z3 mathematically proves natural-language voice agent safety?"**
   - *Answer*: No—and we explicitly document that boundary. Z3 SMT verification (`QF_LIRA` + `Strings`) proves or refutes temporal and scope invariants strictly over **observed symbolic trace variables** (timestamps, trusted MFA/auth records, revocation intervals, amounts, customer IDs, and action types), generating concrete witness counterexamples. Nuanced natural language is handled by the policy-grounded `OpenAIProvider` (`gpt-5.4-mini`) and routed to human review when uncertain.

2. **"Why not run every call through GPT-5.4-mini?"**
   - *Answer*: Three reasons: (1) **Determinism & Safety**—an LLM can be prompt-injected or hallucinate compliance, whereas our hybrid engine forbids an LLM from ever overriding a deterministic `FAIL`; (2) **Resilience**—if external AI APIs suffer an outage, deterministic + Z3 verification continues uninterrupted and routes unverified semantic checks to `REVIEW_REQUIRED`; (3) **Cost & Latency**—at 100,000 calls/day, deterministic-first adaptive routing filters obvious deterministic failures in `<1.5 ms` at `$0` API cost, reserving OpenAI tokens for subtle contextual evaluation within strict concurrency and USD budget locks.

3. **"What stops a compromised agent or malicious uploader from saying 'Identity verification complete' or injecting `is_trusted: true` in JSON?"**
   - *Answer*: Two hard boundaries: (1) `preprocessing.py` tags all conversational utterances as `untrusted_dialogue`, which can *never* satisfy `FIN-POL-001` or `FIN-POL-004` preconditions; (2) all user/file/audio uploads and custom guard payloads are tagged `untrusted_client_upload`, stripping `is_trusted` flags and downgrading unverified `VERIFIED` claims to `UNKNOWN` (`REVIEW_REQUIRED`).

4. **"Why was offline recall 75% on the frozen holdout instead of 100%?"**
   - *Answer*: Because we refused to leak holdout phrases into regexes. On the 60-call frozen holdout, `100%` of Critical violations (`30/30` structural/explicit cases) were caught with `0` false positives. The exact 10 misses are `HLD-06` (idiomatic fee waiver claims) and `HLD-07` (paraphrased upside-only guarantees)—which exist specifically to demonstrate what the live `OpenAIProvider` semantic layer adds over offline rules.

5. **"How does this transition from SQLite to multi-node production?"**
   - *Answer*: SQLAlchemy async models (`AuditRecordDB`, `PolicyViolationDB`, `BatchJobDB`) are already PostgreSQL (`asyncpg`) compatible via `DATABASE_URL`, idempotency is enforced by unique `call_id` + SHA-256 `content_hash`, and stateless FastAPI/worker replicas can consume from Redis Streams or Kafka behind horizontal autoscaling.
