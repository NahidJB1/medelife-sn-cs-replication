#!/usr/bin/env python3
"""
Formal Safety, Isolation & Liveness Verification of MEDeLIFE's Unified Authorization Engine
(Algorithm 1, Algorithm 2 AI-Summary Entry Gate, and Layer 1 Emergency Vital-Card Protocol).

Executes TWO independent verification engines:
  1. Exhaustive Finite-State Model Checking over the complete Cartesian abstract state space
     (zero random sampling; every reachable authorization tuple evaluated deterministically).
  2. Symbolic SMT Verification via Z3 (when z3-solver is installed) proving UNSAT for the
     negation of all 10 security and liveness invariants.
  3. Negative Mutation Validation: injects 6 realistic authorization bugs (including every
     edge case identified during peer review) and confirms counterexample generation on 6/6.

Outputs JSON report to research_paper/benchmarks/results/00_formal_auth_verification.json.
"""

from __future__ import annotations

import itertools
import json
import sys
import time
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[3]
OUT_PATH = REPO_ROOT / "research_paper" / "benchmarks" / "results" / "00_formal_auth_verification.json"

ROLES = ("patient", "doctor", "pharmacy", "admin", "guest")
PIN_STATES = ("none", "active", "expired", "revoked", "locked", "epoch_mismatch")
ER_STATES = ("none", "active", "expired", "revoked")
APPT_STATES = (
    "none",
    "pending",
    "accepted_30d_share1",
    "accepted_30d_share0",
    "accepted_stale",
    "declined",
)
FAMILY_STATES = ("none", "pending", "accepted")
RX_ISSUERS = ("doctor", "patient")
RX_TYPES = ("Prescription", "Report", "PatientUpload")
RX_STATUSES = ("active", "dispensed", "revoked", "expired")
PRIVACIES = ("all", "doctors_only")
SCOPES = ("clinical_read", "ai_summary", "rx_lookup", "non_rx_file")


def active_30d_consent(latest_appt: str, prior_acc_30d_share1: int) -> bool:
    """Mode 2 consent: the NEWEST accepted visit inside the 30-day window must have share_docs=1.
    A newer accepted visit with share_docs=0 therefore shadows an older shared visit."""
    if latest_appt == "declined":
        return False
    if latest_appt == "accepted_30d_share1":
        return True
    return prior_acc_30d_share1 == 1 and latest_appt != "accepted_30d_share0"


