import type { CoreState, LoopsState, RodsState, TurbineState } from "./types";

export interface Alarm {
  level: "danger" | "warn";
  text: string;
}

/** Annonciateurs dérivés de l'état (règles d'exploitation de 1986). */
export function alarms(core?: CoreState, rods?: RodsState, loops?: LoopsState, turbine?: TurbineState): Alarm[] {
  const out: Alarm[] = [];
  if (core?.destroyed) out.push({ level: "danger", text: "Cœur détruit : emballement de puissance" });
  if (rods) {
    if (rods.orm < 15) out.push({ level: "danger", text: `Réserve de barres (ORM) à ${rods.orm.toFixed(1)} : arrêt immédiat obligatoire sous 15` });
    else if (rods.orm < 26) out.push({ level: "warn", text: `Réserve de barres (ORM) à ${rods.orm.toFixed(1)} : accord de l'ingénieur en chef requis sous 26` });
    if (rods.az5) out.push({ level: "warn", text: "AZ-5 engagé : toutes les barres descendent" });
  }
  if (core) {
    if (core.period_s !== null && core.period_s > 0 && core.period_s < 20)
      out.push({ level: "danger", text: `Période de ${core.period_s.toFixed(1)} s : la puissance monte vite` });
    if (core.power_mw < 700 && !core.destroyed && core.power_mw > 1)
      out.push({ level: "warn", text: "Puissance sous 700 MW : zone instable (coefficient de vide positif)" });
    if (core.drum_pressure_mpa > 7.5) out.push({ level: "danger", text: "Pression des ballons séparateurs élevée" });
  }
  if (loops && loops.pumps.filter((p) => p.on).length === 8)
    out.push({ level: "warn", text: "8 pompes en marche : débit au-dessus du permis, eau proche de l'ébullition" });
  if (turbine && !turbine.stop_valves_open) out.push({ level: "warn", text: "Vannes d'arrêt du TG-8 fermées : essai en cours" });
  return out;
}
