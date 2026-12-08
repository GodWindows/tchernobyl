// Contrats des messages NATS (miroir de services/*). Voir README, section « Sujets ».

export interface Clock {
  epoch: number;
  t: number;
  dt: number;
  time: string; // "01:08:00.0"
  speed: number;
  paused: boolean;
  running: boolean;
}

export interface CoreState {
  epoch: number;
  t: number;
  power_mw: number;
  period_s: number | null;
  reactivity: Record<"rods" | "void" | "doppler" | "graphite" | "xenon" | "bias" | "total", number>;
  void_fraction: number;
  fuel_temp_c: number;
  graphite_temp_c: number;
  coolant_temp_c: number;
  xenon_rel: number;
  iodine_rel: number;
  orm_shape: number;
  drum_pressure_mpa: number;
  destroyed: boolean;
}

export type Group = "RR" | "AR" | "LAR" | "USP" | "AZ";
export type RegulatorMode = "AR" | "LAR" | "off";

export interface RodsState {
  epoch: number;
  t: number;
  z: number[];
  groups: Group[];
  orm: number;
  regulator: { mode: RegulatorMode; setpoint_mw: number };
  az5: boolean;
  moving: number;
}

export interface RodLayout {
  id: number;
  group: Group;
  x: number;
  y: number;
}

export interface Pump {
  id: number;
  loop: "gauche" | "droite";
  on: boolean;
  speed: number;
  flow_m3h: number;
  supply: string;
}

export interface LoopsState {
  epoch: number;
  t: number;
  flow_m3h: number;
  pumps: Pump[];
}

export interface TurbineState {
  epoch: number;
  t: number;
  stop_valves_open: boolean;
  speed_rpm: number;
}

export interface Alarm {
  id: string;
  level: "danger" | "warn";
  text: string;
}

export interface AlarmsState {
  epoch: number;
  t: number;
  active: Alarm[];
}

/** Événement du flux PLANT_EVENTS (sujets evt.<service>.<fait>). */
export interface PlantEvent {
  epoch: number;
  t: number;
  level: "info" | "ok" | "warn" | "danger";
  text: string;
  rods?: RodLayout[]; // evt.cps-suz.layout seulement
}
