/** Name der Startdatei; er trägt eine Prüfsumme, ändert sich also mit jeder Version */
const entryName = () => document.querySelector<HTMLScriptElement>('script[type="module"][src]')?.src.split("/").pop()?.split("?")[0];

export type Server = "gleich" | "neu" | "weg";

/** Liefert der Server noch dieselbe Version aus wie die, die hier läuft? */
export async function serverVersion(entry = entryName()): Promise<Server> {
  try {
    const res = await fetch("./index.html", { cache: "no-store" });
    if (!res.ok) return "weg";
    const html = await res.text();
    // Auch eine Anmelde- oder Fehlerseite antwortet mit 200
    if (!html.includes('id="root"')) return "weg";
    return !entry || html.includes(entry) ? "gleich" : "neu";
  } catch {
    return "weg";
  }
}

/** Höchstens einmal je Minute, sonst lüde sich eine kaputte Seite endlos neu */
function reloadOnce(): boolean {
  const KEY = "jotunland.neugeladen";
  try {
    if (Date.now() - Number(sessionStorage.getItem(KEY) ?? 0) < 60_000) return false;
    sessionStorage.setItem(KEY, String(Date.now()));
  } catch {
    return false;
  }
  window.location.reload();
  return true;
}

export const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Teil der Oberfläche nachladen. Ist der Server weg (Add-on startet neu, Handy ohne Netz), warten statt neu zu
 * laden – das endete auf der Fehlerseite des Browsers. Neu laden hilft nur, wenn der Server antwortet: nach einem
 * Update fehlen dieser Seite die alten Dateien, und manche Browser merken sich einen gescheiterten Versuch.
 */
export async function load<T>(part: () => Promise<T>, server = serverVersion, reload = reloadOnce, pause = 2000): Promise<T> {
  for (let tries = 0; ; ) {
    try {
      return await part();
    } catch (err) {
      const s = await server();
      if (s !== "weg" && (s === "neu" || ++tries >= 3)) {
        if (!reload()) throw err;
        return new Promise(() => undefined); // die Seite lädt gleich neu
      }
      await wait(pause);
    }
  }
}
