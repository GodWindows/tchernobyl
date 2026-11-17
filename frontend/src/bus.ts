import { wsconnect, type NatsConnection } from "@nats-io/nats-core";
import { usePlant } from "./store";
import type { Reply, RodLayout } from "./types";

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
  };
  for (const [subject, handler] of Object.entries(routes)) {
    const sub = nc.subscribe(subject);
    (async () => {
      for await (const m of sub) handler(m.json() as never);
    })();
  }

  await loadLayout();
}

async function loadLayout(): Promise<void> {
  for (;;) {
    try {
      const m = await nc!.request("plant.cps-suz.layout", "", { timeout: 2000 });
      usePlant.getState().setLayout(m.json<RodLayout[]>());
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 2000)); // cps-suz pas encore prêt
    }
  }
}

/** Envoie une commande (request/reply), l'inscrit au journal, renvoie la réponse. */
export async function send(subject: string, cmd: object, label: string): Promise<Reply> {
  const { log } = usePlant.getState();
  let reply: Reply;
  try {
    const m = await nc!.request(subject, JSON.stringify(cmd), { timeout: 2000 });
    reply = m.json<Reply>();
  } catch {
    reply = { ok: false, error: "le service ne répond pas" };
  }
  log(reply.ok ? label : `${label} — refusé : ${reply.error}`, reply.ok ? "ok" : "danger");
  return reply;
}
