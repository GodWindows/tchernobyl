import { create } from "zustand";
import type { AlarmsState, Clock, CoreState, LoopsState, PlantEvent, RodLayout, RodsState, TurbineState } from "./types";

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
  level: PlantEvent["level"];
}

interface PlantStore {
  connected: boolean;
  clock?: Clock;
  core?: CoreState;
  rods?: RodsState;
  loops?: LoopsState;
  turbine?: TurbineState;
  alarms?: AlarmsState;
  layout?: RodLayout[];
  history: History;
  journal: JournalEntry[];
  setConnected(c: boolean): void;
  onClock(c: Clock): void;
  onCore(c: CoreState): void;
  onRods(r: RodsState): void;
  onLoops(l: LoopsState): void;
  onTurbine(t: TurbineState): void;
  onAlarms(a: AlarmsState): void;
  onEvent(subject: string, e: PlantEvent): void;
}

function simTime(t: number): string {
  const s = Math.floor(START_SECONDS + t);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(Math.floor(s / 3600) % 24)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`;
}

const emptyHistory = (): History => ({ t: [], power: [], orm: [], rho: [] });
let nextId = 1;

export const usePlant = create<PlantStore>((set, get) => ({
  connected: false,
  history: emptyHistory(),
  journal: [],
  setConnected: (connected) => set({ connected }),
  onClock: (clock) => {
    const prev = get().clock;
    if (prev && prev.epoch !== clock.epoch) {
      set({ history: emptyHistory(), core: undefined });
    }
    set({ clock });
  },
  onCore: (core) => {
    const { history: h, rods } = get();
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
  onAlarms: (alarms) => set({ alarms }),
  onEvent: (subject, e) => {
    if (subject === "evt.cps-suz.layout") return set({ layout: e.rods });
    set((s) => ({ journal: [{ id: nextId++, time: simTime(e.t), text: e.text, level: e.level }, ...s.journal].slice(0, 200) }));
  },
}));
