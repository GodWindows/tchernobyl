"""Service reactor-core : neutronique + horloge de simulation.

En attendant les services dédiés, il porte aussi l'horloge (sim.clock), les boucles
de circulation (plant.mcp-loops) et la turbine TG-8 (plant.turbine). Les sujets sont
déjà ceux de la cible : brancher plus tard un vrai service mcp-loops ne change rien
pour l'interface.

Sujets
  publie   sim.clock, plant.reactor-core.state, plant.mcp-loops.state, plant.turbine.state
  écoute   plant.cps-suz.state (positions des barres)
  répond   sim.clock.cmd, plant.mcp-loops.cmd, plant.turbine.cmd
"""
from __future__ import annotations

import asyncio
import json
import logging
import math
import os
import signal
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread

import nats
import numpy as np

from .physics import BETA, N_PUMPS, PUMP_FLOW, RUNDOWN_PUMPS, Plant, Rods, T_COOLANT

NATS_URL = os.getenv("NATS_URL", "nats://localhost:4222")
HEALTH_PORT = int(os.getenv("HEALTH_PORT", "8081"))
TICK = 0.1  # s réelles entre deux pas
START_SECONDS = 1 * 3600 + 8 * 60  # 01:08:00
SPEEDS = (1, 2, 5, 10)

log = logging.getLogger("reactor-core")


class Sim:
    def __init__(self) -> None:
        self.epoch = 0
        self.speed = 1
        self.paused = False
        self.reset()

    def reset(self) -> None:
        self.epoch += 1
        self.plant = Plant.at_0108()
        self.rods: Rods | None = None

    def clock_msg(self, dt: float) -> dict:
        s = START_SECONDS + self.plant.t
        return {
            "epoch": self.epoch,
            "t": round(self.plant.t, 3),
            "dt": dt,
            "time": f"{int(s // 3600) % 24:02d}:{int(s // 60) % 60:02d}:{s % 60:04.1f}",
            "speed": self.speed,
            "paused": self.paused,
            "running": self.rods is not None and not self.plant.destroyed,
        }

    def core_msg(self) -> dict:
        p = self.plant
        return {
            "epoch": self.epoch,
            "t": round(p.t, 3),
            "power_mw": round(p.power_mw, 2),
            "period_s": None if math.isinf(p.period) or abs(p.period) > 1e4 else round(p.period, 2),
            "reactivity": {k: round(v, 4) for k, v in p.rho.items()},
            "reactivity_beta": BETA,
            "void_fraction": round(p.void, 4),
            "fuel_temp_c": round(p.t_fuel - 273.15, 1),
            "graphite_temp_c": round(p.t_graph - 273.15, 1),
            "coolant_temp_c": round(T_COOLANT - 273.15, 1),
            "xenon_rel": round(p.xenon / 704.0, 4),
            "iodine_rel": round(p.iodine / 2125.0, 4),
            "orm_shape": round(p.orm_shape, 2),
            "drum_pressure_mpa": round(p.pressure, 3),
            "destroyed": p.destroyed,
        }

    def loops_msg(self) -> dict:
        p = self.plant
        pumps = [
            {
                "id": i + 1,
                "loop": "gauche" if i < 4 else "droite",
                "on": bool(p.pump_on[i]),
                "speed": round(float(p.pump_speed[i]), 4),
                "flow_m3h": round(float(p.pump_speed[i]) * PUMP_FLOW * 3600 / 750, 0),
                "supply": "TG-8" if i in RUNDOWN_PUMPS else "réseau",
            }
            for i in range(N_PUMPS)
        ]
        return {"epoch": self.epoch, "t": round(p.t, 3), "flow_m3h": round(p.flow * 3600 / 750, 0), "pumps": pumps}

    def turbine_msg(self) -> dict:
        p = self.plant
        return {
            "epoch": self.epoch,
            "t": round(p.t, 3),
            "stop_valves_open": p.turbine_valves_open,
            "speed_rpm": round(3000 * p.turbine_speed, 0),
        }


def ok(**extra) -> bytes:
    return json.dumps({"ok": True, **extra}).encode()


def err(message: str) -> bytes:
    return json.dumps({"ok": False, "error": message}).encode()


