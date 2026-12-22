import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
// Schriften liegen im Add-on – keine Anfrage an Google
import "@fontsource-variable/hanken-grotesk/wght.css";
import "@fontsource/sarina/latin-400.css";
import "./styles.css";
import { applyTheme } from "./theme";

applyTheme();

// Fehlgeschlagene Befehle zeigt die Oberfläche selbst an (Meldung unten)
window.addEventListener("unhandledrejection", (ev) => {
  if ((ev.reason as { gemeldet?: boolean } | undefined)?.gemeldet) ev.preventDefault();
});

// Nach einem Update des Add-ons fehlen einer noch offenen Seite die alten Dateien → einmal neu laden
window.addEventListener("vite:preloadError", (ev) => {
  const KEY = "jotunland.neugeladen";
  try {
    if (Date.now() - Number(sessionStorage.getItem(KEY) ?? 0) < 60_000) return;
    sessionStorage.setItem(KEY, String(Date.now()));
  } catch {
    return;
  }
  ev.preventDefault();
  window.location.reload();
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
