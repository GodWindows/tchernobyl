import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// En dev, /nats est relayé vers le WebSocket de NATS (docker compose up nats).
export default defineConfig({
  plugins: [react()],
  server: { proxy: { "/nats": { target: "ws://localhost:8080", ws: true } } },
});
