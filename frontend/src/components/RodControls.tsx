import { useState } from "react";
import { send } from "../bus";
import { num } from "../format";
import { usePlant } from "../store";
import type { Group, RegulatorMode } from "../types";
import type { Selection } from "./CoreMap";

const GROUPS: { id: Group; label: string; help: string }[] = [
  { id: "RR", label: "Manuelles", help: "139 barres manœuvrées par l'opérateur (RR)." },
  { id: "AR", label: "Auto globales", help: "12 barres du régulateur automatique AR, qui tient la puissance de consigne." },
  { id: "LAR", label: "Auto locales", help: "12 barres du régulateur local LAR, autre mode de régulation." },
  { id: "USP", label: "Courtes", help: "24 barres raccourcies qui entrent par le bas du cœur (USP)." },
  { id: "AZ", label: "Urgence", help: "24 barres d'arrêt d'urgence (AZ). Elles restent en haut en marche normale." },
];

const MODES: { id: RegulatorMode; label: string }[] = [
  { id: "AR", label: "AR" },
  { id: "LAR", label: "LAR" },
  { id: "off", label: "Coupé" },
];

export function RodControls({ selection, onSelect }: { selection: Selection; onSelect: (s: Selection) => void }) {
  const rods = usePlant((s) => s.rods);
  const destroyed = usePlant((s) => s.core?.destroyed);
  const [target, setTarget] = useState(7);
  const [count, setCount] = useState(10);
  const [setpoint, setSetpoint] = useState("200");
  const locked = !rods || rods.az5 || !!destroyed;

  const indices =
    rods?.groups.flatMap((g, i) => ((selection.kind === "group" ? g === selection.group : i === selection.id - 1) ? [i] : [])) ??
    [];
  const meanZ = indices.length && rods ? indices.reduce((s, i) => s + rods.z[i], 0) / indices.length : undefined;
  const name = selection.kind === "group" ? GROUPS.find((g) => g.id === selection.group)!.label.toLowerCase() : `barre ${selection.id}`;

  const move = () => {
    const who = selection.kind === "group" ? `${count ? `${count} barres` : "Groupe"} ${selection.group}` : `Barre ${selection.id}`;
    const label = `${who} vers ${num(target, 1)} m`;
    const cmd =
      selection.kind === "group"
        ? { op: "move_group", group: selection.group, target, count }
        : { op: "move_rod", id: selection.id, target };
    send("plant.cps-suz.cmd", cmd, label);
  };

  return (
    <section className="card">
      <h2 className="card-title">Barres de contrôle</h2>

      <div className="chips" role="group" aria-label="Choisir un groupe de barres">
        {GROUPS.map((g) => (
          <button
            key={g.id}
            className={`chip ${selection.kind === "group" && selection.group === g.id ? "active" : ""}`}
            onClick={() => onSelect({ kind: "group", group: g.id })}
          >
            {g.label}
          </button>
        ))}
        {selection.kind === "rod" && <span className="chip active">Barre {selection.id}</span>}
      </div>

      <p className="muted">
        {selection.kind === "group"
          ? GROUPS.find((g) => g.id === selection.group)!.help
          : `Groupe ${rods?.groups[selection.id - 1] ?? "?"}. Touchez une autre barre sur la carte pour changer.`}
      </p>

      <div className="stat-line">
        <span>Enfoncement actuel ({name})</span>
        <strong>{meanZ === undefined ? "—" : `${num(meanZ, 2)} m`}</strong>
      </div>

      <label className="field-label" htmlFor="target">
        Position voulue : <strong>{num(target, 1)} m</strong> sur 7 m (0 = retirée, 7 = enfoncée)
      </label>
      <input
        id="target"
        type="range"
        min={0}
        max={7}
        step={0.1}
        value={target}
        onChange={(e) => setTarget(Number(e.target.value))}
        disabled={locked}
      />
      {selection.kind === "group" && (
        <>
          <p className="field-label">Combien de barres à la fois</p>
          <div className="chips" role="group" aria-label="Nombre de barres à déplacer">
            {[5, 10, 20, 0].map((n) => (
              <button key={n} className={`chip ${count === n ? "active" : ""}`} aria-pressed={count === n} onClick={() => setCount(n)}>
                {n ? n : "Tout le groupe"}
              </button>
            ))}
          </div>
          <p className="muted small">
            Chaque barre qui descend chasse d'abord de l'eau sous elle et ajoute de la réactivité pendant quelques secondes. En
            enfoncer beaucoup d'un coup produit le même effet qu'un AZ-5. Procédez par petits paquets.
          </p>
        </>
      )}
      <div className="row">
        <button className="btn btn-sunken" onClick={move} disabled={locked}>
          Déplacer
        </button>
        <button className="btn btn-sunken" onClick={() => send("plant.cps-suz.cmd", { op: "stop" }, "Arrêt des barres")} disabled={locked}>
          Arrêter les barres
        </button>
      </div>
      <p className="muted small">Les barres avancent à 0,4 m/s : une course complète prend 18 s.</p>

      <h3 className="section-label">Régulateur automatique</h3>
      <p className="muted">
        Il bouge seul ses barres pour tenir la consigne. Quand ses barres arrivent en haut, il ne peut plus compenser le xénon.
      </p>
      <div className="segmented segmented-inline" role="group" aria-label="Mode du régulateur">
        {MODES.map((m) => (
          <button
            key={m.id}
            className={rods?.regulator.mode === m.id ? "active" : ""}
            aria-pressed={rods?.regulator.mode === m.id}
            disabled={locked}
            onClick={() => send("plant.cps-suz.cmd", { op: "regulator", mode: m.id }, `Régulateur : ${m.label}`)}
          >
            {m.label}
          </button>
        ))}
      </div>
      <label className="field-label" htmlFor="setpoint">
        Consigne de puissance (MW)
      </label>
      <div className="row">
        <input id="setpoint" className="field" inputMode="numeric" value={setpoint} onChange={(e) => setSetpoint(e.target.value)} />
        <button
          className="btn btn-sunken"
          disabled={locked || !rods || rods.regulator.mode === "off"}
          onClick={() =>
            send(
              "plant.cps-suz.cmd",
              { op: "regulator", mode: rods!.regulator.mode, setpoint_mw: Number(setpoint) },
              `Consigne ${setpoint} MW`,
            )
          }
        >
          Appliquer
        </button>
      </div>
    </section>
  );
}