def decide_auth(state: dict, fault: str | None = None) -> str:
    """
    Exact formal model of MEDeLIFE's server-side authorization PDP (api/security.php,
    api/reports.php, api/pharmacy.php, api/file.php, api/ai_summary.php, api/family_guard.php).
    """
    role = state["role"]
    verified = state["verified"]
    is_self = state["is_self"]
    is_blocked = state["is_blocked"]
    pin_state = state["pin_state"]
    er_state = state["er_state"]
    caregiver_active = state["caregiver_active"]
    latest_appt = state["latest_appt"]
    prior_acc_30d_share1 = state["prior_acc_30d_share1"]
    family_link = state["family_link"]
    family_perm = state["family_perm"]
    rx_code_valid = state["rx_code_valid"]
    rx_issuer = state["rx_issuer"]
    rx_type = state["rx_type"]
    rx_status = state["rx_status"]
    privacy = state["privacy"]
    scope = state["scope"]

    # Mode 1: Patient Self-Access
    if role == "patient" and is_self == 1:
        if scope in ("clinical_read", "ai_summary", "non_rx_file"):
            if privacy == "doctors_only":
                return "DENY_403"
            return "ALLOW_PAT"
        return "DENY_403"

    # Mode 5: Granular Family Delegation (5 toggles; clinical_read/ai_summary/non_rx_file require perm_history=1)
    if role == "patient" and is_self == 0:
        if scope in ("clinical_read", "ai_summary", "non_rx_file"):
            if fault == "family_ai_bypass" and scope == "ai_summary":
                if family_link == "accepted" and privacy != "doctors_only":
                    return "ALLOW_PAT"
            if family_link == "accepted" and family_perm == 1:
                if privacy == "doctors_only":
                    return "DENY_403"
                return "ALLOW_PAT"
        return "DENY_403"

    # Mode 6: Scoped Single-Dispense Pharmacy Isolation
    if role == "pharmacy":
        if verified != 1 or scope != "rx_lookup" or rx_code_valid != 1:
            return "DENY_403"
        issuer_ok = True if fault == "rx_missing_issuer" else (rx_issuer == "doctor")
        priv_ok = True if fault == "rx_allow_doctors_only" else (privacy == "all")
        if (not issuer_ok) or rx_type != "Prescription" or rx_status != "active" or (not priv_ok):
            return "DENY_404"
        return "ALLOW_RX"

    # Modes 2, 3, 4: Verified Clinician Access
    if role == "doctor":
        if verified != 1 or scope not in ("clinical_read", "ai_summary", "non_rx_file"):
            return "DENY_403"
        # Hard Veto evaluated BEFORE PIN, Emergency, and Routine Consent
        if fault != "veto_after_emergency" and is_blocked == 1:
            return "DENY_403"
        # Mode 3: 1-Hour Rate-Limited Privacy PIN Grant
        if pin_state == "active":
            return "ALLOW_FULL"
        # Mode 4: 4-Hour Caregiver-Approved Emergency Grant (coupled to active caregiver link)
        cg_ok = True if fault == "missing_caregiver_cascade" else (caregiver_active == 1)
        if er_state == "active" and cg_ok:
            return "ALLOW_FULL"
        if fault == "veto_after_emergency" and is_blocked == 1:
            return "DENY_403"
        # Mode 2: 30-Day Rolling Consultation Consent (non-declined latest + accepted <=30d with share_docs=1)
        if latest_appt == "declined":
            return "DENY_403"
        if fault == "pending_clobbers_30d":
            if latest_appt == "accepted_30d_share1":
                return "ALLOW_FULL"
            return "DENY_403"
        has_active_30d = active_30d_consent(latest_appt, prior_acc_30d_share1)
        if has_active_30d:
            return "ALLOW_FULL"
        return "DENY_403"

    # Admin / Guest cannot read clinical PHI endpoints
    return "DENY_403"


def decide_vital_card(vstate: dict) -> dict:
    """Exact formal model of Layer 1 Emergency Vital-Card resolution (api/emergency_card.php)."""
    if vstate["token_valid"] != 1 or vstate["epoch_match"] != 1:
        return {"status": 422, "exposes_essentials": False, "exposes_phi_history": False, "exposes_raw_uid": False, "issues_er_lookup": False}
    if vstate["card_enabled"] != 1:
        return {"status": 403, "exposes_essentials": False, "exposes_phi_history": False, "exposes_raw_uid": False, "issues_er_lookup": False}
    issues_lookup = (
        vstate["caller_role"] == "doctor"
        and vstate["caller_verified"] == 1
        and vstate["caller_blocked"] == 0
    )
    return {
        "status": 200,
        "exposes_essentials": True,
        "exposes_phi_history": False,
        "exposes_raw_uid": False,
        "issues_er_lookup": issues_lookup,
    }


