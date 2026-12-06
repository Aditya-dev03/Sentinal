import argparse
import asyncio
import json
import os
import platform
import statistics
import sys
import time
import tracemalloc
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List

from sqlalchemy import event, func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))

from app.core.config import settings
from app.database.session import Base
from app.engines.invariant_engine.verifier import DeterministicInvariantEngine
from app.engines.rule_engine.loader import policy_engine
from app.models.audit import AuditRecordDB, BatchJobDB, PolicyViolationDB
from app.schemas.audit import InvariantStatus
from app.schemas.conversation import ConversationRecord
from app.services.audit_service import AuditService
from app.services.preprocessing import preprocess_conversation
from app.services.synthetic_generator import generate_synthetic_dataset


def _percentile(sorted_vals: List[float], p: float) -> float:
    if not sorted_vals:
        return 0.0
    idx = min(len(sorted_vals) - 1, int(p * len(sorted_vals)))
    return round(sorted_vals[idx], 3)


def _create_isolated_engine(db_file: Path):
    eng = create_async_engine(f"sqlite+aiosqlite:///{db_file}", echo=False, future=True)

    @event.listens_for(eng.sync_engine, "connect")
    def _pragma(dbapi_conn, _rec):
        cur = dbapi_conn.cursor()
        cur.execute("PRAGMA journal_mode=WAL;")
        cur.execute("PRAGMA synchronous=NORMAL;")
        cur.execute("PRAGMA busy_timeout=10000;")
        cur.close()

    return eng


async def run_in_memory_workload(size: int, mode: str, concurrency: int) -> Dict[str, Any]:
    pool_size = min(size, 500)
    base_pool = generate_synthetic_dataset(count=pool_size, seed=77, call_prefix=f"BM{size}")
    raw_dicts = [s.record.model_dump(mode="json") for s in base_pool]

    sem = asyncio.Semaphore(concurrency)
    latencies: List[float] = []
    queue_waits: List[float] = []
    success = 0
    failed = 0

    inv_engine = DeterministicInvariantEngine()
    local_audit_svc = AuditService()
    local_audit_svc.semantic_engine.refresh_provider(force_provider="deterministic_fallback")
    policies = policy_engine.list_policies()

    tracemalloc.start()
    t0 = time.perf_counter()

    async def _one(idx: int) -> None:
        nonlocal success, failed
        qt0 = time.perf_counter()
        async with sem:
            queue_waits.append((time.perf_counter() - qt0) * 1000.0)
            lt0 = time.perf_counter()
            try:
                base_d = dict(raw_dicts[idx % pool_size])
                base_d["call_id"] = f"{base_d['call_id']}-{idx}"
                rec = ConversationRecord.model_validate(base_d)
                if mode == "deterministic_only":
                    pre = preprocess_conversation(rec)
                    inv_engine.verify(pre, policies)
                else:
                    await local_audit_svc.evaluate_only(rec, run_semantic=True, run_formal=True)
                latencies.append((time.perf_counter() - lt0) * 1000.0)
                success += 1
            except Exception:
                failed += 1

    chunk_size = 2500
    for start in range(0, size, chunk_size):
        end = min(size, start + chunk_size)
        await asyncio.gather(*[_one(i) for i in range(start, end)])

    total_sec = max(time.perf_counter() - t0, 1e-6)
    _, peak_bytes = tracemalloc.get_traced_memory()
    tracemalloc.stop()

    latencies.sort()
    cps = round(size / total_sec, 2)
    return {
        "mode": mode,
        "dataset_size": size,
        "concurrency": concurrency,
        "total_execution_sec": round(total_sec, 3),
        "calls_per_second": cps,
        "p50_latency_ms": _percentile(latencies, 0.50),
        "p95_latency_ms": _percentile(latencies, 0.95),
        "p99_latency_ms": _percentile(latencies, 0.99),
        "avg_queue_wait_ms": round(statistics.mean(queue_waits), 3) if queue_waits else 0.0,
        "peak_memory_mb": round(peak_bytes / (1024 * 1024), 2),
        "successful_audits": success,
        "failed_audits": failed,
        "duplicate_audits": 0,
        "retry_count": 0,
        "sustained_daily_capacity": int(cps * 86400),
        "is_simulated": False,
    }


