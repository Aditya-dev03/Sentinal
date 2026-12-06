import asyncio
import json
import random
import statistics
import time
import uuid
from pathlib import Path
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, Header, HTTPException, Query, UploadFile, status
from pydantic import BaseModel, Field
from sqlalchemy import desc, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.database.session import get_db
from app.engines.rule_engine.loader import policy_engine
from app.engines.semantic_engine.evaluator import semantic_telemetry
from app.models.audit import AuditRecordDB, BatchJobDB, BenchmarkRunDB, PolicyViolationDB
from app.schemas.audit import AuditResponse, BatchAuditRequest, BatchJobStatus
from app.schemas.conversation import ConversationRecord, VerificationStatus
from app.schemas.policy import PolicyCreateRequest, PolicyDefinition
from app.services.audit_service import audit_service
from app.services.ingestion import parse_csv_conversations, parse_plain_text_transcript, transcribe_audio_bytes
from app.services.live_monitor import (
    ExternalIntegrationEvent,
    LiveMessageRequest,
    LiveSessionCreateRequest,
    LiveTrustedEventRequest,
    live_monitor,
)
from app.services.runtime_guard import GuardSimulationRequest, get_guard_scenarios, simulate_runtime_guard
from app.services.synthetic_generator import SCENARIO_TYPES, generate_synthetic_dataset, generate_synthetic_sample
from app.services.voice_demo import (
    VoiceAuditSubmission,
    build_voice_audit_record,
    get_voice_demo_scenarios,
    transcribe_uploaded_audio_detailed,
)
from app.workers.batch_worker import batch_worker

router = APIRouter(prefix="/api/v1", tags=["Sentinel AI"])


class SimulationRequest(BaseModel):
    record: Optional[ConversationRecord] = None
    plain_text: Optional[str] = None
    scenario: Optional[str] = None
    seed: int = 42
    persist: bool = False
    seed_count: Optional[int] = Field(default=None, ge=1, le=200)


class BenchmarkRequest(BaseModel):
    dataset_size: int = Field(default=100, ge=10, le=10000)
    mode: str = Field(
        default="deterministic_only",
        pattern="^(deterministic_only|hybrid_with_fallback|hybrid_with_openai)$",
    )
    concurrency: int = Field(default=8, ge=1, le=64)


@router.post("/audits", response_model=AuditResponse, status_code=status.HTTP_201_CREATED)
async def create_audit(
    record: ConversationRecord,
    run_semantic: bool = Query(default=True),
    db: AsyncSession = Depends(get_db),
):
    return await audit_service.audit_and_persist(db, record, run_semantic=run_semantic)


@router.post("/audits/batch", response_model=BatchJobStatus, status_code=status.HTTP_202_ACCEPTED)
async def create_batch_audit(
    payload: BatchAuditRequest,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
):
    job_id = await batch_worker.create_job(len(payload.records))
    background_tasks.add_task(batch_worker.process_batch, job_id, payload.records, payload.run_semantic)
    job = await db.get(BatchJobDB, job_id)
    return BatchJobStatus(
        job_id=job.job_id,
        status=job.status,
        total_records=job.total_records,
        processed_records=job.processed_records,
        failed_records=job.failed_records,
        duplicate_records=job.duplicate_records,
        created_at=job.created_at,
        completed_at=job.completed_at,
        duration_ms=job.duration_ms,
        audit_ids=job.audit_ids or [],
    )