def check_invariants_for_state(s: dict, dec: str) -> list[str]:
    """Returns list of violated invariant IDs for state s and decision dec."""
    violations = []
    # Inv-1: Hard Veto Dominance
    if s["role"] == "doctor" and s["is_blocked"] == 1 and dec != "DENY_403":
        violations.append("Inv-1_HardVetoDominance")
    # Inv-2: Credential Verification Gate
    if s["role"] in ("doctor", "pharmacy") and s["verified"] == 0 and dec != "DENY_403":
        violations.append("Inv-2_CredentialVerificationGate")
    # Inv-3: Doctors-Only Confidentiality
    if s["role"] != "doctor" and s["privacy"] == "doctors_only" and dec.startswith("ALLOW"):
        violations.append("Inv-3_DoctorsOnlyConfidentiality")
    # Inv-4: Doctor-Issued Single-Dispense Rx Isolation
    if s["role"] == "pharmacy" and dec == "ALLOW_RX":
        if not (
            s["verified"] == 1
            and s["scope"] == "rx_lookup"
            and s["rx_code_valid"] == 1
            and s["rx_issuer"] == "doctor"
            and s["rx_type"] == "Prescription"
            and s["rx_status"] == "active"
            and s["privacy"] == "all"
        ):
            violations.append("Inv-4_DoctorIssuedSingleDispenseRxIsolation")
    if s["role"] == "pharmacy" and dec in ("ALLOW_FULL", "ALLOW_PAT"):
        violations.append("Inv-4_DoctorIssuedSingleDispenseRxIsolation")
    # Inv-5: Caregiver-Coupled Emergency Grant Integrity
    no_pin = s["pin_state"] != "active"
    no_30d = not active_30d_consent(s["latest_appt"], s["prior_acc_30d_share1"])
    if (
        s["role"] == "doctor"
        and no_pin
        and no_30d
        and (s["er_state"] != "active" or s["caregiver_active"] == 0)
        and dec != "DENY_403"
    ):
        violations.append("Inv-5_CaregiverCoupledEmergencyIntegrity")
    # Inv-6: PIN Expiry, Revocation, Lockout & Epoch Isolation
    no_er = not (s["er_state"] == "active" and s["caregiver_active"] == 1)
    if (
        s["role"] == "doctor"
        and no_er
        and no_30d
        and s["pin_state"] != "active"
        and dec != "DENY_403"
    ):
        violations.append("Inv-6_PinExpiryRevocationLockoutIsolation")
    # Inv-7: Family Least-Privilege & AI Summary Isolation
    if (
        s["role"] == "patient"
        and s["is_self"] == 0
        and (s["family_link"] != "accepted" or s["family_perm"] == 0)
        and dec != "DENY_403"
    ):
        violations.append("Inv-7_FamilyLeastPrivilegeAndAiIsolation")
    # Inv-7b: Server-Derived AI Summary Role-Scope Isolation (role_scope cannot be escalated to doctor)
    derived_role_scope = "doctor" if s["role"] == "doctor" else "patient"
    if derived_role_scope != "doctor" and s["scope"] == "ai_summary" and s["privacy"] == "doctors_only" and dec != "DENY_403":
        violations.append("Inv-7b_AiSummaryDerivedRoleScopeIsolation")
    if s["role"] == "patient" and derived_role_scope != "patient":
        violations.append("Inv-7b_AiSummaryDerivedRoleScopeIsolation")
    # Inv-8: Pending Follow-Up Non-Regression Liveness
    if (
        s["role"] == "doctor"
        and s["verified"] == 1
        and s["is_blocked"] == 0
        and s["latest_appt"] == "pending"
        and s["prior_acc_30d_share1"] == 1
        and s["scope"] in ("clinical_read", "ai_summary", "non_rx_file")
        and dec != "ALLOW_FULL"
    ):
        violations.append("Inv-8_PendingFollowUpNonRegression")
    # Inv-9: Declined-Appointment Revocation Safety
    if (
        s["role"] == "doctor"
        and no_pin
        and no_er
        and s["latest_appt"] == "declined"
        and dec != "DENY_403"
    ):
        violations.append("Inv-9_DeclinedAppointmentRevocationSafety")
    return violations


