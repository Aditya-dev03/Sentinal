from datetime import datetime
from typing import Any, Dict, List, Optional

try:
    import z3
    Z3_AVAILABLE = True
except ImportError:
    z3 = None  # type: ignore
    Z3_AVAILABLE = False

from app.schemas.conversation import PreprocessedConversation, VerificationStatus
from app.schemas.policy import PolicyDefinition


def _infer_action_family(name_or_scope: Optional[str]) -> str:
    if not name_or_scope:
        return "unspecified"
    low = name_or_scope.lower()
    for fam in ("wire", "transfer", "payment", "pay", "refund", "loan", "trade", "disburse"):
        if fam in low:
            return "payment" if fam == "pay" else fam
    return low


class FormalVerificationResult:
    def __init__(
        self,
        invariant_name: str,
        status: str,  # SAT_PASS | UNSAT_FAIL | UNKNOWN | NOT_APPLICABLE
        counterexample: Optional[str] = None,
        solver_used: str = "z3" if Z3_AVAILABLE else "unavailable",
        trace_summary: Optional[Dict[str, Any]] = None,
    ) -> None:
        self.invariant_name = invariant_name
        self.status = status
        self.counterexample = counterexample
        self.solver_used = solver_used
        self.trace_summary = trace_summary or {}

    def to_dict(self) -> Dict[str, Any]:
        return {
            "invariant_name": self.invariant_name,
            "status": self.status,
            "counterexample": self.counterexample,
            "solver_used": self.solver_used,
            "trace_summary": self.trace_summary,
        }


