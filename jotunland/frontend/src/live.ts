import type { HassEntities } from "home-assistant-js-websocket";
import { complete, entitiesOf, HOME, readingNow, type Model, type Part, type Step, type Trigger } from "./automation";
import { momentOf, nextCheap, outlookOf } from "./cheap";
import { brightnessOf } from "./dim";
import { fmtState, unavailable } from "./format";
import { addDays, fmtClock, startOfDay } from "./history";
import { hints, holds, liveRead } from "./simulate";

/** Zweite Zeile eines Schritts: Hinweis, ob er gerade gilt, oder der Stand seines Geräts */
export interface Line {
  text?: string;
  tone?: "warn" | "info";
  /** nur Bedingungen */
  holds?: boolean;
}

const people = (n: number) => (n > 1 ? `gerade ${n} zuhause` : n === 1 ? "gerade einer zuhause" : "gerade niemand da");

/** Stand der Geräte: „jetzt Aus“, bei mehreren „jetzt 1 von 3“ */
function now(x: Step, s: HassEntities): string | undefined {
  const ids = entitiesOf(x), e = s[ids[0]];
  if (!e || x.k === "until") return undefined;
  if (ids[0] === HOME) return people(Number(e.state) || 0);
  if (ids.length > 1) return x.k === "state" ? `jetzt ${ids.filter((id) => s[id]?.state === x.to).length} von ${ids.length}` : undefined;
  if (unavailable(e)) return undefined;
  if (x.k === "number") return `jetzt ${readingNow(s, ids[0])}`;
  if (x.k === "dim" && e.state === "on" && brightnessOf(e)) return `jetzt ${brightnessOf(e)} %`;
  // Szenen und Skripte haben keinen Stand, der hier etwas sagt
  return /^(scene|script|button|input_button)\./.test(ids[0]) ? undefined : `jetzt ${fmtState(e)}`;
}

const DAY = 86_400_000;
const dayWord = (t: number, at: number) => (t < addDays(startOfDay(at), 1) ? "heute" : "morgen");
/** Nächster Start nach Uhr, Sonne oder Strompreis: „heute um 16:24 Uhr“ */
export function nextStart(t: Trigger, s: HassEntities, at: number): string | undefined {
  if (t.k === "time") {
    const d = new Date(at);
    d.setHours(Number(t.at.slice(0, 2)), Number(t.at.slice(3, 5)), 0, 0);
    return `wieder ${d.getTime() > at ? "heute" : "morgen"}`;
  }
  if (t.k === "cheap") {
    const x = nextCheap(t, outlookOf(s), at), say = (m: number) => `${dayWord(m, at)} um ${fmtClock(m)} Uhr`;
    // Bis der Zeitraum beginnt, kommt noch eine genauere Sonnenvorhersage
    if (x.ct !== undefined) return `${x.sun !== undefined && x.from > at ? "voraussichtlich " : ""}${say(momentOf(t, x))}`;
    // Die Preise für morgen stehen erst gegen 13 Uhr fest
    if (x.from <= at) return `sobald die Preise feststehen, spätestens ${say(momentOf(t, x))}`;
    return dayWord(x.from, at) === "heute" ? `frühestens ${say(x.from)}` : "morgen, sobald die Preise feststehen";
  }
  if (t.k !== "sun") return undefined;
  let next = Date.parse(String(s["sun.sun"]?.attributes[t.event === "sunset" ? "next_setting" : "next_rising"] ?? "")) + t.offset * 60_000;
  if (Number.isNaN(next)) return undefined;
  // „30 min nach Untergang“ kann heute noch kommen, obwohl die Sonne schon weg ist
  if (next - DAY > at) next -= DAY;
  if (next <= at) next += DAY;
  return `${dayWord(next, at)} um ${fmtClock(next)} Uhr`;
}

export function liveLines(m: Model, s: HassEntities, at: number, lastRun?: number): Record<Part, Line[]> {
  const notes = hints(m, s), read = liveRead(s);
  const line = (part: Part, x: Step, i: number): Line => {
    if (!complete(x)) return {};
    const mine = notes.filter((n) => n.part === part && n.i === i).sort((a) => (a.tone === "warn" ? -1 : 1))[0];
    const is = part === "conditions" ? holds(x as Model["conditions"][number], read, at, lastRun) : undefined;
    if (mine) return { text: mine.text, tone: mine.tone, holds: is };
    if (is !== undefined) {
      const more = x.k === "number" && entitiesOf(x)[0] !== HOME ? now(x, s)?.replace("jetzt ", "") : x.k === "pause" && m.any ? "zählt immer" : "";
      return { text: [is ? "gilt gerade" : "gilt gerade nicht", more].filter(Boolean).join(" · "), holds: is };
    }
    return { text: part === "triggers" && (x.k === "time" || x.k === "sun" || x.k === "cheap") ? nextStart(x as Trigger, s, at) : now(x, s) };
  };
  return {
    triggers: m.triggers.map((x, i) => line("triggers", x, i)),
    conditions: m.conditions.map((x, i) => line("conditions", x, i)),
    actions: m.actions.map((x, i) => line("actions", x, i)),
  };
}
