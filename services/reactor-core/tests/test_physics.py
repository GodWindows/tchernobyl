"""Scénarios de référence : ils fixent le comportement attendu du modèle.

Le banc de barres est reproduit ici en version minimale (même disposition et même
état initial que le service cps-suz) pour tester la physique sans NATS.
"""
import numpy as np

from app.physics import Plant, Rods, rod_fraction

N = 211
LABELS = ["AZ"] * 24 + ["USP"] * 24 + ["AR"] * 12 + ["LAR"] * 12 + ["RR"] * 139
GROUPS = np.array([LABELS[(i * 97) % N] for i in range(N)])
TIP = GROUPS != "USP"
DT = 0.1


def initial_z():
    z = np.zeros(N)
    z[GROUPS == "AR"] = 3.5
    z[GROUPS == "LAR"] = 3.0
    z[np.where(GROUPS == "RR")[0][:12]] = 2.8
    return z


def run(events, t_end):
    """events: {instant_s: action(plant, target)} ; le régulateur AR tient 200 MW."""
    plant, z = Plant.at_0108(), initial_z()
    target, regulate, t, peak = z.copy(), True, 0.0, 0.0
    while t < t_end and not plant.destroyed:
        for t_ev, action in events.items():
            if abs(t - t_ev) < DT / 2:
                regulate = action(plant, target) is not False and regulate
        if regulate:
            err = (plant.power_mw - 200) / 200
            v = 0.0 if abs(err) < 0.005 else float(np.clip(2 * err, -0.4, 0.4))
            target[GROUPS == "AR"] = np.clip(z[GROUPS == "AR"] + v * DT, 0, 7)
        z += np.clip(target - z, -0.4 * DT, 0.4 * DT)
        plant.step(DT, Rods(z.copy(), TIP, float(rod_fraction(z).sum())))
        t += DT
        peak = max(peak, plant.power_mw)
    return plant, t, peak


def az5(plant, target):
    target[GROUPS != "USP"] = 7.0
    return False  # le régulateur est coupé


def close_valves(plant, target):
    plant.close_turbine_valves()


def insert_40_rr(plant, target):
    target[np.where(GROUPS == "RR")[0][12:52]] = 7.0


def test_initial_state_is_critical_and_stable():
    plant, _, peak = run({}, 120)
    assert not plant.destroyed
    assert abs(plant.power_mw - 200) < 5
    assert peak < 210


def test_historical_sequence_destroys_reactor_seconds_after_az5():
    # 01:23:04 fermeture des vannes du TG-8, 01:23:40 AZ-5
    plant, t, _ = run({904: close_valves, 940: az5}, 1000)
    assert plant.destroyed
    assert 940 < t < 948


def test_slow_reinsertion_then_az5_shuts_down_safely():
    plant, _, peak = run({30: insert_40_rr, 300: az5}, 400)
    assert not plant.destroyed
    assert plant.power_mw < 5
    assert peak < 400