async def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(levelname)s %(message)s")
    sim = Sim()
    nc = await nats.connect(NATS_URL, name="reactor-core", max_reconnect_attempts=-1)
    start_health(lambda: nc.is_connected)
    log.info("connecté à %s", NATS_URL)

    async def on_rods(msg):
        data = json.loads(msg.data)
        if data.get("epoch") != sim.epoch:
            return  # état d'une simulation précédente
        z = np.asarray(data["z"], dtype=float)
        tip = np.asarray([g != "USP" for g in data["groups"]])
        sim.rods = Rods(z, tip, float(data["orm"]))

    async def on_clock_cmd(msg):
        cmd = json.loads(msg.data)
        op = cmd.get("op")
        if op == "pause":
            sim.paused = True
        elif op == "resume":
            sim.paused = False
        elif op == "speed":
            if cmd.get("value") not in SPEEDS:
                return await msg.respond(err(f"vitesse attendue parmi {SPEEDS}"))
            sim.speed = cmd["value"]
        elif op == "reset":
            sim.reset()
        else:
            return await msg.respond(err(f"opération inconnue : {op}"))
        log.info("sim.clock.cmd %s", cmd)
        await msg.respond(ok())

    async def on_loops_cmd(msg):
        cmd = json.loads(msg.data)
        op, pump = cmd.get("op"), cmd.get("pump")
        if op not in ("start_pump", "stop_pump") or pump not in range(1, N_PUMPS + 1):
            return await msg.respond(err("attendu : op start_pump|stop_pump, pump 1..8"))
        if sim.plant.destroyed:
            return await msg.respond(err("tranche détruite"))
        sim.plant.set_pump(pump - 1, op == "start_pump")
        log.info("plant.mcp-loops.cmd %s", cmd)
        await msg.respond(ok())

    async def on_turbine_cmd(msg):
        cmd = json.loads(msg.data)
        if cmd.get("op") != "close_stop_valves":
            return await msg.respond(err("attendu : op close_stop_valves"))
        if not sim.plant.turbine_valves_open:
            return await msg.respond(err("vannes d'arrêt déjà fermées"))
        sim.plant.close_turbine_valves()
        log.info("plant.turbine.cmd %s", cmd)
        await msg.respond(ok())

    await nc.subscribe("plant.cps-suz.state", cb=on_rods)
    await nc.subscribe("sim.clock.cmd", cb=on_clock_cmd)
    await nc.subscribe("plant.mcp-loops.cmd", cb=on_loops_cmd)
    await nc.subscribe("plant.turbine.cmd", cb=on_turbine_cmd)

    stop = asyncio.Event()
    loop = asyncio.get_running_loop()
    for s in (signal.SIGINT, signal.SIGTERM):
        loop.add_signal_handler(s, stop.set)

    while not stop.is_set():
        started = loop.time()
        clock = sim.clock_msg(0.0)
        dt = TICK * sim.speed if clock["running"] and not sim.paused else 0.0
        if dt:
            was_destroyed = sim.plant.destroyed
            sim.plant.step(dt, sim.rods)
            if sim.plant.destroyed and not was_destroyed:
                log.warning("destruction du cœur à t=%.1f s", sim.plant.t)
        clock = sim.clock_msg(dt)
        await nc.publish("sim.clock", json.dumps(clock).encode())
        if sim.plant.rho:
            await nc.publish("plant.reactor-core.state", json.dumps(sim.core_msg()).encode())
        await nc.publish("plant.mcp-loops.state", json.dumps(sim.loops_msg()).encode())
        await nc.publish("plant.turbine.state", json.dumps(sim.turbine_msg()).encode())
        try:
            await asyncio.wait_for(stop.wait(), max(0.0, TICK - (loop.time() - started)))
        except asyncio.TimeoutError:
            pass

    await nc.drain()


def start_health(is_ready) -> None:
    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            healthy = self.path == "/healthz" or (self.path == "/readyz" and is_ready())
            self.send_response(200 if healthy else 503)
            self.end_headers()

        def log_message(self, *args):
            pass

    Thread(target=ThreadingHTTPServer(("", HEALTH_PORT), Handler).serve_forever, daemon=True).start()


if __name__ == "__main__":
    asyncio.run(main())
