import { usePlant } from "../store";
import type { Group } from "../types";

export type Selection = { kind: "group"; group: Group } | { kind: "rod"; id: number };

const ROD_LEN = 7;

/** Teinte d'une barre : gris clair retirée, noire entièrement insérée. */
function shade(z: number): string {
  const k = Math.min(Math.max(z / ROD_LEN, 0), 1);
  const c = Math.round(214 - (214 - 17) * k);
  return `rgb(${c},${c},${c})`;
}

export function CoreMap({ selection, onSelect }: { selection: Selection; onSelect: (s: Selection) => void }) {
  const layout = usePlant((s) => s.layout);
  const rods = usePlant((s) => s.rods);

  const isSelected = (id: number, group: Group) =>
    selection.kind === "group" ? selection.group === group : selection.id === id;

  return (
    <section className="card">
      <h2 className="card-title">Carte du cœur</h2>
      <p className="muted">
        Les 211 barres de contrôle vues du dessus. Plus une barre est foncée, plus elle est enfoncée. Touchez une barre pour la
        choisir.
      </p>
      {!layout || !rods ? (
        <p className="empty">En attente du service des barres…</p>
      ) : (
        <svg className="core-map" viewBox="-10 -10 20 20" role="img" aria-label="Positions des 211 barres de contrôle">
          <circle cx="0" cy="0" r="9.7" className="core-bg" />
          {layout.map((r, i) => {
            const z = rods.z[i] ?? 0;
            const sel = isSelected(r.id, r.group);
            return (
              <g key={r.id} onClick={() => onSelect({ kind: "rod", id: r.id })} className="rod">
                <title>{`Barre ${r.id} · ${r.group} · ${z.toFixed(2).replace(".", ",")} m`}</title>
                <circle cx={r.x} cy={r.y} r={0.4} fill={shade(z)} />
                {sel && <circle cx={r.x} cy={r.y} r={0.48} className="rod-ring" />}
                {r.group === "USP" && <circle cx={r.x} cy={r.y} r={0.12} fill="#fff" />}
              </g>
            );
          })}
        </svg>
      )}
      <div className="legend">
        <span>
          <i style={{ background: shade(0) }} /> retirée
        </span>
        <span>
          <i style={{ background: shade(3.5) }} /> mi-course
        </span>
        <span>
          <i style={{ background: shade(7) }} /> insérée
        </span>
        <span>
          <i className="ring" /> sélection
        </span>
        <span>
          <i className="usp" /> entre par le bas (USP)
        </span>
      </div>
    </section>
  );
}
