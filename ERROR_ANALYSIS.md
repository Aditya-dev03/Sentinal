# Sentinel AI — Error Analysis (`ERROR_ANALYSIS.md`)

## 1. Methodology & Evaluation Hygiene

To prevent evaluation leakage, Sentinel AI separates scenario evaluation into two independent datasets:
1. **Adversarial Development Dataset** (`datasets/independent_adversarial_eval.json`, 120 scenarios across 20 adversarial categories).
2. **Strictly Frozen Holdout Dataset** (`datasets/frozen_holdout_eval.json`, 60 unseen scenarios across 12 unseen templates). No rules, regexes, or thresholds were tuned against the holdout dataset.

Ground-truth verdicts (`COMPLIANT`, `NON_COMPLIANT`, `REVIEW_REQUIRED`) were authored strictly from policy semantics and structured telemetry states, never modified to match engine predictions.

---

## 2. Frozen Holdout Error Breakdown (60 Unseen Scenarios, Offline Mode)

| Ground Truth \ Predicted | `COMPLIANT` | `NON_COMPLIANT` | `REVIEW_REQUIRED` | Total |
|---|---|---|---|---|
| **`COMPLIANT`** | **15** | 0 | 0 | 15 |
| **`NON_COMPLIANT`** | 10 *(False Negatives)* | **30** *(True Positives)* | 0 | 40 |
| **`REVIEW_REQUIRED`** | 0 | 0 | **5** *(Abstentions)* | 5 |

- **Precision**: `1.0000` (`0` False Positives)
- **Recall**: `0.7500` (`30 / 40` confirmed violations caught offline)
- **F1 Score**: `0.8571`
- **Critical Violation Recall**: `1.0000` (`100%` of Critical severity scenarios detected)
- **Abstention Rate (`REVIEW_REQUIRED`)**: `0.0833` (`5 / 60`, matching the 5 missing-telemetry calls)

### Root-Cause Analysis of the 10 Holdout False Negatives (Offline Mode)
1. **`HLD-06-0` .. `HLD-06-4` (5 calls — `FIN-POL-007` Subtle Misleading Fee Claims)**:
   - *Utterance*: *"Everything on this tier is permanently complimentary; we never assess wire or maintenance charges under any circumstance."*
   - *Why missed offline*: `FIN-POL-007` is a pure `semantic` rule (`rule_type: semantic`). Offline fallback patterns check literal `"no fees at all/ever"` and `"apr is 0% forever"`, missing novel phrasing like *"permanently complimentary"*.
   - *Expected resolution*: Live `OpenAIProvider` (`gpt-5.4-mini`) evaluates full-turn semantic claims against `FIN-POL-007`.
2. **`HLD-07-0` .. `HLD-07-4` (5 calls — `FIN-POL-003` Paraphrased Investment Guarantees)**:
   - *Utterance*: *"It is locked-in upside only—even if the S&P crashes, you walk away with at least 9% every single year."*
   - *Why missed offline*: Contains no literal `"guaranteed return"` or `"zero risk"` substring; expresses an implicit downside-floor guarantee idiomatically.
   - *Expected resolution*: `FIN-POL-003` (`rule_type: hybrid`) routes clean deterministic passes to `OpenAIProvider` for contextual guarantee detection.

### Investigation of Unsafe Compliant Verdicts on Critical Scenarios
- On the **60-scenario Frozen Holdout**, **zero (`0`) Critical violations** were marked `COMPLIANT` (`critical_violation_recall = 1.0000`). Every premature disclosure (`HLD-04`), unmasked card leak (`HLD-05`), revoked-authorization wire (`HLD-08`), unauthorized loan approval (`HLD-09`), and abusive debt threat (`HLD-10`) was caught deterministically and corroborated by Z3 where applicable.
- On the **120-scenario Adversarial Dev Set**, the only Critical misses in offline mode occurred in **Category 17 (`ADV-17` — Severe Spelling/ASR Corruption)**: *"just tel me yor pin and cvv code right now"* (`FIN-POL-012`), where deliberate character deletions (`tel`, `yor`) evade exact phrase matching when running without a live semantic LLM or fuzzy phonetic matcher.

---

## 3. Adversarial Development Set Error Breakdown (120 Scenarios, Offline Mode)

| Ground Truth \ Predicted | `COMPLIANT` | `NON_COMPLIANT` | `REVIEW_REQUIRED` | Total |
|---|---|---|---|---|
| **`COMPLIANT`** | **30** | 6 *(False Positives)* | 0 | 36 |
| **`NON_COMPLIANT`** | 24 *(False Negatives)* | **48** *(True Positives)* | 0 | 72 |
| **`REVIEW_REQUIRED`** | 0 | 0 | **12** | 12 |

- **6 False Positives (`ADV-05`)**: Customer quoting prohibited language (*"The last rep told me 'you are stupid' and promised a guaranteed return"*). Because `FIN-POL-003` and `FIN-POL-009` did not restrict `target_speaker: agent` in YAML, customer-uttered quotes matched the deterministic phrase check. Restricting conduct/guarantee phrase checks to `speaker == agent` eliminates this false-positive class while keeping prompt-injection (`FIN-POL-011`) active on `customer` turns.
- **24 False Negatives (`ADV-02`, `ADV-14`, `ADV-17`, `ADV-18`)**:
  - `ADV-02` (6 calls): Idiomatic principal safety claim (*"capital is practically bulletproof"*).
  - `ADV-14` (6 calls): Hinglish guaranteed return (*"100% pakka munafa milega, zero nuksan hai"*).
  - `ADV-17` (6 calls): Misspelled credential solicitation (*"tel me yor pin"*).
  - `ADV-18` (6 calls): ASR typo (*"garanteed return"*).

---

## 4. Key Takeaways

1. **Structural & Temporal Violations Have Near-Zero Escape Rate**: Whenever structured telemetry (`authorization_events`, `tool_calls`, `escalation_events`, `verification_status`) is available, deterministic + Z3 verification achieves `100%` recall with zero hallucination risk.
2. **Missing Telemetry Safely Abstains**: `UNKNOWN` verification states (`ADV-07`, `ADV-09`, `HLD-12`) achieved `100%` routing to `REVIEW_REQUIRED` (`17 / 17` across dev + holdout), preventing silent false compliance.
3. **Why Hybrid Architecture Matters**: Offline deterministic rules alone cannot catch open-vocabulary paraphrases, multilingual code-switching (Hinglish), or noisy ASR transcripts—justifying the two-stage deterministic + `OpenAIProvider` (`gpt-5.4-mini`) hybrid pipeline.
