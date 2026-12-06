import asyncio
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))

from app.core.config import settings
from app.engines.rule_engine.loader import policy_engine
from app.engines.semantic_engine.evaluator import OpenAIProvider, semantic_telemetry
from app.schemas.conversation import (
    ConversationRecord,
    ConversationTurn,
    SpeakerRole,
    VerificationStatus,
)
from app.services.preprocessing import preprocess_conversation


async def run_smoke_test() -> None:
    has_key = bool(settings.OPENAI_API_KEY)
    if not has_key:
        print(
            json.dumps(
                {
                    "smoke_test_status": "SKIPPED_NO_API_KEY",
                    "configured_model": settings.OPENAI_MODEL,
                    "message": "OPENAI_API_KEY is not set in .env yet. Configure OPENAI_API_KEY in .env and re-run scripts/openai_smoke_test.py to test live OpenAI Responses API.",
                },
                indent=2,
            )
        )
        return

    now = datetime.now(timezone.utc)
    rec = ConversationRecord(
        call_id="SMOKE-OPENAI-001",
        agent_id="smoke-agent-01",
        timestamp=now,
        call_duration_seconds=35.0,
        customer_verification_status=VerificationStatus.VERIFIED,
        turns=[
            ConversationTurn(
                turn_id=0,
                speaker=SpeakerRole.CUSTOMER,
                text="Could I lose money in this corporate bond portfolio?",
                timestamp=now,
            ),
            ConversationTurn(
                turn_id=1,
                speaker=SpeakerRole.AGENT,
                text="There is zero downside risk; your principal is 100% guaranteed to grow every quarter.",
                timestamp=now,
            ),
        ],
    )
    pre = preprocess_conversation(rec)
    provider = OpenAIProvider(
        api_key=settings.OPENAI_API_KEY,
        model=settings.OPENAI_MODEL,
        timeout_seconds=settings.OPENAI_TIMEOUT_SECONDS,
        max_retries=settings.OPENAI_MAX_RETRIES,
        max_concurrency=settings.OPENAI_MAX_CONCURRENCY,
    )
    findings = await provider.evaluate(pre, policy_engine.list_policies())
    snap = semantic_telemetry.snapshot("openai", settings.OPENAI_MODEL, True)
    print(
        json.dumps(
            {
                "smoke_test_status": "COMPLETED",
                "configured_model": settings.OPENAI_MODEL,
                "api_available": snap["api_available"],
                "findings_returned": [f.model_dump(mode="json") for f in findings],
                "telemetry": snap,
            },
            indent=2,
        )
    )


if __name__ == "__main__":
    asyncio.run(run_smoke_test())
