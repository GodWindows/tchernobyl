import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { connectBus } from "./bus";
import "./styles.css";

connectBus().catch((e) => console.error("connexion au bus impossible", e));

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
