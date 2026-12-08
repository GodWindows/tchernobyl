from app.rules import diff, evaluate

CORE = {"destroyed": False, "period_s": None, "power_mw": 200.0, "drum_pressure_mpa": 6.9}
RODS = {"orm": 14.8, "az5": False}


def ids(alarms):
    return [a["id"] for a in alarms]


def test_state_at_0108_shows_low_power_and_critical_orm():
    assert ids(evaluate(CORE, RODS, None, None)) == ["orm-critical", "low-power"]


def test_orm_thresholds():
    assert "orm-low" in ids(evaluate(None, {**RODS, "orm": 20}, None, None))
    assert ids(evaluate(None, {**RODS, "orm": 30}, None, None)) == []


def test_destroyed_core_hides_low_power():
    out = ids(evaluate({**CORE, "destroyed": True, "power_mw": 300}, None, None, None))
    assert out == ["core-destroyed"]


def test_eight_pumps_and_turbine_test():
    loops = {"pumps": [{"on": True}] * 8}
    assert ids(evaluate(None, None, loops, {"stop_valves_open": False})) == ["eight-pumps", "turbine-test"]


def test_diff_by_id_ignores_text_changes():
    before = {"orm-critical": {"id": "orm-critical", "text": "ORM à 14,8"}}
    now = [{"id": "orm-critical", "text": "ORM à 14,1"}, {"id": "az5", "text": "AZ-5"}]
    raised, cleared = diff(before, now)
    assert ids(raised) == ["az5"] and cleared == []
    raised, cleared = diff({a["id"]: a for a in now}, [])
    assert raised == [] and ids(cleared) == ["orm-critical", "az5"]