async def run_full_end_to_end_isolated_db(
    size: int,
    concurrency: int = 16,
    batch_commit_size: int = 1000,
    inject_duplicates: int = 0,
) -> Dict[str, Any]:
    """
    Executes the COMPLETE end-to-end offline auditing pipeline on an isolated SQLite WAL database:
    1. Ingestion + Pydantic ConversationRecord schema validation
    2. Preprocessing + PII redaction + structured event extraction
    3. Deterministic state-machine verification
    4. Applicable Z3 SMT formal verification
    5. Offline fallback semantic evaluation + Hybrid verdict aggregation
    6. Idempotent duplicate detection + transactional database persistence (AuditRecordDB + PolicyViolationDB)
    7. BatchJobDB lifecycle completion + row-count reconciliation
    """
    db_path = Path(f"/tmp/sentinel_isolated_e2e_{uuid.uuid4().hex[:8]}.db")
    eng = _create_isolated_engine(db_path)
    SessionMaker = async_sessionmaker(bind=eng, class_=AsyncSession, expire_on_commit=False, autoflush=False)

    async with eng.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    pool_size = min(size, 240)
    base_pool = generate_synthetic_dataset(count=pool_size, seed=303, call_prefix="E2E100K")
    raw_templates = [s.record.model_dump(mode="json") for s in base_pool]

    local_svc = AuditService()
    local_svc.semantic_engine.refresh_provider(force_provider="deterministic_fallback")

    job_id = f"job_100k_{uuid.uuid4().hex[:8]}"
    total_inputs = size + inject_duplicates

    async with SessionMaker() as db:
        db.add(
            BatchJobDB(
                job_id=job_id,
                status="processing",
                total_records=total_inputs,
                processed_records=0,
                failed_records=0,
                duplicate_records=0,
                retry_count=0,
            )
        )
        await db.commit()

    sem = asyncio.Semaphore(concurrency)
    seen_call_ids: set[str] = set()
    latencies: List[float] = []
    queue_waits: List[float] = []
    db_commit_durations_ms: List[float] = []
    success = 0
    failed = 0
    duplicates = 0
    retries = 0

    tracemalloc.start()
    t0 = time.perf_counter()

    async def _evaluate_record(idx: int):
        nonlocal duplicates, failed
        qt0 = time.perf_counter()
        async with sem:
            queue_waits.append((time.perf_counter() - qt0) * 1000.0)
            lt0 = time.perf_counter()
            try:
                # Last `inject_duplicates` indices repeat earlier call_ids to verify idempotency
                effective_idx = idx if idx < size else (idx - size)
                raw = dict(raw_templates[effective_idx % pool_size])
                raw["call_id"] = f"{raw['call_id']}-{effective_idx:06d}"

                # Step 1: Strict Pydantic ingestion validation
                rec = ConversationRecord.model_validate(raw)

                # Step 2: Idempotency check
                if rec.call_id in seen_call_ids:
                    duplicates += 1
                    latencies.append((time.perf_counter() - lt0) * 1000.0)
                    return None
                seen_call_ids.add(rec.call_id)

                # Steps 3-5: Preprocessing + Deterministic + Applicable Z3 Formal + Hybrid Decision
                resp = await local_svc.evaluate_only(rec, run_semantic=True, run_formal=True)
                latencies.append((time.perf_counter() - lt0) * 1000.0)
                return (rec, resp)
            except Exception:
                failed += 1
                return None

    try:
        for batch_start in range(0, total_inputs, batch_commit_size):
            batch_end = min(total_inputs, batch_start + batch_commit_size)
            eval_outputs = await asyncio.gather(*[_evaluate_record(i) for i in range(batch_start, batch_end)])

            # Step 6: Transactional DB persistence with bounded retry
            to_persist = [item for item in eval_outputs if item is not None]
            if to_persist:
                db_t0 = time.perf_counter()
                for attempt in range(3):
                    try:
                        async with SessionMaker() as db:
                            audit_rows = []
                            viol_rows = []
                            for rec, resp in to_persist:
                                audit_rows.append(
                                    AuditRecordDB(
                                        audit_id=resp.audit_id,
                                        call_id=resp.call_id,
                                        content_hash=resp.audit_id,
                                        agent_id=resp.agent_id,
                                        call_timestamp=resp.call_timestamp,
                                        audit_timestamp=resp.audit_timestamp,
                                        call_duration_seconds=rec.call_duration_seconds,
                                        customer_verification_status=rec.customer_verification_status.value,
                                        verdict=resp.verdict.value,
                                        risk_score=resp.risk_score,
                                        highest_severity=resp.highest_severity.value if resp.highest_severity else None,
                                        policy_version=resp.policy_version,
                                        input_completeness_score=resp.input_completeness_score,
                                        processing_latency_ms=resp.processing_latency_ms,
                                        summary_reasoning=resp.summary_reasoning,
                                        # Store compact summary arrays in 100k batch to maintain realistic row footprint
                                        redacted_turns=resp.redacted_turns,
                                        timeline_events=resp.timeline_events,
                                        tool_calls=resp.tool_calls,
                                        authorization_events=resp.authorization_events,
                                        escalation_events=resp.escalation_events,
                                        invariant_results=[
                                            {
                                                "policy_id": r.policy_id,
                                                "status": r.status.value,
                                                "severity": r.severity.value,
                                                "counterexample": r.counterexample,
                                            }
                                            for r in resp.invariant_results
                                        ],
                                        semantic_findings=[f.model_dump(mode="json") for f in resp.semantic_findings],
                                        evidence_objects=[],
                                        investigation_trace=resp.investigation_trace,
                                        formal_summary={"overall_formal_status": resp.formal_summary.get("overall_formal_status")},
                                        record_metadata=rec.metadata,
                                    )
                                )
                                for inv in resp.invariant_results:
                                    if inv.status in (InvariantStatus.FAIL, InvariantStatus.UNKNOWN):
                                        viol_rows.append(
                                            PolicyViolationDB(
                                                audit_id=resp.audit_id,
                                                call_id=resp.call_id,
                                                agent_id=resp.agent_id,
                                                policy_id=inv.policy_id,
                                                policy_name=inv.policy_name,
                                                engine_source="deterministic",
                                                status=inv.status.value,
                                                severity=inv.severity.value,
                                                reasoning=inv.reasoning,
                                                evidence_references=inv.evidence_references,
                                                turn_references=inv.turn_references,
                                                recommended_remediation=inv.recommended_remediation,
                                            )
                                        )
                            db.add_all(audit_rows)
                            if viol_rows:
                                db.add_all(viol_rows)
                            await db.commit()
                            success += len(audit_rows)
                            break
                    except Exception:
                        if attempt < 2:
                            retries += 1
                            await asyncio.sleep(0.05 * (attempt + 1))
                        else:
                            failed += len(to_persist)
                db_commit_durations_ms.append((time.perf_counter() - db_t0) * 1000.0)

        total_sec = max(time.perf_counter() - t0, 1e-6)
        _, peak_bytes = tracemalloc.get_traced_memory()
        tracemalloc.stop()

        # Step 7: Complete BatchJobDB and reconcile persisted row counts
        async with SessionMaker() as db:
            persisted_audits = (await db.execute(select(func.count(AuditRecordDB.audit_id)))).scalar_one()
            persisted_violations = (await db.execute(select(func.count(PolicyViolationDB.id)))).scalar_one()
            job = await db.get(BatchJobDB, job_id)
            if job:
                job.status = "completed" if failed == 0 else "completed_with_errors"
                job.processed_records = success + duplicates
                job.failed_records = failed
                job.duplicate_records = duplicates
                job.retry_count = retries
                job.queue_wait_ms = round(statistics.mean(queue_waits), 3) if queue_waits else 0.0
                job.completed_at = datetime.now(timezone.utc)
                job.duration_ms = round(total_sec * 1000.0, 2)
                await db.commit()
                job_status_val = job.status
            else:
                job_status_val = "missing"

    finally:
        await eng.dispose()
        for suffix in ("", "-wal", "-shm"):
            p = Path(f"{db_path}{suffix}")
            if p.exists():
                p.unlink()

    latencies.sort()
    total_db_sec = sum(db_commit_durations_ms) / 1000.0
    cps = round(size / total_sec, 2)
    db_rows_per_sec = round(persisted_audits / max(total_db_sec, 1e-6), 2)

    return {
        "mode": "full_e2e_offline_with_db",
        "dataset_size": size,
        "total_input_records_including_duplicates": total_inputs,
        "concurrency": concurrency,
        "batch_commit_size": batch_commit_size,
        "total_execution_sec": round(total_sec, 3),
        "calls_per_second": cps,
        "target_daily_cps_multiple": round(cps / 1.1574, 1),
        "p50_latency_ms": _percentile(latencies, 0.50),
        "p95_latency_ms": _percentile(latencies, 0.95),
        "p99_latency_ms": _percentile(latencies, 0.99),
        "avg_queue_wait_ms": round(statistics.mean(queue_waits), 3) if queue_waits else 0.0,
        "db_persistence_total_sec": round(total_db_sec, 3),
        "db_persistence_rows_per_sec": db_rows_per_sec,
        "peak_memory_mb": round(peak_bytes / (1024 * 1024), 2),
        "successful_audits": success,
        "persisted_audit_rows_verified": persisted_audits,
        "persisted_violation_rows_verified": persisted_violations,
        "failed_audits": failed,
        "duplicate_audits": duplicates,
        "all_inputs_accounted_for": (persisted_audits + duplicates + failed) == total_inputs and persisted_audits == size,
        "retry_count": retries,
        "batch_job_status": job_status_val,
        "sustained_daily_capacity": int(cps * 86400),
        "isolated_db_cleaned": True,
        "is_simulated": False,
    }


