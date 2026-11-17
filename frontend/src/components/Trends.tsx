import { useEffect, useRef } from "react";
import uPlot from "uplot";
import "uplot/dist/uPlot.min.css";
import { hhmm, num } from "../format";
import { usePlant, type History } from "../store";

interface ChartDef {
  key: Exclude<keyof History, "t">;
  title: string;
  unit: string;
  log?: boolean;
  color: string;
}

const CHARTS: ChartDef[] = [
  { key: "power", title: "Puissance thermique", unit: "MW", log: true, color: "#111111" },
  { key: "orm", title: "Réserve de barres (ORM)", unit: "barres", color: "#4e5fcc" },
  { key: "rho", title: "Réactivité totale", unit: "$", color: "#d9473d" },
];

function Chart({ def }: { def: ChartDef }) {
  const box = useRef<HTMLDivElement>(null);
  const plot = useRef<uPlot | null>(null);
  const history = usePlant((s) => s.history);

  useEffect(() => {
    const el = box.current!;
    const opts: uPlot.Options = {
      width: el.clientWidth,
      height: 160,
      legend: { show: false },
      cursor: { drag: { x: false, y: false } },
      scales: { x: { time: false }, y: def.log ? { distr: 3 } : {} },
      axes: [
        { values: (_u, ticks) => ticks.map((t) => hhmm(t).slice(0, 5)), stroke: "#666", grid: { stroke: "#efefef" }, font: "11px Inter" },
        { values: (_u, ticks) => ticks.map((t) => num(t, def.key === "rho" ? 2 : 0)), stroke: "#666", grid: { stroke: "#efefef" }, font: "11px Inter", size: 56 },
      ],
      series: [{}, { stroke: def.color, width: 2, points: { show: false } }],
    };
    plot.current = new uPlot(opts, [[], []], el);
    const ro = new ResizeObserver(() => plot.current?.setSize({ width: el.clientWidth, height: 160 }));
    ro.observe(el);
    return () => {
      ro.disconnect();
      plot.current?.destroy();
    };
  }, [def]);

  useEffect(() => {
    plot.current?.setData([history.t, history[def.key]]);
  }, [history, def.key]);

  const last = history[def.key].at(-1);
  return (
    <div className="trend">
      <div className="stat-line">
        <span>{def.title}</span>
        <strong>
          {last === undefined ? "—" : num(last, def.key === "rho" ? 3 : def.key === "orm" ? 1 : 0)} {def.unit}
        </strong>
      </div>
      <div ref={box} className="trend-plot" />
    </div>
  );
}

export function Trends() {
  return (
    <section className="card">
      <h2 className="card-title">Courbes de tendance</h2>
      <p className="muted">La puissance est en échelle logarithmique : chaque graduation est dix fois la précédente.</p>
      {CHARTS.map((d) => (
        <Chart key={d.key} def={d} />
      ))}
    </section>
  );
}
