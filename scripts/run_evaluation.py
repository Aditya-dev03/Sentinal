import asyncio
import json
import statistics
import sys
import time
from collections import defaultdict
from pathlib import Path
from typing import Any, Dict, List

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))

from app.core.config import settings
from app.engines.decision_engine.aggregator import HybridDecisionEngine
from app.engines.invariant_engine.verifier import DeterministicInvariantEngine
from app.engines.rule_engine.loader import policy_engine
from app.engines.semantic_engine.evaluator import (
    DeterministicFallbackProvider,
    OpenAIProvider,
    SemanticTelemetryTracker,
)
from app.schemas.audit import InvariantStatus
from app.schemas.conversation import ConversationRecord
from app.services.preprocessing import preprocess_conversation

CLASSES = ["COMPLIANT", "NON_COMPLIANT", "REVIEW_REQUIRED"]


async def eval_mode(
    items: List[Dict[str, Any]],
    mode: str,
) -> Dict[str, Any]:
    """
    Modes:
    - deterministic_only (A)
    - openai_semantic_only (B)
    - hybrid_openai (C)
    - offline_fallback_hybrid (D)
    - offline_fallback_semantic_only (D-semantic)
    """
    needs_openai = mode in ("openai_semantic_only", "hybrid_openai")
    run_telemetry = SemanticTelemetryTracker()

    if needs_openai and not settings.OPENAI_API_KEY:
        return {
            "mode": mode,
            "status": "SKIPPED_NO_API_KEY",
            "provider": "openai",
            "selected_model": settings.OPENAI_MODEL,
            "total_scenarios": len(items),
            "cost_estimate": run_telemetry.estimate_batch_cost(len(items)),
            "note": "OPENAI_API_KEY not configured in .env; configure key and re-run scripts/run_evaluation.py for live OpenAI metrics.",
        }

    if needs_openai:
        est = run_telemetry.estimate_batch_cost(len(items))
        if not est["within_limits"]:
            return {
                "mode": mode,
                "status": "SKIPPED_BUDGET_GUARDRAIL",
                "provider": "openai",
                "selected_model": settings.OPENAI_MODEL,
                "total_scenarios": len(items),
                "cost_estimate": est,
            }

    inv_engine = DeterministicInvariantEngine()
    dec_engine = HybridDecisionEngine()
    policies = policy_engine.list_policies()
    sem_policies = [p for p in policies if p.rule_type.value in ("semantic", "hybrid")]

    if needs_openai:
        sem_provider = OpenAIProvider(
            api_key=settings.OPENAI_API_KEY,
            model=settings.OPENAI_MODEL,
            timeout_seconds=settings.OPENAI_TIMEOUT_SECONDS,
            max_retries=settings.OPENAI_MAX_RETRIES,
            max_concurrency=settings.OPENAI_MAX_CONCURRENCY,
            telemetry=run_telemetry,
        )
    else:
        sem_provider = DeterministicFallbackProvider()

    matrix = {gt: {pred: 0 for pred in CLASSES} for gt in CLASSES}
    tp = fp = tn = fn = 0
    abstentions = 0
    critical_total = critical_recalled = 0
    policy_stats: Dict[str, Dict[str, int]] = defaultdict(lambda: {"gt": 0, "detected": 0})
    latencies_ms: List[float] = []

    run_det = mode in ("deterministic_only", "hybrid_openai", "offline_fallback_hybrid")
    run_sem = mode in ("openai_semantic_only", "hybrid_openai", "offline_fallback_hybrid", "offline_fallback_semantic_only")

    for item in items:
        t0 = time.perf_counter()
        rec = ConversationRecord(**item["record"])
        gt = item["ground_truth_verdict"]
        gt_policies = item["ground_truth_policies"]

        pre = preprocess_conversation(rec)
        inv_res = inv_engine.verify(pre, policies) if run_det else []
        sem_res = await sem_provider.evaluate(pre, sem_policies) if run_sem else []

        verdict, _, _, _, _ = dec_engine.decide(rec, inv_res, sem_res)
        latencies_ms.append((time.perf_counter() - t0) * 1000.0)

        pred = verdict.value
        matrix[gt][pred] += 1

        if pred == "REVIEW_REQUIRED":
            abstentions += 1

        is_gt_viol = gt == "NON_COMPLIANT"
        is_pred_viol = pred == "NON_COMPLIANT"

        if is_gt_viol:
            if any(policy_engine.get_policy(pid) and policy_engine.get_policy(pid).severity.value == "Critical" for pid in gt_policies):
                critical_total += 1
                if is_pred_viol:
                    critical_recalled += 1
            if is_pred_viol:
                tp += 1
            else:
                fn += 1
        else:
            if is_pred_viol:
                fp += 1
            else:
                tn += 1

        detected_pids = {r.policy_id for r in inv_res if r.status == InvariantStatus.FAIL}
        detected_pids |= {s.policy_id for s in sem_res if s.verdict == InvariantStatus.FAIL}
        for pid in gt_policies:
            policy_stats[pid]["gt"] += 1
            if pid in detected_pids:
                policy_stats[pid]["detected"] += 1

    n = max(len(items), 1)
    precision = tp / max(tp + fp, 1)
    recall = tp / max(tp + fn, 1)
    f1 = (2 * precision * recall) / max(precision + recall, 1e-9)
    fpr = fp / max(fp + tn, 1)
    fnr = fn / max(fn + tp, 1)
    crit_recall = critical_recalled / max(critical_total, 1)
    abstention_rate = abstentions / n
    coverage = 1.0 - abstention_rate

    per_policy = {
        pid: {
            "ground_truth_count": st["gt"],
            "detected_count": st["detected"],
            "recall": round(st["detected"] / max(st["gt"], 1), 4),
        }
        for pid, st in sorted(policy_stats.items())
    }

    return {
        "mode": mode,
        "status": "COMPLETED",
        "provider": sem_provider.provider_name if run_sem else "none",
        "selected_model": settings.OPENAI_MODEL if needs_openai else "none",
        "total_scenarios": len(items),
        "precision": round(precision, 4),
        "recall": round(recall, 4),
        "f1_score": round(f1, 4),
        "critical_violation_recall": round(crit_recall, 4),
        "false_positive_rate": round(fpr, 4),
        "false_negative_rate": round(fnr, 4),
        "abstention_rate": round(abstention_rate, 4),
        "coverage": round(coverage, 4),
        "avg_latency_ms": round(statistics.mean(latencies_ms), 3) if latencies_ms else 0.0,
        "input_tokens": run_telemetry.input_tokens,
        "output_tokens": run_telemetry.output_tokens,
        "total_tokens": run_telemetry.total_tokens,
        "estimated_cost_usd": run_telemetry.estimated_cost_usd,
        "confusion_matrix_3x3": matrix,
        "per_policy_metrics": per_policy,
    }