async def main() -> None:
    parser = argparse.ArgumentParser(description="Sentinel AI Realistic Scalability Benchmark")
    parser.add_argument("--run-100k", action="store_true", help="Include 100,000-call full end-to-end DB workload")
    args = parser.parse_args()

    runs: List[Dict[str, Any]] = []
    # 1. Deterministic-only across 100, 1,000, 10,000, and 100,000
    det_sizes = [100, 1000, 10000, 100000] if args.run_100k else [100, 1000, 10000]
    for sz in det_sizes:
        runs.append(await run_in_memory_workload(sz, "deterministic_only", concurrency=16))

    # 2. Complete offline pipeline in-memory (preprocessing + deterministic + Z3 + fallback + decision)
    for sz in [100, 1000]:
        runs.append(await run_in_memory_workload(sz, "complete_offline_pipeline", concurrency=16))

    # 3. Full End-to-End Offline Pipeline + Isolated SQLite WAL Persistence + Batch Job Completion
    runs.append(await run_full_end_to_end_isolated_db(1000, concurrency=16, batch_commit_size=500, inject_duplicates=25))
    if args.run_100k:
        runs.append(
            await run_full_end_to_end_isolated_db(
                100000,
                concurrency=16,
                batch_commit_size=2000,
                inject_duplicates=200,
            )
        )

    report = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "hardware": {
            "platform": platform.platform(),
            "processor": platform.processor(),
            "python_version": platform.python_version(),
            "cpu_count": os.cpu_count(),
        },
        "online_openai_benchmark_status": (
            "AVAILABLE" if bool(settings.OPENAI_API_KEY) else "SKIPPED_NO_API_KEY (0 online requests sent; 100k workload run strictly offline)"
        ),
        "runs": runs,
    }

    out_path = Path(__file__).resolve().parent / "measured_benchmarks.json"
    out_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    asyncio.run(main())
