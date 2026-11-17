import { alarms } from "../alarms";
import { send } from "../bus";
import { num, signed } from "../format";
import { START_SECONDS, usePlant } from "../store";
import type { CoreState } from "../types";

export function Hero() {
  const core = usePlant((s) => s.core);
  const rods = usePlant((s) => s.rods);
  const time = usePlant((s) => s.clock?.time.slice(0, 8));
  let first = "Tranche 4, 26 avril 1986.";
  let rest = "Le réacteur tient à 200 MW, mais la réserve de barres fond avec le xénon.";
  if (core?.destroyed) {
    first = `Le réacteur a explosé à ${time}.`;
    rest = "Relancez la simulation pour essayer autrement.";
  } else if (rods?.az5 && core && core.power_mw < 5) {
    first = "Réacteur arrêté sans dommage.";
    rest = "Vous avez évité l'accident.";
  } else if (rods && rods.orm < 15) {
    rest = "La réserve de barres est sous le seuil d'arrêt obligatoire.";
  }
  return (
    <h1 className="display">
      {first} <span>{rest}</span>
    </h1>
  );
}

export function KeyFigures() {
  const core = usePlant((s) => s.core);
  const rods = usePlant((s) => s.rods);
  const ormSafe = rods ? rods.orm >= 26 : true;
  return (
    <div className="figures">
      <section className="mesh mesh-violet">
        <p className="mesh-label">Puissance thermique</p>
        <p className="figure">
          {core ? num(core.power_mw, 0) : "—"} <small>MW</small>
        </p>
        <p className="mesh-context">
          {core?.period_s ? `Période ${num(core.period_s, 1)} s` : "Puissance stable"} · nominale 3 200 MW
        </p>
      </section>
      <section className={`mesh ${ormSafe ? "mesh-blue" : "mesh-coral"}`}>
        <p className="mesh-label">Réserve de barres (ORM)</p>
        <p className="figure">
          {rods ? num(rods.orm, 1) : "—"} <small>barres</small>
        </p>
        <p className="mesh-context">Minimum 26 sans accord, arrêt obligatoire sous 15</p>
      </section>
    </div>
  );
}

