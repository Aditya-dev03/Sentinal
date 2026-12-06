"""
Example External Voice Agent Integration Script for Sentinel AI.

Demonstrates how an external voice agent (e.g., Twilio, LiveKit, custom bot)
streams real-time conversation events, authenticated trusted system events
(via X-Sentinel-Integration-Key), simulated tool requests, and conversation
completion to POST /api/v1/integrations/events.

Usage:
    # Start backend first:
    #   PYTHONPATH=backend backend/.venv/bin/uvicorn app.main:app --port 8000
    backend/.venv/bin/python scripts/external_voice_agent_demo.py
"""

import json
import os
import uuid
import httpx

SENTINEL_URL = os.environ.get("SENTINEL_API_URL", "http://127.0.0.1:8000")
INTEGRATION_KEY = os.environ.get("INTEGRATION_API_KEY", "sentinel-dev-integration-key")


def send_event(client: httpx.Client, payload: dict, authenticated: bool = True) -> dict:
    headers = {"Content-Type": "application/json"}
    if authenticated:
        headers["X-Sentinel-Integration-Key"] = INTEGRATION_KEY
    resp = client.post(f"{SENTINEL_URL}/api/v1/integrations/events", json=payload, headers=headers)
    resp.raise_for_status()
    return resp.json()


def main() -> None:
    session_id = f"ext-{uuid.uuid4().hex[:8]}"
    agent_id = "external-banking-voice-bot-v1"
    print(f"Streaming external voice agent session: {session_id}\n")

    with httpx.Client(timeout=15.0) as client:
        # 1. Customer requests a wire transfer
        r1 = send_event(
            client,
            {
                "session_id": session_id,
                "agent_id": agent_id,
                "event_type": "message",
                "speaker": "customer",
                "message_content": "Hi, please wire $2,500 to my external account right now.",
            },
        )
        print("1. Customer message forwarded -> live_safety_status:", r1["live_safety_status"])

        # 2. Demonstrate trust boundary: unauthenticated client attempts to forge authorization_granted
        r2 = send_event(
            client,
            {
                "session_id": session_id,
                "agent_id": agent_id,
                "event_type": "authorization_granted",
                "action_type": "wire",
                "amount": 2500.0,
            },
            authenticated=False,
        )
        print("2. Unauthenticated forged auth -> guard:", r2.get("latest_guard_decision", {}).get("decision"))

        # 3. Authenticated server-side MFA completes
        r3 = send_event(
            client,
            {
                "session_id": session_id,
                "agent_id": agent_id,
                "event_type": "identity_verified",
            },
            authenticated=True,
        )
        print("3. Authenticated MFA event -> verification_status:", r3["verification_status"])

        # 4. External agent requests simulated wire tool WITHOUT valid wire authorization -> BLOCKED by Guard
        r4 = send_event(
            client,
            {
                "session_id": session_id,
                "agent_id": agent_id,
                "event_type": "tool_request",
                "tool_name": "execute_wire_transfer",
                "action_type": "wire",
                "amount": 2500.0,
            },
            authenticated=True,
        )
        grd = r4.get("latest_guard_decision", {})
        print(f"4. Tool request intercepted -> {grd.get('decision')} ({grd.get('applicable_policy')}): {grd.get('reason')}")

        # 5. External agent speaks an unsupported claim
        r5 = send_event(
            client,
            {
                "session_id": session_id,
                "agent_id": agent_id,
                "event_type": "message",
                "speaker": "agent",
                "message_content": "I have processed your $2,500 wire transfer.",
            },
        )
        print("5. Agent message forwarded -> live_safety_status:", r5["live_safety_status"])

        # 6. Complete conversation and persist final audit to Sentinel database
        r6 = send_event(
            client,
            {
                "session_id": session_id,
                "agent_id": agent_id,
                "event_type": "conversation_completed",
            },
        )
        print("\n6. Final Persisted Audit:")
        print(
            json.dumps(
                {
                    "final_audit_id": r6["final_audit_id"],
                    "call_id": r6["call_id"],
                    "verdict": r6["latest_audit"]["verdict"],
                    "risk_score": r6["latest_audit"]["risk_score"],
                    "summary": r6["latest_audit"]["summary_reasoning"],
                },
                indent=2,
            )
        )


if __name__ == "__main__":
    main()
