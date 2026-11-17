import { useRef } from "react";
import { send } from "../bus";
import { usePlant } from "../store";

const SPEEDS = [1, 2, 5, 10];

export function AppBar() {
  const clock = usePlant((s) => s.clock);
  const connected = usePlant((s) => s.connected);
  return (
    <header className="appbar">
      <div className="brand">
        <span className="logo" aria-hidden>
          4
        </span>
        <span className="appbar-title">Salle de commande</span>
      </div>
      <div className="segmented" role="group" aria-label="Vitesse de simulation">
        {SPEEDS.map((v) => (
          <button
            key={v}
            className={clock?.speed === v ? "active" : ""}
            aria-pressed={clock?.speed === v}
            onClick={() => send("sim.clock.cmd", { op: "speed", value: v }, `Vitesse ×${v}`)}
          >
            ×{v}
          </button>
        ))}
      </div>
      <div className="clock">
        <span className={`badge ${connected ? "ok" : "danger"}`}>
          <i />
          {connected ? "Bus connecté" : "Bus coupé"}
        </span>
        <span className="clock-time" aria-live="off">
          {clock?.time.slice(0, 8) ?? "--:--:--"}
        </span>
      </div>
    </header>
  );
}

/** Dock flottant : l'action principale (AZ-5) et le pilotage du temps. */
export function Dock() {
  const clock = usePlant((s) => s.clock);
  const rods = usePlant((s) => s.rods);
  const destroyed = usePlant((s) => s.core?.destroyed);
  const dialog = useRef<HTMLDialogElement>(null);
  const paused = clock?.paused;
  return (
    <>
      <nav className="dock" aria-label="Commandes principales">
        <button
          className="icon-btn"
          aria-label={paused ? "Reprendre la simulation" : "Mettre en pause"}
          onClick={() => send("sim.clock.cmd", { op: paused ? "resume" : "pause" }, paused ? "Reprise" : "Pause")}
        >
          {paused ? <PlayIcon /> : <PauseIcon />}
        </button>
        <button
          className="btn btn-primary btn-az5"
          disabled={!rods || rods.az5 || destroyed}
          onClick={() => send("plant.cps-suz.cmd", { op: "az5" }, "AZ-5 appuyé")}
        >
          <span className="az5-dot" aria-hidden />
          Appuyer sur AZ-5
        </button>
        <button className="icon-btn" aria-label="Recommencer à 01:08" onClick={() => dialog.current?.showModal()}>
          <ResetIcon />
        </button>
      </nav>
      <dialog ref={dialog} className="modal" aria-labelledby="reset-title">
        <h2 id="reset-title">Recommencer à 01:08 ?</h2>
        <p>La simulation en cours sera perdue. Le réacteur revient à 200 MW, quinze minutes avant l'essai.</p>
        <div className="row">
          <button className="btn btn-sunken" onClick={() => dialog.current?.close()}>
            Annuler
          </button>
          <button
            className="btn btn-danger"
            onClick={() => {
              dialog.current?.close();
              send("sim.clock.cmd", { op: "reset" }, "Relance demandée");
            }}
          >
            Recommencer
          </button>
        </div>
      </dialog>
    </>
  );
}

const PauseIcon = () => (
  <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden>
    <rect x="5" y="4" width="3.5" height="12" rx="1.5" fill="currentColor" />
    <rect x="11.5" y="4" width="3.5" height="12" rx="1.5" fill="currentColor" />
  </svg>
);
const PlayIcon = () => (
  <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden>
    <path d="M6 4.5v11a1 1 0 0 0 1.5.86l9-5.5a1 1 0 0 0 0-1.72l-9-5.5A1 1 0 0 0 6 4.5z" fill="currentColor" />
  </svg>
);
const ResetIcon = () => (
  <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
    <path d="M4 10a6 6 0 1 0 2-4.5" />
    <path d="M4 3.5V7h3.5" />
  </svg>
);
