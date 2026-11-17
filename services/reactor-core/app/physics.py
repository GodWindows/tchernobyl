"""Modèle physique simplifié du cœur RBMK-1000 (tranche 4), autour de 01:08 le 26/04/1986.

Tout est volontairement « point » (un seul nœud) : cinétique ponctuelle à 6 groupes de
neutrons retardés, contre-réactions vide / Doppler / graphite, xénon, effet de pointe
des barres (positive scram). Les ordres de grandeur sont plausibles, pas certifiés.

Réactivités exprimées en dollars ($ = unité de beta effectif).
"""
from __future__ import annotations

import math
from dataclasses import dataclass, field

import numpy as np

# --- Cinétique -----------------------------------------------------------------------
BETA_I = np.array([0.000215, 0.001424, 0.001274, 0.002568, 0.000748, 0.000273]) * (0.005 / 0.0065)
BETA = float(BETA_I.sum())  # ~0.005 (combustible usé, Pu)
LAMBDA_I = np.array([0.0124, 0.0305, 0.111, 0.301, 1.14, 3.01])  # 1/s
GEN_TIME = 5e-4  # temps de génération des neutrons prompts (s)
DT_KIN = 1e-3  # pas interne de la cinétique (s)

P_NOM = 3200.0  # MWt

# --- Thermique / hydraulique ---------------------------------------------------------
T_COOLANT = 557.0  # K, saturation ~7 MPa
H_FUEL = P_NOM / 600.0  # MW/K : 600 K d'écart combustible/caloporteur à pleine puissance
C_FUEL = 57.0  # MJ/K (~190 t d'UO2)
CP = 5400.0  # J/kg/K
HFG = 1.505e6  # J/kg à 7 MPa
RHO_RATIO_SLIP = 0.049 * 1.5  # rho_vapeur / rho_eau × glissement
DT_SUBCOOL = 2.5  # K de sous-refroidissement à l'entrée du cœur (eau alimentaire)
TAU_VOID = 0.5  # s
N_PUMPS = 8
PUMP_FLOW = 11_670.0 / N_PUMPS  # kg/s par pompe (≈ 56 000 m³/h au total)
RUNDOWN_PUMPS = (2, 3, 6, 7)  # pompes alimentées par le TG-8 pendant l'essai
P_DRUM_NOM = 6.8  # MPa
TAU_PRESSURE = 60.0  # s

# --- Coefficients de réactivité ($) ---------------------------------------------------
VOID_COEF = 4.5  # $ pour 100 % de vide
DOPPLER_COEF = -0.0024  # $/K
GRAPHITE_COEF = 0.012  # $/K
XE_WORTH_EQ = 6.0  # $ (anti-réactivité du xénon à l'équilibre pleine puissance)
ROD_WORTH = 0.05  # $ par barre entièrement insérée
TIP_RATIO = 0.08  # poids du déplaceur graphite rapporté à ROD_WORTH
ROD_LEN = 7.0  # m
TIP_LEN = 1.25  # m de colonne d'eau sous le déplaceur
TAU_SHAPE = 30.0  # s : la forme axiale du flux suit l'ORM avec retard

# --- Xénon (unités normalisées : taux de fission à P_NOM = 1) -------------------------
GAMMA_I, GAMMA_XE = 0.061, 0.003
LAMBDA_IODINE, LAMBDA_XE = 2.87e-5, 2.09e-5
SIGMA_PHI_NOM = 7e-5  # 1/s, burn-up du xénon à pleine puissance
XE_EQ_NOM = (GAMMA_I + GAMMA_XE) / (LAMBDA_XE + SIGMA_PHI_NOM)

# --- Limites de destruction -----------------------------------------------------------
P_DESTROY = 10 * P_NOM
T_FUEL_DESTROY = 2800.0


def rod_fraction(z: np.ndarray) -> np.ndarray:
    """Part d'efficacité d'une barre insérée de z mètres (courbe en S classique)."""
    return (1 - np.cos(np.pi * np.clip(z, 0, ROD_LEN) / ROD_LEN)) / 2


def tip_fraction(z: np.ndarray) -> np.ndarray:
    """Part de la colonne d'eau basse chassée par le déplaceur graphite."""
    return np.clip(z / TIP_LEN, 0, 1)


def axial_skew(orm_shape: float) -> float:
    """Flux tassé vers le bas quand l'ORM est faible : l'effet de pointe pèse plus."""
    return float(np.clip(1 + (26 - orm_shape) / 10, 1, 3))