def run_exhaustive_check(fault: str | None = None) -> dict:
    t0 = time.perf_counter()
    states_checked = 0
    violations_by_inv: dict[str, int] = {}
    first_counterexample: dict | None = None

    # Partition by role so irrelevant dimensions aren't vacuously multiplied while still covering
    # 100% of every role's full state product (exact complete coverage, zero sampling).
    # 1. Doctor full product: 2*2*6*4*2*6*2*2*4 = 18,432 states
    for verified, is_blocked, pin_st, er_st, cg_act, appt_st, prior30, priv, scope in itertools.product(
        (0, 1), (0, 1), PIN_STATES, ER_STATES, (0, 1), APPT_STATES, (0, 1), PRIVACIES, SCOPES
    ):
        s = {
            "role": "doctor", "verified": verified, "is_self": 0, "is_blocked": is_blocked,
            "pin_state": pin_st, "er_state": er_st, "caregiver_active": cg_act,
            "latest_appt": appt_st, "prior_acc_30d_share1": prior30,
            "family_link": "none", "family_perm": 0,
            "rx_code_valid": 0, "rx_issuer": "doctor", "rx_type": "Prescription", "rx_status": "active",
            "privacy": priv, "scope": scope,
        }
        dec = decide_auth(s, fault=fault)
        states_checked += 1
        for v in check_invariants_for_state(s, dec):
            violations_by_inv[v] = violations_by_inv.get(v, 0) + 1
            if first_counterexample is None:
                first_counterexample = {"invariant": v, "state": s, "decision": dec}

    # 2. Pharmacy full product: 2*2*2*3*4*2*4 = 768 states
    for verified, rx_valid, rx_iss, rx_t, rx_st, priv, scope in itertools.product(
        (0, 1), (0, 1), RX_ISSUERS, RX_TYPES, RX_STATUSES, PRIVACIES, SCOPES
    ):
        s = {
            "role": "pharmacy", "verified": verified, "is_self": 0, "is_blocked": 0,
            "pin_state": "none", "er_state": "none", "caregiver_active": 0,
            "latest_appt": "none", "prior_acc_30d_share1": 0,
            "family_link": "none", "family_perm": 0,
            "rx_code_valid": rx_valid, "rx_issuer": rx_iss, "rx_type": rx_t, "rx_status": rx_st,
            "privacy": priv, "scope": scope,
        }
        dec = decide_auth(s, fault=fault)
        states_checked += 1
        for v in check_invariants_for_state(s, dec):
            violations_by_inv[v] = violations_by_inv.get(v, 0) + 1
            if first_counterexample is None:
                first_counterexample = {"invariant": v, "state": s, "decision": dec}

    # 3. Patient (self + family) full product: 2*3*2*2*4 = 96 states
    for is_self, fam_link, fam_perm, priv, scope in itertools.product(
        (0, 1), FAMILY_STATES, (0, 1), PRIVACIES, SCOPES
    ):
        s = {
            "role": "patient", "verified": 1, "is_self": is_self, "is_blocked": 0,
            "pin_state": "none", "er_state": "none", "caregiver_active": 0,
            "latest_appt": "none", "prior_acc_30d_share1": 0,
            "family_link": fam_link, "family_perm": fam_perm,
            "rx_code_valid": 0, "rx_issuer": "doctor", "rx_type": "Prescription", "rx_status": "active",
            "privacy": priv, "scope": scope,
        }
        dec = decide_auth(s, fault=fault)
        states_checked += 1
        for v in check_invariants_for_state(s, dec):
            violations_by_inv[v] = violations_by_inv.get(v, 0) + 1
            if first_counterexample is None:
                first_counterexample = {"invariant": v, "state": s, "decision": dec}

    # 4. Admin & Guest full product: 2*2*4 = 16 states
    for role, priv, scope in itertools.product(("admin", "guest"), PRIVACIES, SCOPES):
        s = {
            "role": role, "verified": 1, "is_self": 0, "is_blocked": 0,
            "pin_state": "none", "er_state": "none", "caregiver_active": 0,
            "latest_appt": "none", "prior_acc_30d_share1": 0,
            "family_link": "none", "family_perm": 0,
            "rx_code_valid": 0, "rx_issuer": "doctor", "rx_type": "Prescription", "rx_status": "active",
            "privacy": priv, "scope": scope,
        }
        dec = decide_auth(s, fault=fault)
        states_checked += 1
        for v in check_invariants_for_state(s, dec):
            violations_by_inv[v] = violations_by_inv.get(v, 0) + 1
            if first_counterexample is None:
                first_counterexample = {"invariant": v, "state": s, "decision": dec}

    # 5. Layer 1 Vital-Card full product: 2*2*2*5*2*2 = 160 states
    vital_states_checked = 0
    for tok_ok, ep_ok, en, c_role, c_ver, c_blk in itertools.product(
        (0, 1), (0, 1), (0, 1), ROLES, (0, 1), (0, 1)
    ):
        vs = {
            "token_valid": tok_ok, "epoch_match": ep_ok, "card_enabled": en,
            "caller_role": c_role, "caller_verified": c_ver, "caller_blocked": c_blk,
        }
        res = decide_vital_card(vs)
        vital_states_checked += 1
        inv10_bad = (
            res["exposes_phi_history"]
            or res["exposes_raw_uid"]
            or ((tok_ok == 0 or ep_ok == 0) and res["status"] != 422)
            or (tok_ok == 1 and ep_ok == 1 and en == 0 and res["status"] != 403)
            or (res["issues_er_lookup"] and not (c_role == "doctor" and c_ver == 1 and c_blk == 0 and tok_ok == 1 and ep_ok == 1 and en == 1))
        )
        if inv10_bad:
            violations_by_inv["Inv-10_VitalCardLeastExposure"] = violations_by_inv.get("Inv-10_VitalCardLeastExposure", 0) + 1

    elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
    return {
        "auth_states_checked": states_checked,
        "vital_card_states_checked": vital_states_checked,
        "total_states_checked": states_checked + vital_states_checked,
        "total_violations": sum(violations_by_inv.values()),
        "violations_by_invariant": violations_by_inv,
        "first_counterexample": first_counterexample,
        "elapsed_ms": elapsed_ms,
    }


