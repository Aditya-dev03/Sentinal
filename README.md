# Sentinel AI — Autonomous Voice Agent Safety & Compliance Engine

Sentinel AI is an independent safety, deterministic invariant verification, and compliance auditing platform for autonomous voice agents in financial services (banking, insurance, investment assistance, loan assistance, and customer support).

> **Disclaimer**: The 12 included YAML policies are **demonstration policies** for safety and invariant verification. They do not constitute complete legal or regulatory compliance. Deterministic guarantees apply strictly to explicitly modeled invariants and observed structured events.

## Repository Structure

```
.
├── backend/
│   ├── app/
│   │   ├── api/            # FastAPI REST endpoints
│   │   ├── core/           # Configuration & settings
│   │   ├── database/       # Async SQLAlchemy engine & session
│   │   ├── engines/
│   │   │   ├── rule_engine/       # YAML policy loader & validator
│   │   │   ├── invariant_engine/  # Deterministic state-machine verifier
│   │   │   ├── semantic_engine/   # OpenAI Responses API + deterministic fallback evaluator
│   │   │   └── decision_engine/   # Hybrid verdict & heuristic risk aggregator
│   │   ├── models/         # SQLAlchemy ORM models (SQLite / PostgreSQL)
│   │   ├── rag/            # Lightweight TF-IDF policy retriever
│   │   ├── schemas/        # Pydantic v2 schemas
│   │   ├── services/       # Ingestion, PII redaction, audit orchestrator, synthetic gen
│   │   └── workers/        # Bounded async batch worker
│   ├── tests/              # Pytest unit & integration suite
│   └── requirements.txt
├── frontend/               # Next.js + TypeScript + Tailwind + Recharts + Lucide
├── policies/               # 12 demonstration financial services YAML policies
├── scripts/                # Evaluation metrics script (precision/recall/F1/confusion matrix)
├── benchmarks/             # Throughput & latency benchmark runner
├── ARCHITECTURE.md
├── IMPLEMENTATION_PLAN.md
├── TASKS.md
├── docker-compose.yml
└── .env.example
```

## Quick Start (Local Development)

### 1. Backend Setup

```bash
python3 -m venv backend/.venv
source backend/.venv/bin/activate
pip install -r backend/requirements.txt
```

Start the FastAPI backend:

```bash
cd backend
uvicorn app.main:app --reload --port 8000
```

Swagger API documentation is available at `http://localhost:8000/docs`.

### 2. Run Automated Tests, Evaluation & Benchmarks

```bash
# Run Pytest unit & integration tests (17 tests)
backend/.venv/bin/pytest backend/tests/test_sentinel.py -v

# Run Playwright End-to-End Browser Suite (9 tests, requires backend :8000 & frontend :3000)
cd frontend && npx playwright test

# Run example external voice agent integration script (requires backend :8000)
backend/.venv/bin/python scripts/external_voice_agent_demo.py

# Optional: Run live OpenAI Responses API smoke test (after configuring OPENAI_API_KEY in .env)
backend/.venv/bin/python scripts/openai_smoke_test.py

# Run 4-mode comparative evaluation (Development 120 + Frozen Holdout 60)
backend/.venv/bin/python scripts/run_evaluation.py

# Run measured throughput benchmarks (100, 1,000, 10,000, 100,000 full E2E offline DB)
backend/.venv/bin/python benchmarks/run_benchmarks.py --run-100k
```

### 3. Frontend Dashboard Setup

```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:3000` in your browser. Use the **Seed Synthetic Data** button on the Overview page (or `POST /api/v1/simulation/run` with `{"seed_count": 24}`) to populate the database with realistic compliant, violation, and review-required calls.

## Key API Endpoints

- `GET /health` — Service health & loaded policy count
- `POST /api/v1/audits` — Audit a single structured conversation
- `POST /api/v1/audits/batch` — Queue an async batch audit job
- `POST /api/v1/audits/upload` — Upload `.csv` or `.txt` transcripts
- `GET /api/v1/audits` & `GET /api/v1/audits/{id}` — List and inspect audits
- `GET /api/v1/jobs/{id}` — Check batch job progress
- `GET /api/v1/dashboard/metrics` — Aggregated compliance KPIs & distributions
- `GET /api/v1/policies` & `POST /api/v1/policies` — Manage compliance policies
- `GET /api/v1/violations` — Query detected policy violations
- `POST /api/v1/simulation/run` — Run adversarial/synthetic simulations or seed DB
- `GET /api/v1/benchmarks` & `POST /api/v1/benchmarks/run` — View & execute measured benchmarks
