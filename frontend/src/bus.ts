import { wsconnect, type NatsConnection } from "@nats-io/nats-core";
import { jetstream } from "@nats-io/jetstream";
import { usePlant } from "./store";
import type { PlantEvent } from "./types";

let nc: NatsConnection | undefined;

function natsUrl(): string {
  const proto = location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${location.host}/nats`;
}

export async function connectBus(): Promise<void> {
  const store = usePlant.getState();
  nc = await wsconnect({ servers: natsUrl(), maxReconnectAttempts: -1, waitOnFirstConnect: true, name: "dashboard" });
  store.setConnected(true);

  (async () => {
    for await (const s of nc!.status()) {
      if (s.type === "disconnect") usePlant.getState().setConnected(false);
      if (s.type === "reconnect") usePlant.getState().setConnected(true);
    }
  })();

  const routes: Record<string, (data: never) => void> = {
    "sim.clock": store.onClock,
    "plant.reactor-core.state": store.onCore,
    "plant.cps-suz.state": store.onRods,
    "plant.mcp-loops.state": store.onLoops,
    "plant.turbine.state": store.onTurbine,
    "plant.alarms.state": store.onAlarms,
  };
  for (const [subject, handler] of Object.entries(routes)) {
    const sub = nc.subscribe(subject);
    (async () => {
      for await (const m of sub) handler(m.json() as never);
    })();
  }

  await replayEvents();
}

/**
 * Lit le flux JetStream des événements depuis le début puis le suit en direct :
 * journal de quart (partagé par tous les postes) et disposition des barres.
 */
async function replayEvents(): Promise<void> {
  const js = jetstream(nc!);
  for (;;) {
    try {
      const consumer = await js.consumers.get("PLANT_EVENTS"); // consommateur ordonné, tout l'historique
      const messages = await consumer.consume();
      (async () => {
        for await (const m of messages) usePlant.getState().onEvent(m.subject, m.json<PlantEvent>());
      })();
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 2000)); // flux pas encore déclaré
    }
  }
}

/** Publie une commande, sans attendre de réponse : le résultat arrive comme événement. */
export function send(subject: string, cmd: object): void {
  nc?.publish(subject, JSON.stringify(cmd));
}