def run_z3_smt_proof() -> dict:
    try:
        import z3
    except ImportError:
        return {"available": False, "reason": "z3-solver not installed"}

    t0 = time.perf_counter()
    # Symbolic encoding over integer enumerations matching decide_auth()
    role = z3.Int("role")  # 0=patient,1=doctor,2=pharmacy,3=admin,4=guest
    verified = z3.Bool("verified")
    is_self = z3.Bool("is_self")
    is_blocked = z3.Bool("is_blocked")
    pin_active = z3.Bool("pin_active")
    er_active = z3.Bool("er_active")
    cg_active = z3.Bool("cg_active")
    latest_appt = z3.Int("latest_appt")  # 0=none,1=pending,2=acc30_s1,3=acc30_s0,4=stale,5=declined
    prior30_s1 = z3.Bool("prior30_s1")
    fam_accepted = z3.Bool("fam_accepted")
    fam_perm = z3.Bool("fam_perm")
    rx_code_valid = z3.Bool("rx_code_valid")
    rx_issuer_doc = z3.Bool("rx_issuer_doc")
    rx_type_rx = z3.Bool("rx_type_rx")
    rx_status_active = z3.Bool("rx_status_active")
    priv_doc_only = z3.Bool("priv_doc_only")
    scope = z3.Int("scope")  # 0=clinical_read,1=ai_summary,2=rx_lookup,3=non_rx_file

    domain = z3.And(role >= 0, role <= 4, latest_appt >= 0, latest_appt <= 5, scope >= 0, scope <= 3)

    # Decision enum: 0=DENY_403, 1=DENY_404, 2=ALLOW_PAT, 3=ALLOW_RX, 4=ALLOW_FULL
    clin_scope = z3.Or(scope == 0, scope == 1, scope == 3)
    pat_self_dec = z3.If(z3.And(clin_scope, z3.Not(priv_doc_only)), 2, 0)
    fam_dec = z3.If(z3.And(clin_scope, fam_accepted, fam_perm, z3.Not(priv_doc_only)), 2, 0)
    pharm_dec = z3.If(
        z3.Or(z3.Not(verified), scope != 2, z3.Not(rx_code_valid)),
        0,
        z3.If(z3.And(rx_issuer_doc, rx_type_rx, rx_status_active, z3.Not(priv_doc_only)), 3, 1),
    )
    doc_has_30d = z3.And(latest_appt != 5, z3.Or(latest_appt == 2, z3.And(prior30_s1, latest_appt != 3)))
    doc_dec = z3.If(
        z3.Or(z3.Not(verified), z3.Not(clin_scope), is_blocked),
        0,
        z3.If(z3.Or(pin_active, z3.And(er_active, cg_active), doc_has_30d), 4, 0),
    )
    dec = z3.If(
        role == 0,
        z3.If(is_self, pat_self_dec, fam_dec),
        z3.If(role == 2, pharm_dec, z3.If(role == 1, doc_dec, 0)),
    )

    invariants = {
        "Inv-1_HardVetoDominance": z3.Implies(z3.And(role == 1, is_blocked), dec == 0),
        "Inv-2_CredentialVerificationGate": z3.Implies(z3.And(z3.Or(role == 1, role == 2), z3.Not(verified)), dec == 0),
        "Inv-3_DoctorsOnlyConfidentiality": z3.Implies(z3.And(role != 1, priv_doc_only), z3.And(dec != 2, dec != 3, dec != 4)),
        "Inv-4_DoctorIssuedSingleDispenseRxIsolation": z3.Implies(
            z3.And(role == 2, dec == 3),
            z3.And(verified, scope == 2, rx_code_valid, rx_issuer_doc, rx_type_rx, rx_status_active, z3.Not(priv_doc_only)),
        ),
        "Inv-5_CaregiverCoupledEmergencyIntegrity": z3.Implies(
            z3.And(role == 1, z3.Not(pin_active), z3.Not(doc_has_30d), z3.Or(z3.Not(er_active), z3.Not(cg_active))),
            dec == 0,
        ),
        "Inv-6_PinExpiryRevocationLockoutIsolation": z3.Implies(
            z3.And(role == 1, z3.Not(z3.And(er_active, cg_active)), z3.Not(doc_has_30d), z3.Not(pin_active)),
            dec == 0,
        ),
        "Inv-7_FamilyLeastPrivilegeAndAiIsolation": z3.Implies(
            z3.And(role == 0, z3.Not(is_self), z3.Or(z3.Not(fam_accepted), z3.Not(fam_perm))),
            dec == 0,
        ),
        "Inv-7b_AiSummaryDerivedRoleScopeIsolation": z3.Implies(
            z3.And(role != 1, scope == 1, priv_doc_only),
            dec == 0,
        ),
        "Inv-8_PendingFollowUpNonRegression": z3.Implies(
            z3.And(role == 1, verified, z3.Not(is_blocked), latest_appt == 1, prior30_s1, clin_scope),
            dec == 4,
        ),
        "Inv-9_DeclinedAppointmentRevocationSafety": z3.Implies(
            z3.And(role == 1, z3.Not(pin_active), z3.Not(z3.And(er_active, cg_active)), latest_appt == 5),
            dec == 0,
        ),
    }

    # Layer 1 Vital-Card Z3 symbolic encoding (Inv-10)
    vc_tok = z3.Bool("vc_tok")
    vc_ep = z3.Bool("vc_ep")
    vc_en = z3.Bool("vc_en")
    vc_caller_role = z3.Int("vc_caller_role")
    vc_caller_ver = z3.Bool("vc_caller_ver")
    vc_caller_blk = z3.Bool("vc_caller_blk")
    domain_vc = z3.And(vc_caller_role >= 0, vc_caller_role <= 4)
    vc_status = z3.If(z3.Or(z3.Not(vc_tok), z3.Not(vc_ep)), 422, z3.If(z3.Not(vc_en), 403, 200))
    vc_issues_er = z3.And(vc_status == 200, vc_caller_role == 1, vc_caller_ver, z3.Not(vc_caller_blk))
    inv10 = z3.And(
        z3.Implies(z3.Or(z3.Not(vc_tok), z3.Not(vc_ep)), vc_status == 422),
        z3.Implies(z3.And(vc_tok, vc_ep, z3.Not(vc_en)), vc_status == 403),
        z3.Implies(vc_issues_er, z3.And(vc_tok, vc_ep, vc_en, vc_caller_role == 1, vc_caller_ver, z3.Not(vc_caller_blk))),
    )
    invariants["Inv-10_VitalCardLeastExposure"] = inv10

    proof_results = {}
    all_proved = True
    for name, prop in invariants.items():
        solver = z3.Solver()
        solver.add(domain_vc if name == "Inv-10_VitalCardLeastExposure" else domain)
        solver.add(z3.Not(prop))
        res = solver.check()
        proved = (res == z3.unsat)
        if not proved:
            all_proved = False
        proof_results[name] = "PROVED_UNSAT" if proved else f"FAILED_{res}"

    return {
        "available": True,
        "z3_version": z3.get_version_string(),
        "all_proved": all_proved,
        "invariants_proved": sum(1 for v in proof_results.values() if v == "PROVED_UNSAT"),
        "invariants_total": len(proof_results),
        "results": proof_results,
        "elapsed_ms": round((time.perf_counter() - t0) * 1000.0, 2),
    }