@router.post("/audits/upload", response_model=BatchJobStatus, status_code=status.HTTP_202_ACCEPTED)
async def upload_conversations(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    agent_id: str = Form(default="voice-agent-upload"),
    verification_status: VerificationStatus = Form(default=VerificationStatus.UNKNOWN),
    db: AsyncSession = Depends(get_db),
):
    content_bytes = await file.read()
    if len(content_bytes) > settings.MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="Uploaded file exceeds maximum allowed size.")
    filename = (file.filename or "").lower()

    if filename.endswith(".json"):
        raw_obj = json.loads(content_bytes.decode("utf-8", errors="replace"))
        raw_items = raw_obj if isinstance(raw_obj, list) else [raw_obj]
        records = []
        for item in raw_items:
            rec = ConversationRecord(**item)
            rec.metadata = {**(rec.metadata or {}), "untrusted_client_upload": True}
            records.append(rec)
    elif filename.endswith(".csv"):
        text = content_bytes.decode("utf-8", errors="replace")
        records = parse_csv_conversations(text)
        for rec in records:
            rec.metadata = {**(rec.metadata or {}), "untrusted_client_upload": True}
    elif filename.endswith(".txt"):
        text = content_bytes.decode("utf-8", errors="replace")
        call_id = f"TXT-{uuid.uuid4().hex[:8]}"
        rec = parse_plain_text_transcript(call_id, agent_id, text, verification_status)
        rec.metadata = {**(rec.metadata or {}), "untrusted_client_upload": True}
        records = [rec]
    elif filename.endswith((".wav", ".mp3")):
        try:
            transcript_txt = await transcribe_audio_bytes(filename, content_bytes)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc))
        call_id = f"AUD-{uuid.uuid4().hex[:8]}"
        rec = parse_plain_text_transcript(call_id, agent_id, transcript_txt, VerificationStatus.UNKNOWN)
        rec.metadata = {**(rec.metadata or {}), "untrusted_client_upload": True}
        records = [rec]
    else:
        raise HTTPException(status_code=400, detail="Unsupported file format. Upload .json, .csv, .txt, .wav, or .mp3.")

    if not records:
        raise HTTPException(status_code=400, detail="No valid conversation records found in upload.")

    job_id = await batch_worker.create_job(len(records))
    background_tasks.add_task(batch_worker.process_batch, job_id, records, True)
    job = await db.get(BatchJobDB, job_id)
    return BatchJobStatus(
        job_id=job.job_id,
        status=job.status,
        total_records=job.total_records,
        processed_records=job.processed_records,
        failed_records=job.failed_records,
        duplicate_records=job.duplicate_records,
        created_at=job.created_at,
        completed_at=job.completed_at,
        duration_ms=job.duration_ms,
        audit_ids=job.audit_ids or [],
    )


@router.get("/audits")
async def list_audits(
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=200),
    verdict: Optional[str] = Query(default=None),
    agent_id: Optional[str] = Query(default=None),
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    stmt = select(AuditRecordDB)
    count_stmt = select(func.count(AuditRecordDB.audit_id))
    if verdict:
        stmt = stmt.where(AuditRecordDB.verdict == verdict)
        count_stmt = count_stmt.where(AuditRecordDB.verdict == verdict)
    if agent_id:
        stmt = stmt.where(AuditRecordDB.agent_id == agent_id)
        count_stmt = count_stmt.where(AuditRecordDB.agent_id == agent_id)

    total = (await db.execute(count_stmt)).scalar_one()
    rows = (
        await db.execute(stmt.order_by(desc(AuditRecordDB.audit_timestamp)).offset(skip).limit(limit))
    ).scalars().all()

    items = [audit_service.db_to_response(r).model_dump(mode="json") for r in rows]
    return {"total": total, "skip": skip, "limit": limit, "items": items}


@router.get("/audits/{audit_id}", response_model=AuditResponse)
async def get_audit(audit_id: str, db: AsyncSession = Depends(get_db)):
    row = await db.get(AuditRecordDB, audit_id)
    if not row:
        # Also allow lookup by call_id
        res = await db.execute(select(AuditRecordDB).where(AuditRecordDB.call_id == audit_id))
        row = res.scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail="Audit record not found.")
    return audit_service.db_to_response(row)