def steady_void(power_mw: float, flow_kgs: float) -> float:
    if flow_kgs <= 1:
        return 1.0
    h_sub = flow_kgs * CP * DT_SUBCOOL / 1e6
    x_out = max(0.0, (power_mw - h_sub) / (flow_kgs * HFG / 1e6))
    x = min(x_out / 2, 1.0)
    return x / (x + (1 - x) * RHO_RATIO_SLIP) if x > 0 else 0.0


def steam_rate(power_mw: float, flow_kgs: float) -> float:
    h_sub = flow_kgs * CP * DT_SUBCOOL / 1e6
    return max(0.0, (power_mw - h_sub) * 1e6 / HFG)


def history_power(hours_before_start: float) -> float:
    """Puissance relative (0..1) des 26 h précédant 01:08:00 le 26/04."""
    h = -hours_before_start  # heures, 0 = 01:08:00 le 26/04
    t = h + 1 + 8 / 60  # heures depuis 00:00 le 26/04
    if t < -23 + 6 / 60:  # avant 01:06 le 25/04
        return 1.0
    if t < -11 + 5 / 60:  # descente à 50 % jusqu'à 13:05
        return 1.0 - 0.5 * (t + 23 - 6 / 60) / 12
    if t < -50 / 60:  # palier à 50 % (Kiev demande d'attendre) jusqu'à 23:10
        return 0.5
    if t < 28 / 60:  # descente vers ~720 MW
        return 0.5 - (0.5 - 0.225) * (t + 50 / 60) / (78 / 60)
    if t < 30 / 60:  # chute à ~30 MW à 00:28
        return 0.01
    if t < 1.0:  # remontée laborieuse à ~200 MW
        return 0.01 + (200 / P_NOM - 0.01) * (t - 30 / 60) / 0.5
    return 200 / P_NOM


def initial_poisons() -> tuple[float, float, float]:
    """Intègre l'historique de puissance : iode, xénon, température graphite à 01:08."""
    iodine, xenon, t_graph = GAMMA_I / LAMBDA_IODINE, XE_EQ_NOM, graphite_eq(1.0)
    dt = 10.0
    for k in range(int(26 * 3600 / dt), 0, -1):
        p = history_power(k * dt / 3600)
        iodine += dt * (GAMMA_I * p - LAMBDA_IODINE * iodine)
        xenon += dt * (GAMMA_XE * p + LAMBDA_IODINE * iodine - LAMBDA_XE * xenon - SIGMA_PHI_NOM * p * xenon)
        t_graph += dt * (graphite_eq(p) - t_graph) / 1800
    return iodine, xenon, t_graph


def graphite_eq(p_rel: float) -> float:
    return 560.0 + 250.0 * p_rel


@dataclass
class Rods:
    z: np.ndarray  # insertion (m) de chaque barre, 0 = retirée
    tip_mask: np.ndarray  # True si la barre entre par le haut (déplaceur graphite)
    orm: float


