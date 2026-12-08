"""Service alarms : les annonciateurs de la salle de commande.

Réagit aux états publiés par les autres services, réévalue les règles à chaque top d'horloge
et émet un événement à chaque alarme qui apparaît ou disparaît.

Sujets
  écoute   sim.clock, plant.reactor-core.state, plant.cps-suz.state, plant.mcp-loops.state, plant.turbine.state
  publie   plant.alarms.state (alarmes actives, à chaque top)
  émet     evt.alarms.raised, evt.alarms.cleared
"""
from __future__ import annotations

import asyncio
import json
import logging
import os
import signal
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread

import nats
from nats.js.api import StorageType, StreamConfig

from .rules import diff, evaluate

NATS_URL = os.getenv("NATS_URL", "nats://localhost:4222")
HEALTH_PORT = int(os.getenv("HEALTH_PORT", "8083"))
STATES = {
    "plant.reactor-core.state": "core",
    "plant.cps-suz.state": "rods",
    "plant.mcp-loops.state": "loops",
    "plant.turbine.state": "turbine",
}

# Flux JetStream des événements (déclaré à l'identique par chaque service, idempotent).
EVENTS_STREAM = StreamConfig(
    name="PLANT_EVENTS", subjects=["evt.>"], storage=StorageType.MEMORY, max_msgs_per_subject=200
)

log = logging.getLogger("alarms")


async def ensure_stream(nc) -> None:
    try:
        await nc.jetstream().add_stream(EVENTS_STREAM)
    except Exception as e:  # les événements circulent quand même, sans historique
        log.warning("flux %s indisponible : %s", EVENTS_STREAM.name, e)


async def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(levelname)s %(message)s")
    # Le flux est en mémoire : NATS redémarré, il faut le redéclarer.
    async def reconnected():
        asyncio.create_task(ensure_stream(nc))

    nc = await nats.connect(NATS_URL, name="alarms", max_reconnect_attempts=-1, reconnected_cb=reconnected)
    start_health(lambda: nc.is_connected)
    log.info("connecté à %s", NATS_URL)
    await ensure_stream(nc)

    states: dict[str, dict] = {}
    active: dict[str, dict] = {}
    epoch = None

    async def on_state(msg):
        states[STATES[msg.subject]] = json.loads(msg.data)

    async def on_clock(msg):
        nonlocal epoch, active
        clock = json.loads(msg.data)
        if clock["epoch"] != epoch:  # nouvelle simulation : on repart sans alarme
            epoch, active = clock["epoch"], {}
        current = {k: v for k, v in states.items() if v.get("epoch") == epoch}
        now = evaluate(current.get("core"), current.get("rods"), current.get("loops"), current.get("turbine"))
        raised, cleared = diff(active, now)
        for a in raised:
            await emit("evt.alarms.raised", clock, a["level"], a["text"], a["id"])
        for a in cleared:
            await emit("evt.alarms.cleared", clock, "info", f"Fin d'alarme : {a['text']}", a["id"])
        active = {a["id"]: a for a in now}
        state = {"epoch": epoch, "t": clock["t"], "active": now}
        await nc.publish("plant.alarms.state", json.dumps(state).encode())

    async def emit(subject: str, clock: dict, level: str, text: str, alarm_id: str) -> None:
        event = {"epoch": clock["epoch"], "t": clock["t"], "level": level, "text": text, "alarm": alarm_id}
        await nc.publish(subject, json.dumps(event).encode())

    for subject in STATES:
        await nc.subscribe(subject, cb=on_state)
    await nc.subscribe("sim.clock", cb=on_clock)

    stop = asyncio.Event()
    loop = asyncio.get_running_loop()
    for s in (signal.SIGINT, signal.SIGTERM):
        loop.add_signal_handler(s, stop.set)
    await stop.wait()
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