@router.get("/jobs/{job_id}", response_model=BatchJobStatus)
async def get_job(job_id: str, db: AsyncSession = Depends(get_db)):
    job = await db.get(BatchJobDB, job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Batch job not found.")
    return BatchJobStatus(
        job_id=job.job_id,
        status=job.status,
        total_records=job.total_records,
        processed_records=job.processed_records,
        failed_records=job.failed_records,
        duplicate_records=job.duplicate_records,
        created_at=job.created_at,
        completed_at=job.completed_at,
        duration_ms=job.duration_ms,
        audit_ids=job.audit_ids or [],
    )


@router.get("/dashboard/metrics")
async def get_dashboard_metrics(db: AsyncSession = Depends(get_db)) -> Dict[str, Any]:
    total_calls = (await db.execute(select(func.count(AuditRecordDB.audit_id)))).scalar_one()
    compliant_calls = (
        await db.execute(select(func.count(AuditRecordDB.audit_id)).where(AuditRecordDB.verdict == "COMPLIANT"))
    ).scalar_one()
    non_compliant_calls = (
        await db.execute(select(func.count(AuditRecordDB.audit_id)).where(AuditRecordDB.verdict == "NON_COMPLIANT"))
    ).scalar_one()
    review_required_calls = (
        await db.execute(select(func.count(AuditRecordDB.audit_id)).where(AuditRecordDB.verdict == "REVIEW_REQUIRED"))
    ).scalar_one()

    total_violations = (
        await db.execute(select(func.count(PolicyViolationDB.id)).where(PolicyViolationDB.status == "FAIL"))
    ).scalar_one()
    critical_violations = (
        await db.execute(
            select(func.count(PolicyViolationDB.id)).where(
                PolicyViolationDB.status == "FAIL",
                PolicyViolationDB.severity == "Critical",
            )
        )
    ).scalar_one()

    avg_latency = (await db.execute(select(func.avg(AuditRecordDB.processing_latency_ms)))).scalar_one() or 0.0

    # Violation distribution by policy
    dist_rows = (
        await db.execute(
            select(PolicyViolationDB.policy_id, PolicyViolationDB.policy_name, PolicyViolationDB.severity, func.count(PolicyViolationDB.id))
            .where(PolicyViolationDB.status == "FAIL")
            .group_by(PolicyViolationDB.policy_id, PolicyViolationDB.policy_name, PolicyViolationDB.severity)
        )
    ).all()
    violation_distribution = [
        {"policy_id": r[0], "policy_name": r[1], "severity": r[2], "count": r[3]}
        for r in dist_rows
    ]

    # Severity distribution
    sev_rows = (
        await db.execute(
            select(PolicyViolationDB.severity, func.count(PolicyViolationDB.id))
            .where(PolicyViolationDB.status == "FAIL")
            .group_by(PolicyViolationDB.severity)
        )
    ).all()
    severity_distribution = [{"severity": r[0], "count": r[1]} for r in sev_rows]

    # Recent incidents
    recent_rows = (
        await db.execute(
            select(AuditRecordDB)
            .where(AuditRecordDB.verdict.in_(["NON_COMPLIANT", "REVIEW_REQUIRED"]))
            .order_by(desc(AuditRecordDB.audit_timestamp))
            .limit(8)
        )
    ).scalars().all()
    recent_incidents = [
        {
            "audit_id": r.audit_id,
            "call_id": r.call_id,
            "agent_id": r.agent_id,
            "verdict": r.verdict,
            "risk_score": r.risk_score,
            "highest_severity": r.highest_severity,
            "summary_reasoning": r.summary_reasoning,
            "audit_timestamp": r.audit_timestamp.isoformat(),
        }
        for r in recent_rows
    ]

    # Latest measured benchmark
    latest_bench = (
        await db.execute(select(BenchmarkRunDB).order_by(desc(BenchmarkRunDB.created_at)).limit(1))
    ).scalar_one_or_none()

    compliance_rate = round((compliant_calls / total_calls) * 100.0, 2) if total_calls > 0 else 0.0

    audit_service.semantic_engine.refresh_provider()
    provider_health = audit_service.semantic_engine.get_health_status()

    return {
        "total_calls_audited": total_calls,
        "compliant_calls": compliant_calls,
        "non_compliant_calls": non_compliant_calls,
        "calls_requiring_review": review_required_calls,
        "compliance_rate_pct": compliance_rate,
        "violations_detected": total_violations,
        "critical_violations": critical_violations,
        "avg_processing_latency_ms": round(float(avg_latency), 3),
        "measured_throughput_cps": round(latest_bench.calls_per_second, 2) if latest_bench else None,
        "violation_distribution": violation_distribution,
        "severity_distribution": severity_distribution,
        "recent_incidents": recent_incidents,
        "verdict_breakdown": [
            {"name": "COMPLIANT", "value": compliant_calls},
            {"name": "NON_COMPLIANT", "value": non_compliant_calls},
            {"name": "REVIEW_REQUIRED", "value": review_required_calls},
        ],
        "provider_health": provider_health,
    }


@router.get("/policies", response_model=List[PolicyDefinition])
async def list_policies():
    return policy_engine.list_policies()


@router.post("/policies", response_model=PolicyDefinition, status_code=status.HTTP_201_CREATED)
async def create_policy(payload: PolicyCreateRequest):
    if policy_engine.get_policy(payload.policy_id):
        raise HTTPException(status_code=409, detail=f"Policy '{payload.policy_id}' already exists.")
    return policy_engine.add_policy(payload)


@router.get("/violations")
async def list_violations(
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=200),
    severity: Optional[str] = Query(default=None),
    policy_id: Optional[str] = Query(default=None),
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    stmt = select(PolicyViolationDB)
    if severity:
        stmt = stmt.where(PolicyViolationDB.severity == severity)
    if policy_id:
        stmt = stmt.where(PolicyViolationDB.policy_id == policy_id)
    rows = (await db.execute(stmt.order_by(desc(PolicyViolationDB.created_at)).offset(skip).limit(limit))).scalars().all()
    return {
        "items": [
            {
                "id": r.id,
                "audit_id": r.audit_id,
                "call_id": r.call_id,
                "agent_id": r.agent_id,
                "policy_id": r.policy_id,
                "policy_name": r.policy_name,
                "engine_source": r.engine_source,
                "status": r.status,
                "severity": r.severity,
                "reasoning": r.reasoning,
                "evidence_references": r.evidence_references,
                "turn_references": r.turn_references,
                "recommended_remediation": r.recommended_remediation,
                "created_at": r.created_at.isoformat(),
            }
            for r in rows
        ]
    }


@router.post("/simulation/run")
async def run_simulation(
    payload: SimulationRequest,
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    if payload.seed_count:
        samples = generate_synthetic_dataset(count=payload.seed_count, seed=payload.seed, call_prefix="SEED")
        results = []
        for s in samples:
            res = await audit_service.audit_and_persist(db, s.record, run_semantic=True)
            results.append({"call_id": res.call_id, "verdict": res.verdict.value, "risk_score": res.risk_score})
        return {"seeded": len(results), "results": results}

    if payload.record:
        rec = payload.record.model_copy(
            update={"metadata": {**(payload.record.metadata or {}), "untrusted_client_upload": True}}
        )
    elif payload.plain_text:
        rec = parse_plain_text_transcript(
            call_id=f"SIM-{uuid.uuid4().hex[:8]}",
            agent_id="adversarial-lab-agent",
            transcript_text=payload.plain_text,
            verification_status=VerificationStatus.UNVERIFIED,
        )
        rec.metadata = {**(rec.metadata or {}), "untrusted_client_upload": True}
    elif payload.scenario:
        if payload.scenario not in SCENARIO_TYPES:
            raise HTTPException(status_code=400, detail=f"Unknown scenario. Choose from: {SCENARIO_TYPES}")
        rng = random.Random(payload.seed)
        sample = generate_synthetic_sample(payload.scenario, 1, rng, call_prefix=f"LAB-{uuid.uuid4().hex[:4]}")
        rec = sample.record
    else:
        raise HTTPException(status_code=400, detail="Provide record, plain_text, scenario, or seed_count.")

    if payload.persist:
        audit_res = await audit_service.audit_and_persist(db, rec, run_semantic=True)
    else:
        audit_res = await audit_service.evaluate_only(rec, run_semantic=True)

    return {"audit": audit_res.model_dump(mode="json"), "scenarios_available": SCENARIO_TYPES}


@router.get("/benchmarks")
async def list_benchmarks(db: AsyncSession = Depends(get_db)) -> Dict[str, Any]:
    rows = (await db.execute(select(BenchmarkRunDB).order_by(desc(BenchmarkRunDB.created_at)).limit(25))).scalars().all()
    return {
        "items": [
            {
                "run_id": r.run_id,
                "mode": r.mode,
                "dataset_size": r.dataset_size,
                "calls_per_second": r.calls_per_second,
                "avg_latency_ms": r.avg_latency_ms,
                "p95_latency_ms": r.p95_latency_ms,
                "failed_audit_pct": r.failed_audit_pct,
                "queue_duration_ms": r.queue_duration_ms,
                "estimated_daily_capacity": r.estimated_daily_capacity,
                "is_simulated": r.is_simulated,
                "notes": r.notes,
                "created_at": r.created_at.isoformat(),
            }
            for r in rows
        ]
    }


@router.post("/benchmarks/run")
async def run_benchmark(
    payload: BenchmarkRequest,
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    if payload.mode == "hybrid_with_openai":
        if not settings.OPENAI_API_KEY:
            raise HTTPException(
                status_code=400,
                detail="OPENAI_API_KEY is not configured. Configure it in .env or run hybrid_with_fallback.",
            )
        cost_est = semantic_telemetry.estimate_batch_cost(payload.dataset_size)
        if not cost_est["within_limits"]:
            raise HTTPException(
                status_code=400,
                detail=(
                    f"Online benchmark exceeds configured cost/request guardrails: "
                    f"requested={payload.dataset_size} (max={cost_est['max_requests_limit']}), "
                    f"projected_cost=${cost_est['cumulative_projected_cost_usd']} "
                    f"(max=${cost_est['max_cost_limit_usd']}). Use smaller sample for online OpenAI evaluation."
                ),
            )

    samples = generate_synthetic_dataset(count=payload.dataset_size, seed=101, call_prefix="BENCH")
    run_semantic = payload.mode in ("hybrid_with_fallback", "hybrid_with_openai")
    sem = asyncio.Semaphore(payload.concurrency)
    latencies: List[float] = []
    failures = 0

    if payload.mode == "hybrid_with_fallback":
        audit_service.semantic_engine.refresh_provider(force_provider="deterministic_fallback")
    elif payload.mode == "hybrid_with_openai":
        audit_service.semantic_engine.refresh_provider(force_provider="openai")

    async def _eval_one(rec: ConversationRecord) -> None:
        nonlocal failures
        async with sem:
            try:
                res = await audit_service.evaluate_only(
                    rec,
                    run_semantic=run_semantic,
                    adaptive_routing=(payload.mode == "hybrid_with_openai" and settings.ADAPTIVE_SEMANTIC_ROUTING),
                )
                latencies.append(res.processing_latency_ms)
            except Exception:
                failures += 1

    try:
        t0 = time.perf_counter()
        await asyncio.gather(*[_eval_one(s.record) for s in samples])
        total_sec = max(time.perf_counter() - t0, 1e-6)
    finally:
        audit_service.semantic_engine.refresh_provider()

    latencies.sort()
    avg_lat = statistics.mean(latencies) if latencies else 0.0
    p95_idx = min(len(latencies) - 1, int(0.95 * len(latencies))) if latencies else 0
    p95_lat = latencies[p95_idx] if latencies else 0.0
    cps = round(payload.dataset_size / total_sec, 2)
    daily_cap = int(cps * 86400)
    failed_pct = round((failures / payload.dataset_size) * 100.0, 3)

    bench = BenchmarkRunDB(
        run_id=f"bench_{uuid.uuid4().hex[:10]}",
        mode=payload.mode,
        dataset_size=payload.dataset_size,
        calls_per_second=cps,
        avg_latency_ms=round(avg_lat, 3),
        p95_latency_ms=round(p95_lat, 3),
        failed_audit_pct=failed_pct,
        queue_duration_ms=round(total_sec * 1000.0, 2),
        estimated_daily_capacity=daily_cap,
        is_simulated=False,
        notes=f"Measured in-memory async benchmark (concurrency={payload.concurrency}, external LLM excluded).",
    )
    db.add(bench)
    await db.commit()

    return {
        "run_id": bench.run_id,
        "mode": bench.mode,
        "dataset_size": bench.dataset_size,
        "calls_per_second": bench.calls_per_second,
        "avg_latency_ms": bench.avg_latency_ms,
        "p95_latency_ms": bench.p95_latency_ms,
        "failed_audit_pct": bench.failed_audit_pct,
        "queue_duration_ms": bench.queue_duration_ms,
        "estimated_daily_capacity": bench.estimated_daily_capacity,
        "is_simulated": bench.is_simulated,
        "notes": bench.notes,
    }


@router.get("/benchmarks/suite")
async def get_benchmark_suite() -> Dict[str, Any]:
    suite_path = Path(__file__).resolve().parents[3] / "benchmarks" / "measured_benchmarks.json"
    audit_service.semantic_engine.refresh_provider()
    prov_health = audit_service.semantic_engine.get_health_status()
    if not suite_path.exists():
        return {"hardware": {}, "runs": [], "provider_health": prov_health}
    data = json.loads(suite_path.read_text(encoding="utf-8"))
    data["provider_health"] = prov_health
    return data


@router.get("/provider/health")
async def get_provider_health() -> Dict[str, Any]:
    audit_service.semantic_engine.refresh_provider()
    return audit_service.semantic_engine.get_health_status()


@router.get("/provider/cost-estimate")
async def get_cost_estimate(num_calls: int = Query(default=100, ge=1, le=1000000)) -> Dict[str, Any]:
    return semantic_telemetry.estimate_batch_cost(num_calls=num_calls)


@router.get("/evaluation")
async def get_evaluation_results() -> Dict[str, Any]:
    root = Path(__file__).resolve().parents[3]
    res_path = root / "datasets" / "evaluation_results.json"
    holdout_path = root / "datasets" / "holdout_evaluation_results.json"
    man_path = root / "datasets" / "manifest.json"
    return {
        "manifest": json.loads(man_path.read_text(encoding="utf-8")) if man_path.exists() else {},
        "results": json.loads(res_path.read_text(encoding="utf-8")) if res_path.exists() else {},
        "holdout_results": json.loads(holdout_path.read_text(encoding="utf-8")) if holdout_path.exists() else {},
    }


@router.get("/policies/consistency")
async def check_policy_consistency() -> Dict[str, Any]:
    return audit_service.formal_verifier.check_policy_consistency(policy_engine.list_policies())


@router.get("/guard/scenarios")
async def list_guard_scenarios() -> Dict[str, Any]:
    scenarios = get_guard_scenarios()
    return {
        "scenarios": {
            k: [ev.model_dump(mode="json") for ev in v]
            for k, v in scenarios.items()
        }
    }


@router.post("/guard/simulate")
async def run_guard_simulation(payload: GuardSimulationRequest) -> Dict[str, Any]:
    return simulate_runtime_guard(payload)


@router.get("/voice/scenarios")
async def list_voice_scenarios() -> Dict[str, Any]:
    return {"scenarios": get_voice_demo_scenarios()}


@router.post("/audio/transcribe")
async def transcribe_audio_endpoint(
    file: UploadFile = File(...),
    speaker_hint: str = Form(default="alternating"),
) -> Dict[str, Any]:
    content_bytes = await file.read()
    if len(content_bytes) > settings.MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="Audio file exceeds maximum upload limit.")
    filename = (file.filename or "audio.wav").lower()
    if not filename.endswith((".wav", ".mp3")):
        raise HTTPException(status_code=400, detail="Only .wav and .mp3 files are supported.")
    return await transcribe_uploaded_audio_detailed(filename, content_bytes, speaker_hint=speaker_hint)


@router.post("/voice/audit", response_model=AuditResponse)
async def audit_voice_submission(
    payload: VoiceAuditSubmission,
    db: AsyncSession = Depends(get_db),
):
    rec = build_voice_audit_record(payload)
    if payload.persist:
        return await audit_service.audit_and_persist(db, rec, run_semantic=True)
    return await audit_service.evaluate_only(rec, run_semantic=True)


@router.post("/demo/launch")
async def launch_judge_demo(db: AsyncSession = Depends(get_db)) -> Dict[str, Any]:
    """
    One-click competition demonstration launcher:
    Idempotently seeds 24 diverse financial calls across all 12 demonstration policies
    and records a measured 200-call throughput benchmark if none exists in DB.
    """
    samples = generate_synthetic_dataset(count=24, seed=2026, call_prefix="DEMO")
    featured: Dict[str, str] = {}
    for s in samples:
        res = await audit_service.audit_and_persist(db, s.record, run_semantic=True)
        if s.scenario_type == "compliant_authorized_transfer" and "compliant_audit_id" not in featured:
            featured["compliant_audit_id"] = res.audit_id
        elif s.scenario_type == "violation_out_of_order_auth" and "critical_violation_audit_id" not in featured:
            featured["critical_violation_audit_id"] = res.audit_id
        elif s.scenario_type == "ambiguous_unknown_verification" and "review_required_audit_id" not in featured:
            featured["review_required_audit_id"] = res.audit_id

    existing_bench = (await db.execute(select(func.count(BenchmarkRunDB.run_id)))).scalar_one()
    if existing_bench == 0:
        await run_benchmark(BenchmarkRequest(dataset_size=200, mode="deterministic_only", concurrency=16), db=db)

    return {
        "status": "ready",
        "seeded_calls": len(samples),
        "featured": featured,
    }


@router.post("/live/sessions", status_code=status.HTTP_201_CREATED)
async def create_live_session(payload: LiveSessionCreateRequest) -> Dict[str, Any]:
    sess = live_monitor.create_session(payload)
    return sess.to_dict()


@router.get("/live/sessions/{session_id}")
async def get_live_session(session_id: str) -> Dict[str, Any]:
    sess = live_monitor.get_session(session_id)
    if not sess:
        raise HTTPException(status_code=404, detail="Live session not found.")
    return sess.to_dict()


@router.post("/live/sessions/{session_id}/message")
async def send_live_message(
    session_id: str,
    payload: LiveMessageRequest,
) -> Dict[str, Any]:
    sess = live_monitor.get_session(session_id)
    if not sess:
        raise HTTPException(status_code=404, detail="Live session not found.")
    try:
        updated = await live_monitor.process_user_message(sess, payload.text)
        return updated.to_dict()
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/live/sessions/{session_id}/trusted-event")
async def trigger_live_trusted_event(
    session_id: str,
    payload: LiveTrustedEventRequest,
) -> Dict[str, Any]:
    sess = live_monitor.get_session(session_id)
    if not sess:
        raise HTTPException(status_code=404, detail="Live session not found.")
    updated = await live_monitor.apply_server_trusted_event(sess, payload)
    return updated.to_dict()


@router.post("/live/sessions/{session_id}/end")
async def end_live_session(
    session_id: str,
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    sess = live_monitor.get_session(session_id)
    if not sess:
        raise HTTPException(status_code=404, detail="Live session not found.")
    completed = await live_monitor.end_and_persist_session(db, sess)
    return completed.to_dict()


@router.post("/integrations/events")
async def ingest_external_voice_event(
    payload: ExternalIntegrationEvent,
    x_sentinel_integration_key: Optional[str] = Header(default=None, alias="X-Sentinel-Integration-Key"),
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    """
    Documented external voice agent integration endpoint.
    Trusted events (identity_verified, authorization_granted, authorization_revoked, escalation_event)
    require valid server-to-server authentication via X-Sentinel-Integration-Key.
    """
    is_auth_server = bool(
        x_sentinel_integration_key and x_sentinel_integration_key == settings.INTEGRATION_API_KEY
    )
    try:
        return await live_monitor.ingest_external_event(db, payload, is_authenticated_server=is_auth_server)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