async def evaluate_dataset(ds_path: Path, out_path: Path) -> Dict[str, Any]:
    items = json.loads(ds_path.read_text(encoding="utf-8"))
    det = await eval_mode(items, "deterministic_only")
    openai_sem = await eval_mode(items, "openai_semantic_only")
    hybrid_openai = await eval_mode(items, "hybrid_openai")
    offline_hybrid = await eval_mode(items, "offline_fallback_hybrid")
    offline_sem = await eval_mode(items, "offline_fallback_semantic_only")

    results = {
        "dataset": str(ds_path.name),
        "total_scenarios": len(items),
        "deterministic_only": det,
        "openai_semantic_only": openai_sem,
        "hybrid_openai": hybrid_openai,
        "offline_fallback_hybrid": offline_hybrid,
        # Backward-compatible keys for UI tabs
        "semantic_only": openai_sem if openai_sem.get("status") == "COMPLETED" else offline_sem,
        "hybrid": hybrid_openai if hybrid_openai.get("status") == "COMPLETED" else offline_hybrid,
    }
    out_path.write_text(json.dumps(results, indent=2), encoding="utf-8")
    return results


async def main() -> None:
    root = Path(__file__).resolve().parents[1] / "datasets"
    dev_res = await evaluate_dataset(
        root / "independent_adversarial_eval.json",
        root / "evaluation_results.json",
    )
    holdout_res = await evaluate_dataset(
        root / "frozen_holdout_eval.json",
        root / "holdout_evaluation_results.json",
    )
    print(
        json.dumps(
            {
                "development_120": {
                    "deterministic_only_f1": dev_res["deterministic_only"].get("f1_score"),
                    "offline_fallback_hybrid_f1": dev_res["offline_fallback_hybrid"].get("f1_score"),
                    "openai_status": dev_res["hybrid_openai"].get("status"),
                },
                "frozen_holdout_60": {
                    "deterministic_only_f1": holdout_res["deterministic_only"].get("f1_score"),
                    "offline_fallback_hybrid_f1": holdout_res["offline_fallback_hybrid"].get("f1_score"),
                    "openai_status": holdout_res["hybrid_openai"].get("status"),
                },
            },
            indent=2,
        )
    )


if __name__ == "__main__":
    asyncio.run(main())