export function Alarms() {
  const list = usePlant((s) => alarms(s.core, s.rods, s.loops, s.turbine));
  return (
    <section className="card">
      <h2 className="card-title">Alarmes</h2>
      {list.length === 0 ? (
        <p className="empty">Aucune alarme.</p>
      ) : (
        <ul className="list" aria-live="polite">
          {list.map((a) => (
            <li key={a.text}>
              <span className={`dot ${a.level}`} aria-hidden />
              {a.text}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const RHO_LABELS: [keyof CoreState["reactivity"], string][] = [
  ["rods", "Barres"],
  ["void", "Vide (vapeur)"],
  ["doppler", "Doppler (combustible)"],
  ["graphite", "Graphite"],
  ["xenon", "Xénon"],
  ["total", "Total"],
];

export function Reactivity() {
  const core = usePlant((s) => s.core);
  return (
    <section className="card">
      <h2 className="card-title">Réactivité</h2>
      <p className="muted">
        Écart au point d'équilibre, en dollars. Au-dessus de +1 $, la réaction s'emballe en une fraction de seconde. Les valeurs sont
        comptées depuis 01:08.
      </p>
      <ul className="list">
        {RHO_LABELS.map(([k, label]) => {
          const v = core ? core.reactivity[k] - (k === "total" ? 0 : baseline(k)) : undefined;
          return (
            <li key={k} className={k === "total" ? "strong" : ""}>
              <span className="grow">{label}</span>
              <span className="bar" aria-hidden>
                {v !== undefined && (
                  <i
                    className={v > 0 ? "pos" : "neg"}
                    style={{ width: `${Math.min(Math.abs(v) * 50, 50)}%`, [v > 0 ? "left" : "right"]: "50%" }}
                  />
                )}
              </span>
              <strong className="num">{signed(v, 3)} $</strong>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

// Valeur de chaque terme à 01:08, mémorisée au premier message de chaque simulation.
let base: { epoch: number; rho: Record<string, number> } | undefined;
function baseline(k: string): number {
  const core = usePlant.getState().core!;
  if (!base || base.epoch !== core.epoch) base = { epoch: core.epoch, rho: { ...core.reactivity } };
  return base.rho[k] ?? 0;
}

export function Thermal() {
  const core = usePlant((s) => s.core);
  const loops = usePlant((s) => s.loops);
  const rows: [string, string][] = core
    ? [
        ["Vapeur dans les canaux", `${num(core.void_fraction * 100, 1)} %`],
        ["Combustible", `${num(core.fuel_temp_c, 0)} °C`],
        ["Graphite", `${num(core.graphite_temp_c, 0)} °C`],
        ["Eau à l'entrée du cœur", `${num(core.coolant_temp_c, 0)} °C`],
        ["Pression des ballons séparateurs", `${num(core.drum_pressure_mpa, 2)} MPa`],
        ["Débit de refroidissement", loops ? `${num(loops.flow_m3h, 0)} m³/h` : "—"],
        ["Xénon (1 = équilibre à pleine puissance)", num(core.xenon_rel, 3)],
        ["Iode", num(core.iodine_rel, 3)],
      ]
    : [];
  return (
    <section className="card">
      <h2 className="card-title">Températures et pressions</h2>
      {!core ? (
        <p className="empty">En attente du cœur…</p>
      ) : (
        <ul className="list">
          {rows.map(([k, v]) => (
            <li key={k}>
              <span className="grow">{k}</span>
              <strong className="num">{v}</strong>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function Pumps() {
  const loops = usePlant((s) => s.loops);
  const destroyed = usePlant((s) => s.core?.destroyed);
  return (
    <section className="card">
      <h2 className="card-title">Pompes de circulation</h2>
      <p className="muted">Deux boucles de quatre pompes. Moins de débit, c'est plus de vapeur dans le cœur, donc plus de puissance.</p>
      <ul className="list">
        {loops?.pumps.map((p) => (
          <li key={p.id}>
            <span className={`dot ${p.on ? "ok" : "off"}`} aria-hidden />
            <span className="grow">
              Pompe {p.id} <span className="muted">· boucle {p.loop} · {p.supply}</span>
              <br />
              <span className="num muted">
                {num(p.speed * 100, 0)} % · {num(p.flow_m3h, 0)} m³/h
              </span>
            </span>
            <button
              className={`btn btn-sunken btn-small ${p.on ? "text-danger" : ""}`}
              disabled={destroyed}
              onClick={() =>
                send("plant.mcp-loops.cmd", { op: p.on ? "stop_pump" : "start_pump", pump: p.id }, `${p.on ? "Arrêt" : "Démarrage"} pompe ${p.id}`)
              }
            >
              {p.on ? "Arrêter" : "Démarrer"}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function Turbine() {
  const turbine = usePlant((s) => s.turbine);
  const destroyed = usePlant((s) => s.core?.destroyed);
  return (
    <section className="card">
      <h2 className="card-title">Turbine TG-8 et essai</h2>
      <p className="muted">
        L'essai consiste à fermer l'arrivée de vapeur : la turbine ralentit et doit alimenter quatre pompes pendant ce temps.
      </p>
      <ul className="list">
        <li>
          <span className="grow">Vitesse</span>
          <strong className="num">{turbine ? `${num(turbine.speed_rpm, 0)} tr/min` : "—"}</strong>
        </li>
        <li>
          <span className="grow">Vannes d'arrêt</span>
          <span className="badge">
            <i className={turbine?.stop_valves_open ? "ok" : "warn"} />
            {turbine ? (turbine.stop_valves_open ? "Ouvertes" : "Fermées") : "—"}
          </span>
        </li>
      </ul>
      <button
        className="btn btn-sunken btn-block"
        disabled={!turbine?.stop_valves_open || destroyed}
        onClick={() => send("plant.turbine.cmd", { op: "close_stop_valves" }, "Vannes d'arrêt du TG-8 fermées, essai lancé")}
      >
        Lancer l'essai
      </button>
    </section>
  );
}

const TIMELINE: [string, string][] = [
  ["01:03", "Démarrage de la 7ᵉ pompe, puis de la 8ᵉ à 01:07"],
  ["01:19", "Les opérateurs retirent des barres manuelles pour garder la puissance"],
  ["01:22:30", "Le calculateur SKALA imprime une ORM d'environ 8 barres"],
  ["01:23:04", "Fermeture des vannes d'arrêt du TG-8 : début de l'essai"],
  ["01:23:40", "Appui sur AZ-5"],
  ["01:23:44", "Pic de puissance et destruction du réacteur"],
];

export function Timeline() {
  const t = usePlant((s) => (s.clock ? START_SECONDS + s.clock.t : START_SECONDS));
  const toSec = (hms: string) => hms.split(":").reduce((acc, v, i) => acc + Number(v) * [3600, 60, 1][i], 0);
  return (
    <section className="card">
      <h2 className="card-title">Ce qui s'est passé cette nuit-là</h2>
      <p className="muted">Rejouez cette séquence, ou faites autrement : annulez l'essai, renfoncez les barres lentement.</p>
      <ul className="list">
        {TIMELINE.map(([h, text]) => (
          <li key={h} className={toSec(h) <= t ? "" : "future"}>
            <strong className="num time">{h}</strong>
            <span className="grow">{text}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function Journal() {
  const journal = usePlant((s) => s.journal);
  return (
    <section className="card">
      <h2 className="card-title">Journal de quart</h2>
      {journal.length === 0 ? (
        <p className="empty">Vos commandes apparaîtront ici.</p>
      ) : (
        <ul className="list journal">
          {journal.map((e) => (
            <li key={e.id}>
              <span className={`dot ${e.level}`} aria-hidden />
              <strong className="num time">{e.time}</strong>
              <span className="grow">{e.text}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