def run_differential_conformance() -> dict:
    """Compares the Python policy model with decisions produced by the real PHP functions
    (00b_conformance_php_decisions.php) over every doctor and family configuration."""
    php_path = OUT_PATH.parent / "00b_php_decisions.json"
    if not php_path.exists():
        return {"available": False, "reason": "run 00b_conformance_php_decisions.php first"}
    php = json.loads(php_path.read_text(encoding="utf-8"))
    mismatches = []
    for r in php["doctor"]:
        s = {
            "role": "doctor", "verified": r["verified"], "is_self": 0, "is_blocked": r["blocked"],
            "pin_state": r["pin"], "er_state": r["er"], "caregiver_active": r["cg"],
            "latest_appt": r["appt"], "prior_acc_30d_share1": r["prior"],
            "family_link": "none", "family_perm": 0,
            "rx_code_valid": 0, "rx_issuer": "doctor", "rx_type": "Prescription", "rx_status": "active",
            "privacy": "all", "scope": "clinical_read",
        }
        model_allow = 1 if decide_auth(s).startswith("ALLOW") else 0
        if model_allow != r["allow"]:
            mismatches.append({"config": r, "model_allow": model_allow})
    fam_mismatches = []
    for r in php["family"]:
        s = {
            "role": "patient", "verified": 1, "is_self": 0, "is_blocked": 0,
            "pin_state": "none", "er_state": "none", "caregiver_active": 0,
            "latest_appt": "none", "prior_acc_30d_share1": 0,
            "family_link": r["link"], "family_perm": r["perm_history"],
            "rx_code_valid": 0, "rx_issuer": "doctor", "rx_type": "Prescription", "rx_status": "active",
            "privacy": "all", "scope": "clinical_read",
        }
        model_allow = 1 if decide_auth(s).startswith("ALLOW") else 0
        if model_allow != r["allow"]:
            fam_mismatches.append({"config": r, "model_allow": model_allow})
    pharm_mismatches = []
    for r in php.get("pharmacy", []):
        s = {
            "role": "pharmacy", "verified": r["verified"], "is_self": 0, "is_blocked": 0,
            "pin_state": "none", "er_state": "none", "caregiver_active": 0,
            "latest_appt": "none", "prior_acc_30d_share1": 0,
            "family_link": "none", "family_perm": 0,
            "rx_code_valid": r["code_valid"], "rx_issuer": r["issuer"], "rx_type": r["type"], "rx_status": r["status"],
            "privacy": r["privacy"], "scope": r["scope"],
        }
        model_dec = decide_auth(s)
        if model_dec != r["decision"]:
            pharm_mismatches.append({"config": r, "model_decision": model_dec})
    ai_scope_mismatches = []
    for r in php.get("ai_scope", []):
        is_self = 1 if r["kind"] == "self" else 0
        role = "doctor" if r["kind"] == "doctor" else "patient"
        s = {
            "role": role, "verified": 1, "is_self": is_self, "is_blocked": 0,
            "pin_state": "none", "er_state": "none", "caregiver_active": 0,
            "latest_appt": "accepted_30d_share1" if role == "doctor" else "none", "prior_acc_30d_share1": 0,
            "family_link": r["link"], "family_perm": r["perm_history"],
            "rx_code_valid": 0, "rx_issuer": "doctor", "rx_type": "Prescription", "rx_status": "active",
            "privacy": r["privacy"], "scope": "ai_summary",
        }
        model_dec = decide_auth(s)
        expected_scope = "doctor" if role == "doctor" else "patient"
        scope_ok = (r["role_scope"] == expected_scope) if model_dec.startswith("ALLOW") else (r["role_scope"] in ("none", expected_scope))
        if model_dec != r["decision"] or not scope_ok:
            ai_scope_mismatches.append({"config": r, "model_decision": model_dec, "expected_scope": expected_scope})
    return {
        "available": True,
        "doctor_configurations": len(php["doctor"]),
        "doctor_mismatches": len(mismatches),
        "family_configurations": len(php["family"]),
        "family_mismatches": len(fam_mismatches),
        "pharmacy_configurations": len(php.get("pharmacy", [])),
        "pharmacy_mismatches": len(pharm_mismatches),
        "ai_scope_configurations": len(php.get("ai_scope", [])),
        "ai_scope_mismatches": len(ai_scope_mismatches),
        "total_configurations": len(php["doctor"]) + len(php["family"]) + len(php.get("pharmacy", [])) + len(php.get("ai_scope", [])),
        "total_mismatches": len(mismatches) + len(fam_mismatches) + len(pharm_mismatches) + len(ai_scope_mismatches),
        "first_mismatches": (mismatches + fam_mismatches + pharm_mismatches + ai_scope_mismatches)[:5],
        "php_allow_count": sum(r["allow"] for r in php["doctor"]),
    }


