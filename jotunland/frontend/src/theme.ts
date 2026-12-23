import { createStore } from "./ha/store";

/* Darstellung: Farben und Bewegung. Beides gilt je Browser. */

/** Tag (Standard), Nacht oder nach Gerät */
export type Theme = "tag" | "nacht" | "auto";
/** Bewegte Bilder: nach Gerät (Standard), immer oder nie */
export type Motion = "auto" | "an" | "aus";

const THEME = "jotunland.theme", MOTION = "jotunland.motion";
const dark = window.matchMedia("(prefers-color-scheme: dark)"), calm = window.matchMedia("(prefers-reduced-motion: reduce)");

function read<T extends string>(key: string, known: T[]): T {
  try {
    const v = localStorage.getItem(key) as T;
    return known.includes(v) ? v : known[0];
  } catch {
    return known[0];
  }
}
function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* gilt dann nur bis zum Neuladen */
  }
}

export const readTheme = () => read<Theme>(THEME, ["tag", "nacht", "auto"]);
export const motionStore = createStore(read<Motion>(MOTION, ["auto", "an", "aus"]));

/** Setzt data-theme und data-motion an der Wurzel; danach richten sich styles.css und die Zeichenflächen */
export function applyLook(theme: Theme = readTheme()) {
  const root = document.documentElement.dataset, motion = motionStore.get();
  root.theme = theme === "nacht" || (theme === "auto" && dark.matches) ? "dark" : "light";
  root.motion = motion === "aus" || (motion === "auto" && calm.matches) ? "aus" : "an";
}
export function setTheme(t: Theme) {
  write(THEME, t);
  applyLook(t);
}
export function setMotion(m: Motion) {
  write(MOTION, m);
  motionStore.set(m);
  applyLook();
}

for (const query of [dark, calm]) query.addEventListener("change", () => applyLook());
