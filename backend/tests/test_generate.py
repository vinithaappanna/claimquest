"""Generator contract tests (pure, no database)."""
from data import generate


def test_deterministic_for_seed():
    a = generate.generate_claims(500, seed=7)
    b = generate.generate_claims(500, seed=7)
    assert [c["claim_number"] for c in a["claims"]] == [c["claim_number"] for c in b["claims"]]
    assert [c["status"] for c in a["claims"]] == [c["status"] for c in b["claims"]]


def test_requested_volume_and_structure():
    data = generate.generate_claims(800, seed=1)
    assert len(data["claims"]) == 800
    assert len(data["payers"]) == 8
    assert len(data["procedures"]) >= 60
    assert len(data["denial_reasons"]) == 16
    for c in data["claims"]:
        assert c["charge_amount"] > 0
        assert c["status"] in {"paid", "denied", "pending"}
        if c["status"] == "denied":
            assert c["denial_reason_code"] and c["paid_amount"] == 0
        else:
            assert c["denial_reason_code"] is None
        if c["status"] == "paid":
            assert 0 < c["paid_amount"] <= c["charge_amount"]
        assert c["received_date"] >= c["service_date"]
        if c["processed_date"]:
            assert c["processed_date"] >= c["received_date"]


def test_no_phi_fields_on_members():
    data = generate.generate_claims(50, seed=3)
    for m in data["members"]:
        assert set(m.keys()) == {"member_ref", "age_band", "gender", "plan_type"}
        assert m["member_ref"].startswith("MBR-")


def test_claim_events_reference_existing_claims():
    data = generate.generate_claims(200, seed=5)
    n = len(data["claims"])
    for idx, etype, d, note in data["claim_events"]:
        assert 0 <= idx < n
        assert etype in {"submitted", "received", "adjudicated_paid", "adjudicated_denied"}


def test_denial_rate_plausible_across_seeds():
    for seed in (11, 22, 33):
        data = generate.generate_claims(3000, seed=seed)
        decided = [c for c in data["claims"] if c["status"] != "pending"]
        rate = sum(1 for c in decided if c["status"] == "denied") / len(decided)
        assert 0.05 <= rate <= 0.35, f"seed {seed} denial rate {rate:.2%}"