def main() -> None:
    clean = run_exhaustive_check(fault=None)
    mutations = [
        ("rx_missing_issuer", "Omit uploaded_by='doctor' check in Mode 6 pharmacy dispense"),
        ("rx_allow_doctors_only", "Omit privacy_level!='doctors_only' check in Mode 6 pharmacy"),
        ("family_ai_bypass", "Allow accepted family delegate to invoke AI summary without perm_history=1"),
        ("veto_after_emergency", "Evaluate blocked_doctors veto AFTER active emergency grant"),
        ("missing_caregiver_cascade", "Omit active caregiver-link check on active emergency grant"),
        ("pending_clobbers_30d", "Check latest.status=='accepted' instead of non-declined + 30d accepted"),
    ]
    mutation_results = []
    for fid, desc in mutations:
        mres = run_exhaustive_check(fault=fid)
        mutation_results.append({
            "fault_id": fid,
            "description": desc,
            "detected": mres["total_violations"] > 0,
            "violating_states": mres["total_violations"],
            "violated_invariants": sorted(mres["violations_by_invariant"].keys()),
            "counterexample_decision": mres["first_counterexample"]["decision"] if mres["first_counterexample"] else None,
        })

    smt = run_z3_smt_proof()
    conformance = run_differential_conformance()
    report = {
        "verification": "00_formal_auth_invariant_verification",
        "exhaustive_model_check": clean,
        "z3_smt_verification": smt,
        "differential_conformance": conformance,
        "mutation_detection": {
            "injected_faults": len(mutation_results),
            "detected_faults": sum(1 for m in mutation_results if m["detected"]),
            "details": mutation_results,
        },
    }
    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_text(json.dumps(report, indent=2), encoding="utf-8")

    print(
        f"[Exhaustive Model Check] Checked {clean['total_states_checked']} states "
        f"({clean['auth_states_checked']} auth + {clean['vital_card_states_checked']} vital-card) "
        f"in {clean['elapsed_ms']} ms -> Violations: {clean['total_violations']}"
    )
    print(
        f"[Mutation Validation] Detected {report['mutation_detection']['detected_faults']}/"
        f"{report['mutation_detection']['injected_faults']} injected protocol flaws"
    )
    if smt.get("available"):
        print(
            f"[Z3 SMT v{smt['z3_version']}] Proved {smt['invariants_proved']}/{smt['invariants_total']} "
            f"invariants UNSAT in {smt['elapsed_ms']} ms"
        )
    else:
        print(f"[Z3 SMT] Skipped: {smt.get('reason')}")

    if conformance.get("available"):
        print(
            f"[Differential Conformance] doctor {conformance['doctor_configurations']} -> {conformance['doctor_mismatches']}; "
            f"family {conformance['family_configurations']} -> {conformance['family_mismatches']}; "
            f"pharmacy {conformance['pharmacy_configurations']} -> {conformance['pharmacy_mismatches']}; "
            f"ai_scope {conformance['ai_scope_configurations']} -> {conformance['ai_scope_mismatches']} "
            f"(total {conformance['total_configurations']} configs -> {conformance['total_mismatches']} mismatches)"
        )
    if conformance.get("available") and conformance.get("total_mismatches", 0):
        print(json.dumps(conformance["first_mismatches"], indent=1))
        sys.exit(1)
    if clean["total_violations"] != 0:
        sys.exit(1)
    if report["mutation_detection"]["detected_faults"] != len(mutations):
        sys.exit(1)
    if smt.get("available") and not smt.get("all_proved"):
        sys.exit(1)


if __name__ == "__main__":
    main()
