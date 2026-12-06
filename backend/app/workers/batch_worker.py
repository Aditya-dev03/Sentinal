import asyncio
import time
import uuid
from datetime import datetime, timezone
from typing import List

from app.core.config import settings
from app.database.session import AsyncSessionLocal
from app.models.audit import BatchJobDB
from app.schemas.conversation import ConversationRecord
from app.services.audit_service import audit_service


class BatchWorkerManager:
    def __init__(self, max_workers: int = settings.MAX_BATCH_WORKERS) -> None:
        self.semaphore = asyncio.Semaphore(max_workers)

    async def create_job(self, total_records: int) -> str:
        job_id = f"job_{uuid.uuid4().hex[:12]}"
        async with AsyncSessionLocal() as db:
            job = BatchJobDB(
                job_id=job_id,
                status="queued",
                total_records=total_records,
                processed_records=0,
                failed_records=0,
                duplicate_records=0,
                retry_count=0,
                audit_ids=[],
                error_messages=[],
            )
            db.add(job)
            await db.commit()
        return job_id

    async def process_batch(
        self,
        job_id: str,
        records: List[ConversationRecord],
        run_semantic: bool = True,
    ) -> None:
        t0 = time.perf_counter()
        async with AsyncSessionLocal() as db:
            job = await db.get(BatchJobDB, job_id)
            if job:
                job.status = "processing"
                await db.commit()

        audit_ids: List[str] = []
        errors: List[str] = []
        duplicates = 0
        failed = 0
        retries = 0
        queue_wait_samples: List[float] = []

        async def _process_one(rec: ConversationRecord) -> None:
            nonlocal duplicates, failed, retries
            qt0 = time.perf_counter()
            async with self.semaphore:
                queue_wait_samples.append((time.perf_counter() - qt0) * 1000.0)
                for attempt in range(3):
                    try:
                        async with AsyncSessionLocal() as session:
                            res = await audit_service.audit_and_persist(
                                session,
                                rec,
                                run_semantic=run_semantic,
                                adaptive_routing=settings.ADAPTIVE_SEMANTIC_ROUTING,
                            )
                            audit_ids.append(res.audit_id)
                            if res.is_duplicate:
                                duplicates += 1
                            return
                    except Exception as exc:
                        if attempt < 2:
                            retries += 1
                            await asyncio.sleep(0.05 * (attempt + 1))
                            continue
                        failed += 1
                        errors.append(f"{rec.call_id}: {str(exc)}")

        await asyncio.gather(*[_process_one(r) for r in records])

        duration_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        avg_q_wait = round(sum(queue_wait_samples) / len(queue_wait_samples), 2) if queue_wait_samples else 0.0
        async with AsyncSessionLocal() as db:
            job = await db.get(BatchJobDB, job_id)
            if job:
                job.status = "completed" if failed < len(records) else "failed"
                job.processed_records = len(records) - failed
                job.failed_records = failed
                job.duplicate_records = duplicates
                job.retry_count = retries
                job.queue_wait_ms = avg_q_wait
                job.audit_ids = audit_ids
                job.error_messages = errors[:50]
                job.completed_at = datetime.now(timezone.utc)
                job.duration_ms = duration_ms
                await db.commit()


batch_worker = BatchWorkerManager()
