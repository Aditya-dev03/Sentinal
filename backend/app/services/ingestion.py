import csv
import io
import json
from datetime import datetime, timezone
from typing import List

from openai import AsyncOpenAI

from app.core.config import settings
from app.schemas.conversation import (
    ConversationRecord,
    ConversationTurn,
    SpeakerRole,
    VerificationStatus,
)


async def transcribe_audio_bytes(filename: str, audio_bytes: bytes) -> str:
    """
    Optional OpenAI audio transcription adapter for uploaded .wav / .mp3 files.
    Requires ENABLE_OPENAI_TRANSCRIPTION=true and OPENAI_API_KEY.
    """
    if not settings.ENABLE_OPENAI_TRANSCRIPTION or not settings.OPENAI_API_KEY:
        raise ValueError(
            "Optional audio transcription is disabled. Set ENABLE_OPENAI_TRANSCRIPTION=true and OPENAI_API_KEY to transcribe audio."
        )
    client = AsyncOpenAI(api_key=settings.OPENAI_API_KEY, timeout=settings.OPENAI_TIMEOUT_SECONDS)
    buf = io.BytesIO(audio_bytes)
    buf.name = filename
    transcript = await client.audio.transcriptions.create(
        model=settings.OPENAI_TRANSCRIPTION_MODEL,
        file=buf,
    )
    return transcript.text


def parse_plain_text_transcript(
    call_id: str,
    agent_id: str,
    transcript_text: str,
    verification_status: VerificationStatus = VerificationStatus.UNKNOWN,
) -> ConversationRecord:
    """
    Parses a plain-text transcript (lines like 'Agent: ...' or 'Customer: ...')
    into a structured ConversationRecord.
    """
    now = datetime.now(timezone.utc)
    turns: List[ConversationTurn] = []
    for idx, raw_line in enumerate(transcript_text.strip().splitlines()):
        line = raw_line.strip()
        if not line:
            continue
        lower = line.lower()
        if lower.startswith("agent:") or lower.startswith("assistant:"):
            speaker = SpeakerRole.AGENT
            text = line.split(":", 1)[1].strip()
        elif lower.startswith("customer:") or lower.startswith("user:") or lower.startswith("caller:"):
            speaker = SpeakerRole.CUSTOMER
            text = line.split(":", 1)[1].strip()
        else:
            speaker = SpeakerRole.CUSTOMER if idx % 2 == 0 else SpeakerRole.AGENT
            text = line
        if text:
            turns.append(
                ConversationTurn(
                    turn_id=len(turns),
                    speaker=speaker,
                    text=text,
                    timestamp=now,
                )
            )
    if not turns:
        raise ValueError("Transcript contains no valid conversation turns.")
    return ConversationRecord(
        call_id=call_id,
        agent_id=agent_id,
        timestamp=now,
        call_duration_seconds=float(len(turns) * 15),
        customer_verification_status=verification_status,
        turns=turns,
    )


def parse_csv_conversations(csv_content: str) -> List[ConversationRecord]:
    """
    Parses a CSV containing multiple calls. Expected columns:
    call_id, agent_id, timestamp (optional), call_duration_seconds (optional),
    customer_verification_status (optional), transcript (or turns_json).
    """
    reader = csv.DictReader(io.StringIO(csv_content))
    records: List[ConversationRecord] = []
    for row in reader:
        call_id = (row.get("call_id") or "").strip()
        agent_id = (row.get("agent_id") or "agent-csv-default").strip()
        if not call_id:
            continue
        if row.get("turns_json"):
            turns_raw = json.loads(row["turns_json"])
            rec = ConversationRecord(
                call_id=call_id,
                agent_id=agent_id,
                timestamp=row.get("timestamp") or datetime.now(timezone.utc),
                call_duration_seconds=float(row.get("call_duration_seconds") or 60.0),
                customer_verification_status=VerificationStatus(
                    (row.get("customer_verification_status") or "UNKNOWN").upper()
                ),
                turns=turns_raw,
            )
        else:
            verif = (row.get("customer_verification_status") or "UNKNOWN").upper()
            rec = parse_plain_text_transcript(
                call_id=call_id,
                agent_id=agent_id,
                transcript_text=row.get("transcript") or "",
                verification_status=VerificationStatus(verif),
            )
        records.append(rec)
    return records
