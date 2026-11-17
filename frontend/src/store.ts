import { create } from "zustand";
import type { Clock, CoreState, LoopsState, RodLayout, RodsState, TurbineState } from "./types";

const MAX_POINTS = 12_000;
export const START_SECONDS = 1 * 3600 + 8 * 60; // 01:08:00

export interface History {
  t: number[]; // secondes depuis minuit
  power: number[];
  orm: number[];
  rho: number[];
}

export interface JournalEntry {
  id: number;
  time: string;
  text: string;
  level: "info" | "ok" | "danger";
}

interface PlantStore {
  connected: boolean;
  clock?: Clock;
  core?: CoreState;
  rods?: RodsState;
  loops?: LoopsState;
  turbine?: TurbineState;
  layout?: RodLayout[];
  history: History;
  journal: JournalEntry[];
  setConnected(c: boolean): void;
  setLayout(l: RodLayout[]): void;
  onClock(c: Clock): void;
  onCore(c: CoreState): void;
  onRods(r: RodsState): void;
  onLoops(l: LoopsState): void;
  onTurbine(t: TurbineState): void;
  log(text: string, level?: JournalEntry["level"]): void;
}

const emptyHistory = (): History => ({ t: [], power: [], orm: [], rho: [] });
let nextId = 1;

export const usePlant = create<PlantStore>((set, get) => ({
  connected: false,
  history: emptyHistory(),
  journal: [],
  setConnected: (connected) => set({ connected }),
  setLayout: (layout) => set({ layout }),
  onClock: (clock) => {
    const prev = get().clock;
    if (prev && prev.epoch !== clock.epoch) {
      set({ history: emptyHistory(), core: undefined });
      get().log("Simulation relancée à 01:08:00");
    }
    set({ clock });
  },
  onCore: (core) => {
    const { history: h, rods, core: prev } = get();
    if (core.destroyed && !prev?.destroyed) get().log("Destruction du cœur", "danger");
    const last = h.t.length ? h.t[h.t.length - 1] : -Infinity;
    const t = START_SECONDS + core.t;
    if (t > last && rods) {
      const cut = h.t.length >= MAX_POINTS ? 1 : 0;
      set({
        history: {
          t: [...h.t.slice(cut), t],
          power: [...h.power.slice(cut), Math.max(core.power_mw, 0.1)],
          orm: [...h.orm.slice(cut), rods.orm],
          rho: [...h.rho.slice(cut), core.reactivity.total],
        },
      });
    }
    set({ core });
  },
  onRods: (rods) => set({ rods }),
  onLoops: (loops) => set({ loops }),
  onTurbine: (turbine) => set({ turbine }),
  log: (text, level = "info") =>
    set((s) => ({
      journal: [{ id: nextId++, time: s.clock?.time.slice(0, 8) ?? "--:--:--", text, level }, ...s.journal].slice(0, 200),
    })),
}));