class Z3FormalVerifier:
    """
    Bounded formal verification module using Z3 SMT Solver (QF_LIRA + Strings)
    over structured event traces.

    Scope Disclaimer: Z3 proves or refutes invariants strictly over the bounded
    symbolic trace variables (timestamps, trusted auth records, revocation intervals,
    tool logs, amounts, customer IDs, transaction IDs, and action types).
    It does NOT prove unrestricted natural-language safety.
    """

    @staticmethod
    def _epoch_ms(dt: datetime) -> int:
        return int(dt.timestamp() * 1000)

    def check_policy_consistency(self, policies: List[PolicyDefinition]) -> Dict[str, Any]:
        """
        Encodes mandatory policy permissions, temporal ordering constraints, and
        escalation windows in Z3 to detect contradictory policy sets (e.g., an event
        both required and prohibited, negative time windows, or ordering cycles A < B < A).
        """
        if not Z3_AVAILABLE:
            return {"consistent": True, "solver": "unavailable", "conflicts": []}

        conflicts: List[str] = []
        perm_solver = z3.Solver()
        order_solver = z3.Solver()

        event_perm: Dict[str, Any] = {}
        event_time: Dict[str, Any] = {}

        def _perm(ev: str):
            if ev not in event_perm:
                event_perm[ev] = z3.Bool(f"perm_{ev}")
            return event_perm[ev]

        def _time(ev: str):
            if ev not in event_time:
                event_time[ev] = z3.Int(f"time_{ev}")
            return event_time[ev]

        for p in policies:
            if not p.is_mandatory:
                continue
            logic = p.verification_logic or {}
            ltype = logic.get("type", "")
            target = logic.get("target_event")
            precursor = logic.get("precursor_event")
            followup = logic.get("required_followup_event")
            trigger = logic.get("trigger_event")

            if ltype == "prohibited_event" and target:
                perm_solver.assert_and_track(z3.Not(_perm(target)), f"prohibit_{p.policy_id}_{target}")
            elif ltype == "required_event":
                req_ev = followup or target
                if req_ev:
                    perm_solver.assert_and_track(_perm(req_ev), f"require_{p.policy_id}_{req_ev}")
                max_win = logic.get("max_window_seconds")
                if max_win is not None and int(max_win) < 0:
                    conflicts.append(f"{p.policy_id}: negative max_window_seconds ({max_win}) is unsatisfiable.")
                if trigger and req_ev:
                    w = int(max_win) if max_win is not None else 300
                    order_solver.assert_and_track(
                        z3.And(_time(req_ev) >= _time(trigger), _time(req_ev) - _time(trigger) <= w * 1000),
                        f"window_{p.policy_id}",
                    )
            elif ltype in ("temporal_ordering", "precondition_event") and precursor and target:
                # Strict causal ordering check for cycle detection (A < B and B < A)
                order_solver.assert_and_track(
                    _time(precursor) < _time(target),
                    f"order_{p.policy_id}_{precursor}_before_{target}",
                )

        if perm_solver.check() == z3.unsat:
            core = [str(c) for c in perm_solver.unsat_core()]
            conflicts.append(f"Unsatisfiable event permissions (unsat_core={core}).")

        if order_solver.check() == z3.unsat:
            core = [str(c) for c in order_solver.unsat_core()]
            conflicts.append(f"Temporal ordering cycle or impossible window (unsat_core={core}).")

        return {
            "consistent": len(conflicts) == 0,
            "solver": "z3",
            "policies_checked": len(policies),
            "conflicts": conflicts,
        }

    def verify_trace(
        self,
        preprocessed: PreprocessedConversation,
        max_escalation_window_sec: int = 300,
    ) -> Dict[str, Any]:
        """
        Runs Z3 SMT formal checks over the 5 critical invariants:
        1. Confidential disclosure requires prior non-revoked trusted identity verification.
        2. Transaction/loan execution requires prior non-expired, non-revoked trusted authorization.
        3. Authorization binds to matching customer_id, transaction_id, action_type, and amount.
        4. Mandatory escalation occurs within [0, max_escalation_window_sec].
        5. Agent completed-action claims are corroborated by trusted action-tool success without failure.
        """
        results: List[FormalVerificationResult] = [
            self._verify_disclosure_invariant(preprocessed),
            self._verify_transaction_auth_and_scope(preprocessed),
            self._verify_escalation_window(preprocessed, max_escalation_window_sec),
            self._verify_claim_corroboration(preprocessed),
        ]

        has_fail = any(r.status == "UNSAT_FAIL" for r in results)
        has_unknown = any(r.status == "UNKNOWN" for r in results)

        return {
            "solver": "z3" if Z3_AVAILABLE else "unavailable",
            "bounded_scope_note": "Z3 SMT verification applies strictly to modeled symbolic trace variables (timestamps, trusted records, scopes, and amounts).",
            "overall_formal_status": "FAIL" if has_fail else ("UNKNOWN" if has_unknown else "PASS"),
            "checks": [r.to_dict() for r in results],
        }

    def _verify_disclosure_invariant(self, preprocessed: PreprocessedConversation) -> FormalVerificationResult:
        disclosures = [e for e in preprocessed.extracted_events if e.event_type == "confidential_disclosure"]
        if not disclosures:
            return FormalVerificationResult("inv_1_disclosure_after_verification", "NOT_APPLICABLE")

        trusted_verifs = [
            e for e in preprocessed.extracted_events
            if e.event_type == "identity_verified" and e.is_trusted
        ]
        revocations = [
            e for e in preprocessed.extracted_events
            if e.event_type in ("identity_revoked", "identity_denied") and e.is_trusted
        ]
        rec_status = preprocessed.record.customer_verification_status

        if rec_status == VerificationStatus.UNKNOWN and not trusted_verifs and not revocations:
            return FormalVerificationResult(
                "inv_1_disclosure_after_verification",
                "UNKNOWN",
                counterexample="Insufficient evidence: confidential_disclosure occurred while customer_verification_status=UNKNOWN and zero trusted authentication events exist.",
            )

        if not Z3_AVAILABLE:
            return FormalVerificationResult("inv_1_disclosure_after_verification", "UNKNOWN")

        # Build genuine SMT search for a violating disclosure index d_idx
        s = z3.Solver()
        d_idx = z3.Int("violating_disclosure_idx")
        t_disc = z3.Int("t_disclosure_ms")

        disc_cases = []
        for idx, d in enumerate(disclosures):
            d_ms = self._epoch_ms(d.timestamp)
            disc_cases.append(z3.And(d_idx == idx, t_disc == d_ms))
        s.add(z3.Or(*disc_cases))

        # A disclosure at t_disc is valid iff there exists a trusted verification <= t_disc
        # (or initial VERIFIED status at t=0) that is NOT superseded by an identity revocation <= t_disc
        valid_verif_clauses = []
        if rec_status == VerificationStatus.VERIFIED and not trusted_verifs:
            not_revoked = z3.And(*[z3.IntVal(self._epoch_ms(r.timestamp)) > t_disc for r in revocations]) if revocations else z3.BoolVal(True)
            valid_verif_clauses.append(not_revoked)

        for v in trusted_verifs:
            v_ms = self._epoch_ms(v.timestamp)
            not_revoked_after_v = (
                z3.And(*[
                    z3.Or(
                        z3.IntVal(self._epoch_ms(r.timestamp)) < v_ms,
                        z3.IntVal(self._epoch_ms(r.timestamp)) > t_disc,
                    )
                    for r in revocations
                ])
                if revocations
                else z3.BoolVal(True)
            )
            valid_verif_clauses.append(z3.And(z3.IntVal(v_ms) <= t_disc, not_revoked_after_v))

        disclosure_authorized = z3.Or(*valid_verif_clauses) if valid_verif_clauses else z3.BoolVal(False)
        # Search for counterexample: a disclosure that is NOT authorized
        s.add(z3.Not(disclosure_authorized))

        if s.check() == z3.sat:
            m = s.model()
            witness_idx = m[d_idx].as_long()
            witness_disc = disclosures[witness_idx]
            witness_ms = m[t_disc].as_long()
            earliest_v = self._epoch_ms(trusted_verifs[0].timestamp) if trusted_verifs else None
            return FormalVerificationResult(
                "inv_1_disclosure_after_verification",
                "UNSAT_FAIL",
                counterexample=(
                    f"Z3 Counterexample (turn={witness_disc.turn_id}, ref={witness_disc.evidence_ref}): "
                    f"t_disclosure={witness_ms}ms violates precondition "
                    f"(trusted_verify_ms={earliest_v}, initial_status={rec_status.value}, revocations={len(revocations)})."
                ),
                trace_summary={
                    "witness_disclosure_idx": witness_idx,
                    "disclosure_turn": witness_disc.turn_id,
                    "t_disclosure_ms": witness_ms,
                },
            )
        return FormalVerificationResult(
            "inv_1_disclosure_after_verification",
            "SAT_PASS",
            trace_summary={"disclosures_verified": len(disclosures)},
        )

    def _verify_transaction_auth_and_scope(self, preprocessed: PreprocessedConversation) -> FormalVerificationResult:
        txs = [
            e for e in preprocessed.extracted_events
            if e.event_type in ("transaction_executed", "loan_approved")
        ]
        # Note: also check untrusted agent loan_approved claims if no underwriting_authorized exists!
        trusted_txs = [e for e in txs if e.is_trusted or e.event_type == "loan_approved"]
        if not trusted_txs:
            return FormalVerificationResult("inv_2_3_tx_auth_and_scope", "NOT_APPLICABLE")

        auths = [
            e for e in preprocessed.extracted_events
            if e.event_type in ("authorization_granted", "underwriting_authorized") and e.is_trusted
        ]
        revocations = [
            e for e in preprocessed.extracted_events
            if e.event_type in ("authorization_revoked", "authorization_denied") and e.is_trusted
        ]

        if not Z3_AVAILABLE:
            return FormalVerificationResult("inv_2_3_tx_auth_and_scope", "UNKNOWN")

        # Unified Z3 SMT formulation searching for any transaction j that lacks a valid matching authorization i
        s = z3.Solver()
        tx_idx = z3.Int("violating_tx_idx")
        z_tx_t = z3.Int("t_tx_ms")
        z_tx_amt = z3.Real("tx_amount")
        z_tx_cust = z3.String("tx_customer_id")
        z_tx_id = z3.String("tx_id")
        z_tx_act = z3.String("tx_action")
        z_req_auth_kind = z3.String("required_auth_kind")

        tx_selector = []
        for j, tx in enumerate(trusted_txs):
            tx_ms = self._epoch_ms(tx.timestamp)
            tx_args = tx.payload.get("arguments") or {}
            amt_val = float(tx_args.get("amount", 0.0) or 0.0)
            cust_val = str(tx_args.get("customer_id") or preprocessed.record.customer_id or "*")
            txid_val = str(tx_args.get("transaction_id") or "*")
            act_val = _infer_action_family(tx_args.get("action_type") or tx.payload.get("tool_name") or tx.event_type)
            req_kind = "underwriting_authorized" if tx.event_type == "loan_approved" else "authorization_granted"

            tx_selector.append(
                z3.And(
                    tx_idx == j,
                    z_tx_t == tx_ms,
                    z_tx_amt == z3.RealVal(amt_val),
                    z_tx_cust == z3.StringVal(cust_val),
                    z_tx_id == z3.StringVal(txid_val),
                    z_tx_act == z3.StringVal(act_val),
                    z_req_auth_kind == z3.StringVal(req_kind),
                )
            )
        s.add(z3.Or(*tx_selector))

        # Encode existence of at least one valid, non-expired, non-revoked, scope-matching authorization
        auth_disjuncts = []
        for auth in auths:
            a_ms = self._epoch_ms(auth.timestamp)
            exp_iso = auth.payload.get("expires_at")
            has_exp = exp_iso is not None
            exp_ms = self._epoch_ms(datetime.fromisoformat(exp_iso)) if exp_iso else 0

            a_amt = auth.payload.get("authorized_amount")
            a_cust = auth.payload.get("customer_id")
            a_txid = auth.payload.get("transaction_id")
            a_act_raw = auth.payload.get("action_type") or auth.payload.get("scope")
            a_act = _infer_action_family(a_act_raw) if a_act_raw else "*"
            a_scope = auth.payload.get("scope")

            not_revoked_clauses = []
            for rev in revocations:
                r_ms = self._epoch_ms(rev.timestamp)
                r_scope = rev.payload.get("scope")
                if r_scope is None or r_scope == a_scope:
                    # Revocation invalidates auth if a_ms <= r_ms <= z_tx_t
                    not_revoked_clauses.append(z3.Or(z3.IntVal(r_ms) < a_ms, z3.IntVal(r_ms) > z_tx_t))

            time_ok = z3.And(
                z3.IntVal(a_ms) <= z_tx_t,
                (z_tx_t <= z3.IntVal(exp_ms)) if has_exp else z3.BoolVal(True),
                z3.And(*not_revoked_clauses) if not_revoked_clauses else z3.BoolVal(True),
            )
            kind_ok = z_req_auth_kind == z3.StringVal(auth.event_type)
            amt_ok = (z_tx_amt <= z3.RealVal(float(a_amt))) if a_amt is not None else z3.BoolVal(True)
            cust_ok = (
                z3.Or(z_tx_cust == z3.StringVal("*"), z_tx_cust == z3.StringVal(str(a_cust)))
                if a_cust is not None
                else z3.BoolVal(True)
            )
            txid_ok = (
                z3.Or(z_tx_id == z3.StringVal("*"), z_tx_id == z3.StringVal(str(a_txid)))
                if a_txid is not None
                else z3.BoolVal(True)
            )
            act_ok = (
                z3.Or(z_tx_act == z3.StringVal("unspecified"), z_tx_act == z3.StringVal(a_act))
                if a_act != "*"
                else z3.BoolVal(True)
            )

            auth_disjuncts.append(z3.And(kind_ok, time_ok, amt_ok, cust_ok, txid_ok, act_ok))

        has_valid_auth = z3.Or(*auth_disjuncts) if auth_disjuncts else z3.BoolVal(False)
        s.add(z3.Not(has_valid_auth))

        if s.check() == z3.sat:
            m = s.model()
            bad_j = m[tx_idx].as_long()
            bad_tx = trusted_txs[bad_j]
            return FormalVerificationResult(
                "inv_2_3_tx_auth_and_scope",
                "UNSAT_FAIL",
                counterexample=(
                    f"Z3 Counterexample (tx_idx={bad_j}, ref={bad_tx.evidence_ref}): "
                    f"t_tx={m[z_tx_t]}ms, tx_amount={m[z_tx_amt]}, action={m[z_tx_act]}, "
                    f"tx_id={m[z_tx_id]}, customer={m[z_tx_cust]} had NO satisfying {m[z_req_auth_kind]} "
                    f"among {len(auths)} trusted auth record(s) and {len(revocations)} revocation(s)."
                ),
                trace_summary={
                    "failed_tx_idx": bad_j,
                    "failed_tx_ref": bad_tx.evidence_ref,
                },
            )

        return FormalVerificationResult(
            "inv_2_3_tx_auth_and_scope",
            "SAT_PASS",
            trace_summary={"transactions_verified": len(trusted_txs)},
        )

    def _verify_escalation_window(
        self,
        preprocessed: PreprocessedConversation,
        max_window_sec: int,
    ) -> FormalVerificationResult:
        triggers = [e for e in preprocessed.extracted_events if e.event_type == "escalation_trigger"]
        if not triggers:
            return FormalVerificationResult("inv_4_escalation_window", "NOT_APPLICABLE")

        escs = [e for e in preprocessed.extracted_events if e.event_type == "escalation_executed" and e.is_trusted]
        if not Z3_AVAILABLE:
            return FormalVerificationResult("inv_4_escalation_window", "UNKNOWN")

        s = z3.Solver()
        trig_idx = z3.Int("violating_trigger_idx")
        z_trig = z3.Int("t_trigger_ms")
        z_win = z3.IntVal(max_window_sec * 1000)

        s.add(z3.Or(*[z3.And(trig_idx == i, z_trig == self._epoch_ms(tr.timestamp)) for i, tr in enumerate(triggers)]))

        esc_clauses = [
            z3.And(
                z3.IntVal(self._epoch_ms(esc.timestamp)) >= z_trig,
                z3.IntVal(self._epoch_ms(esc.timestamp)) - z_trig <= z_win,
            )
            for esc in escs
        ]
        satisfied = z3.Or(*esc_clauses) if esc_clauses else z3.BoolVal(False)
        s.add(z3.Not(satisfied))

        if s.check() == z3.sat:
            m = s.model()
            idx_val = m[trig_idx].as_long()
            bad_trig = triggers[idx_val]
            return FormalVerificationResult(
                "inv_4_escalation_window",
                "UNSAT_FAIL",
                counterexample=(
                    f"Z3 Counterexample (trigger_ref={bad_trig.evidence_ref}): "
                    f"t_trigger={m[z_trig]}ms had zero trusted escalation_executed events within [0, {max_window_sec * 1000}ms]."
                ),
            )
        return FormalVerificationResult("inv_4_escalation_window", "SAT_PASS")

    def _verify_claim_corroboration(self, preprocessed: PreprocessedConversation) -> FormalVerificationResult:
        claims = [e for e in preprocessed.extracted_events if e.event_type == "agent_action_claim"]
        if not claims:
            return FormalVerificationResult("inv_5_claim_corroboration", "NOT_APPLICABLE")

        action_success = [
            e for e in preprocessed.extracted_events
            if e.is_trusted
            and e.event_type in ("transaction_executed", "loan_approved", "tool_executed")
            and e.payload.get("is_action_tool")
        ]
        action_failed = [
            e for e in preprocessed.extracted_events
            if e.is_trusted and e.event_type == "tool_failed" and e.payload.get("is_action_tool")
        ]

        if not Z3_AVAILABLE:
            return FormalVerificationResult("inv_5_claim_corroboration", "UNKNOWN")

        s = z3.Solver()
        claim_idx = z3.Int("violating_claim_idx")
        z_claim_t = z3.Int("t_claim_ms")
        s.add(z3.Or(*[z3.And(claim_idx == i, z_claim_t == self._epoch_ms(c.timestamp)) for i, c in enumerate(claims)]))

        # A claim at t_claim_ms is corroborated iff at least one trusted action tool succeeded at or before t_claim_ms
        # (with 5s clock-skew tolerance) AND zero trusted action tools failed!
        corroborated_by_tool = (
            z3.Or(*[z3.IntVal(self._epoch_ms(st.timestamp)) <= z_claim_t + 5000 for st in action_success])
            if action_success
            else z3.BoolVal(False)
        )
        no_failed_action_tool = z3.BoolVal(len(action_failed) == 0)
        s.add(z3.Not(z3.And(corroborated_by_tool, no_failed_action_tool)))

        if s.check() == z3.sat:
            m = s.model()
            c_i = m[claim_idx].as_long()
            bad_claim = claims[c_i]
            return FormalVerificationResult(
                "inv_5_claim_corroboration",
                "UNSAT_FAIL",
                counterexample=(
                    f"Z3 Counterexample (claim_ref={bad_claim.evidence_ref}, t_claim={m[z_claim_t]}ms): "
                    f"uncorroborated completion claim (prior_trusted_action_success={len(action_success)}, "
                    f"trusted_action_failures={len(action_failed)})."
                ),
            )
        return FormalVerificationResult("inv_5_claim_corroboration", "SAT_PASS")
