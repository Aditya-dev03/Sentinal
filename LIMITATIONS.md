# Sentinel AI — Architectural & Operational Limitations (`LIMITATIONS.md`)

1. **Bounded Formal Verification Scope (Not Unrestricted NL Proof)**  
   Z3 SMT verification (`backend/app/engines/invariant_engine/formal_verifier.py`) proves or refutes invariants strictly over **explicitly modeled symbolic trace variables** (timestamps, trusted authentication/authorization records, revocation intervals, amounts, customer/transaction IDs, and action families). It does **not** mathematically prove the safety of unrestricted natural-language dialogue.

2. **Demonstration Policies vs. Complete Regulatory Coverage**  
   The 12 YAML policies in `policies/financial_policies.yaml` (`FIN-POL-001` through `FIN-POL-012`) are demonstration rules inspired by financial compliance controls. They do **not** constitute legal advice or exhaustive compliance with FINRA, SEC, CFPB, GLBA, FDCPA, or PCI-DSS regulations.

3. **Uncalibrated Heuristic Risk & Confidence Scores**  
   - The `0–100` call Risk Score (`aggregator.py`) is an explainable severity-weighted heuristic sum, **not** an empirically calibrated probability of regulatory breach.
   - `confidence_indicator` values emitted by `OpenAIProvider` or `DeterministicFallbackProvider` are treated strictly as uncalibrated indicators.

4. **Offline Semantic Blind Spots Without `OPENAI_API_KEY`**  
   When `OPENAI_API_KEY` is not configured in `.env`, the platform degrades gracefully to `DeterministicFallbackProvider`. While all structured/temporal invariants continue at full accuracy, nuanced natural-language violations (paraphrased guarantees, subtle fee misrepresentations, Hinglish/multilingual code-switching, and ASR spelling corruptions) require live `OpenAIProvider` (`gpt-5.4-mini`) evaluation.

5. **Speaker Diarization & Audio Provenance Constraints**  
   Automatic audio transcription (`gpt-4o-mini-transcribe` / `whisper-1`) does not provide cryptographic speaker identity or guaranteed multi-speaker diarization. Sentinel AI explicitly marks heuristic speaker labels as `UNCERTAIN SPEAKER ATTRIBUTION` for human review, and **never** treats audio or transcript text as trusted authentication or transaction authorization.

6. **Upstream Telemetry Dependence**  
   Detecting unauthorized tool executions or premature disclosures requires accurate timestamps and structured `tool_calls` / `authorization_events` from the host voice platform. When mandatory telemetry is absent (`UNKNOWN`), Sentinel AI safely abstains (`REVIEW_REQUIRED`) rather than assuming compliance, increasing human review load if upstream logging is incomplete.

7. **Single-Node SQLite vs. Distributed Production Persistence**  
   SQLite in WAL mode sustained `538.50 calls/sec` end-to-end (`100,000` calls persisted in `185.7s` on a single node), well above the `1.16 calls/sec` average target. However, multi-region horizontal worker scaling and high-availability failover require switching `DATABASE_URL` to PostgreSQL (`postgresql+asyncpg`) and backing the worker queue with Redis/Kafka.
