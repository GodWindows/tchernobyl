"""Annonciateurs de la salle de commande, dérivés de l'état (règles d'exploitation de 1986).

Chaque alarme a un identifiant stable : c'est lui qui décide si elle apparaît ou disparaît,
le texte peut changer (valeur de l'ORM, période).
"""
from __future__ import annotations


def evaluate(core: dict | None, rods: dict | None, loops: dict | None, turbine: dict | None) -> list[dict]:
    out: list[dict] = []

    def add(id_: str, level: str, text: str) -> None:
        out.append({"id": id_, "level": level, "text": text})

    if core and core["destroyed"]:
        add("core-destroyed", "danger", "Cœur détruit : emballement de puissance")
    if rods:
        orm = f"{rods['orm']:.1f}".replace(".", ",")
        if rods["orm"] < 15:
            add("orm-critical", "danger", f"Réserve de barres (ORM) à {orm} : arrêt immédiat obligatoire sous 15")
        elif rods["orm"] < 26:
            add("orm-low", "warn", f"Réserve de barres (ORM) à {orm} : accord de l'ingénieur en chef requis sous 26")
        if rods["az5"]:
            add("az5", "warn", "AZ-5 engagé : toutes les barres descendent")
    if core:
        period = core["period_s"]
        if period is not None and 0 < period < 20:
            add("short-period", "danger", f"Période de {period:.1f} s : la puissance monte vite".replace(".", ",", 1))
        if 1 < core["power_mw"] < 700 and not core["destroyed"]:
            add("low-power", "warn", "Puissance sous 700 MW : zone instable (coefficient de vide positif)")
        if core["drum_pressure_mpa"] > 7.5:
            add("drum-pressure", "danger", "Pression des ballons séparateurs élevée")
    if loops and sum(p["on"] for p in loops["pumps"]) == 8:
        add("eight-pumps", "warn", "8 pompes en marche : débit au-dessus du permis, eau proche de l'ébullition")
    if turbine and not turbine["stop_valves_open"]:
        add("turbine-test", "warn", "Vannes d'arrêt du TG-8 fermées : essai en cours")
    return out


def diff(before: dict[str, dict], now: list[dict]) -> tuple[list[dict], list[dict]]:
    """Alarmes apparues et disparues entre deux évaluations (before indexé par id)."""
    ids = {a["id"] for a in now}
    raised = [a for a in now if a["id"] not in before]
    cleared = [a for id_, a in before.items() if id_ not in ids]
    return raised, cleared