@dataclass
class Plant:
    t: float = 0.0
    n: float = 200 / P_NOM  # puissance relative
    c: np.ndarray = field(default_factory=lambda: np.zeros(6))
    t_fuel: float = 0.0
    t_graph: float = 0.0
    iodine: float = 0.0
    xenon: float = 0.0
    void: float = 0.0
    pressure: float = P_DRUM_NOM
    pump_speed: np.ndarray = field(default_factory=lambda: np.ones(N_PUMPS))
    pump_on: np.ndarray = field(default_factory=lambda: np.ones(N_PUMPS, dtype=bool))
    turbine_valves_open: bool = True
    turbine_speed: float = 1.0
    orm_shape: float = 0.0
    bias: float | None = None  # calé au premier pas pour démarrer critique
    k_steam: float = 0.0
    period: float = math.inf
    destroyed: bool = False
    rho: dict = field(default_factory=dict)

    @classmethod
    def at_0108(cls) -> "Plant":
        p = cls()
        p.c = BETA_I * p.n / (GEN_TIME * LAMBDA_I)
        p.t_fuel = T_COOLANT + p.n * P_NOM / H_FUEL
        p.iodine, p.xenon, p.t_graph = initial_poisons()
        p.void = steady_void(p.power_mw, p.flow)
        p.k_steam = steam_rate(p.power_mw, p.flow) / P_DRUM_NOM
        return p

    # -- grandeurs dérivées --
    @property
    def power_mw(self) -> float:
        return self.n * P_NOM

    @property
    def flow(self) -> float:
        return float(self.pump_speed.sum() * PUMP_FLOW)

    def _reactivity(self, rods: Rods) -> dict:
        skew = axial_skew(self.orm_shape)
        r = {
            "rods": ROD_WORTH * float(-rod_fraction(rods.z).sum() + TIP_RATIO * skew * tip_fraction(rods.z[rods.tip_mask]).sum()),
            "void": VOID_COEF * self.void,
            "doppler": DOPPLER_COEF * (self.t_fuel - T_COOLANT),
            "graphite": GRAPHITE_COEF * (self.t_graph - 560.0),
            "xenon": -XE_WORTH_EQ * self.xenon / XE_EQ_NOM,
        }
        return r

    # -- commandes --
    def set_pump(self, idx: int, on: bool) -> None:
        self.pump_on[idx] = on

    def close_turbine_valves(self) -> None:
        self.turbine_valves_open = False

    # -- pas de temps --
    def step(self, dt: float, rods: Rods) -> None:
        if self.destroyed or dt <= 0:
            return
        if self.bias is None:
            self.orm_shape = rods.orm
            self.bias = -sum(self._reactivity(rods).values())
        n0 = self.n

        # turbine et pompes (lent : un calcul par pas externe suffit)
        if not self.turbine_valves_open:
            self.turbine_speed += dt * (0 - self.turbine_speed) / 120.0
        for i in range(N_PUMPS):
            target = 1.0 if self.pump_on[i] else 0.0
            if i in RUNDOWN_PUMPS and not self.turbine_valves_open:
                target = min(target, self.turbine_speed)
            tau = 5.0 if target > self.pump_speed[i] else 20.0
            self.pump_speed[i] += (target - self.pump_speed[i]) * (1 - math.exp(-dt / tau))

        # poisons et graphite
        p = self.n
        self.iodine += dt * (GAMMA_I * p - LAMBDA_IODINE * self.iodine)
        self.xenon += dt * (GAMMA_XE * p + LAMBDA_IODINE * self.iodine - LAMBDA_XE * self.xenon - SIGMA_PHI_NOM * p * self.xenon)
        self.t_graph += dt * (graphite_eq(p) - self.t_graph) / 1800
        self.orm_shape += (rods.orm - self.orm_shape) * (1 - math.exp(-dt / TAU_SHAPE))

        # cinétique + contre-réactions rapides, Euler implicite (forme scalaire fermée)
        flow = self.flow
        rho_slow = self._reactivity(rods)
        a = DT_KIN * LAMBDA_I / (1 + DT_KIN * LAMBDA_I)
        b = DT_KIN * BETA_I / GEN_TIME
        sum_ab = float((a * b).sum())
        for _ in range(max(1, round(dt / DT_KIN))):
            rho = (
                rho_slow["rods"] + rho_slow["graphite"] + rho_slow["xenon"] + self.bias
                + VOID_COEF * self.void + DOPPLER_COEF * (self.t_fuel - T_COOLANT)
            ) * BETA
            denom = 1 - DT_KIN * (rho - BETA) / GEN_TIME - sum_ab
            self.n = (self.n + float((a * self.c).sum())) / denom
            self.c = (self.c + b * self.n) / (1 + DT_KIN * LAMBDA_I)
            pw = self.n * P_NOM
            self.t_fuel += DT_KIN * (pw - H_FUEL * (self.t_fuel - T_COOLANT)) / C_FUEL
            self.void += (steady_void(pw, flow) - self.void) * DT_KIN / TAU_VOID
            if pw > P_DESTROY or self.t_fuel > T_FUEL_DESTROY:
                self.destroyed = True
                break

        # ballons séparateurs : vapeur produite contre vapeur évacuée
        k_out = self.k_steam * (1.0 if self.turbine_valves_open else 0.6)  # BRU-K partiel
        gen = steam_rate(self.power_mw, flow)
        self.pressure += dt * (gen - k_out * self.pressure) / (self.k_steam * TAU_PRESSURE + 1e-9)

        self.t += dt
        self.period = dt / math.log(self.n / n0) if self.n != n0 else math.inf
        self.rho = {k: v for k, v in self._reactivity(rods).items()} | {"bias": self.bias}
        self.rho["total"] = sum(self.rho.values())
