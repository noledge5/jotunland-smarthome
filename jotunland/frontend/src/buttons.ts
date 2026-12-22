import { useCallback, useEffect, useRef, useState } from "react";
import { errorText, useHass } from "./ha/HassContext";
import type { DeviceInfo } from "./ha/types";

/* ------------------------------------------------------------------------- *
 * Taster und Fernbedienungen. In Home Assistant haben sie meist keine Entität,
 * sondern „Geräte-Auslöser“ (device triggers) – bei Zigbee2MQTT sogar erst,
 * nachdem die Taste einmal gedrückt wurde. Deshalb hört der Baukasten mit.
 * ------------------------------------------------------------------------- */

/** Felder eines Geräte-Auslösers außer dem Gerät: domain, type, subtype … */
export type Press = Record<string, string | number>;
export const PRESS_KEYS = ["domain", "type", "subtype", "discovery_id", "unique_id"];

/** Ohne discovery_id: die ist seit HA 2024.2 veraltet und fehlt je nach Version */
export const pressKey = (p: Press) => `${p.type}|${p.subtype ?? ""}`;
/** Loslassen folgt jedem Halten von selbst */
export const isRelease = (p: Press) => /release|stop/.test(pressKey(p));

/** Antwort von device_automation/trigger/list → nur Tasten. Auslöser mit entity_id gehören zu Lampen, Sensoren usw. */
export function pressesOf(list: Record<string, unknown>[]): Press[] {
  const out = new Map<string, Press>();
  for (const t of list) {
    if (t.entity_id !== undefined || typeof t.type !== "string" || typeof t.domain !== "string") continue;
    const p: Press = {};
    for (const k of PRESS_KEYS) if (typeof t[k] === "string" || typeof t[k] === "number") p[k] = t[k] as string | number;
    out.set(pressKey(p), p);
  }
  return [...out.values()];
}

/** Der Reihe nach: der erste Treffer gilt */
const HOW: [RegExp, string][] = [
  [/ (long|hold)( press)? release /, "nach langem Halten loslassen"],
  [/ (short press|short|press) release /, "kurz drücken und loslassen"],
  [/ double( press| click)? /, "doppelt drücken"],
  [/ triple( press| click)? /, "dreimal drücken"],
  [/ quadruple( press| click)? /, "viermal drücken"],
  [/ (long|hold)( press| click)? /, "lange halten"],
  [/ (single|short)( press| click)? /, "kurz drücken"],
  [/ move /, "lange halten"],
  [/ (release|stop) /, "loslassen"],
  [/ click /, "kurz drücken"],
  [/ (initial )?press /, "drücken"],
];
const WHICH: [RegExp, string][] = [
  [/ (brightness|dim) up /, "„Heller“"],
  [/ (brightness|dim) down /, "„Dunkler“"],
  [/ (brightness|dim) /, "Dimmen:"],
  [/ arrow left /, "Pfeil links"],
  [/ arrow right /, "Pfeil rechts"],
  [/ on /, "„Ein“"],
  [/ off /, "„Aus“"],
  [/ toggle /, "„Umschalten“"],
  [/ open /, "„Öffnen“"],
  [/ close /, "„Schließen“"],
  [/ up /, "„Hoch“"],
  [/ down /, "„Runter“"],
  [/ left /, "Links"],
  [/ right /, "Rechts"],
  [/ center /, "Mitte"],
  [/ both /, "Beide Tasten"],
];

/** „Taste 1 doppelt drücken“. Unbekanntes bleibt, wie das Gerät es nennt. */
export function pressLabel(p: Press): string {
  const raw = [String(p.type ?? "").replace(/^(action|click)$/, "").replace(/^remote_/, ""), p.subtype ?? ""].filter((x) => x !== "").join(" ").replace(/[\s_-]+/g, " ").toLowerCase();
  let text = ` ${raw} `;
  const first = (rules: [RegExp, string][]) => {
    const r = rules.find(([re]) => re.test(text));
    if (r) text = text.replace(r[0], " ");
    return r?.[1];
  };
  const how = first(HOW);
  text = text.replace(/ (button|btn|turn|step)(?= )/g, "");
  const n = / (\d{1,2}) /.exec(text)?.[1];
  if (n) text = text.replace(` ${n} `, " ");
  const which = [n && `Taste ${n}`, first(WHICH)].filter(Boolean).join(" ");
  if (text.trim() || (!which && !how)) return `„${raw}“`;
  const label = `${which} ${how ?? "drücken"}`.trim();
  return label.charAt(0).toUpperCase() + label.slice(1);
}

/* ------------------------------------------------------------- Mithören -- */

export interface Heard {
  device: string;
  press: Press;
  /** zählt hoch, damit derselbe Tastendruck zweimal zählt */
  n: number;
}
const BATCH = 8;
/** Zigbee2MQTT legt die Taste beim ersten Druck an – so lange braucht Home Assistant höchstens dafür */
const NEW_MS = [150, 400, 1000, 2500];

/** Alle Tasten im Haus. Hört mit, solange die Komponente offen ist. */
export function useButtons() {
  const { ws, subscribe, devices, status } = useHass();
  const [byDevice, setByDevice] = useState<Record<string, Press[]>>();
  const [heard, setHeard] = useState<Heard>();
  const [error, setError] = useState<string>();
  const known = useRef(devices);
  known.current = devices;
  const subs = useRef(new Map<string, () => void>());
  const alive = useRef(true);
  const count = useRef(0);
  const connected = status === "connected";
  const any = Object.keys(devices).length > 0;

  const hear = useCallback((device: string, press: Press) => alive.current && setHeard({ device, press, n: ++count.current }), []);
  const list = useCallback(async (id: string) => pressesOf(await ws<Record<string, unknown>[]>({ type: "device_automation/trigger/list", device_id: id })), [ws]);

  /** Je Gerät ein eigenes Abo: ein ungültiger Auslöser würde sonst alle anderen mitreißen */
  const listen = useCallback(
    async (device: string, presses: Press[]) => {
      const off = await subscribe<{ variables?: { trigger?: { id?: string } } }>(
        { type: "subscribe_trigger", trigger: presses.map((p, i) => ({ ...p, trigger: "device", device_id: device, id: String(i) })) },
        (ev) => {
          const p = presses[Number(ev.variables?.trigger?.id)];
          if (p) hear(device, p);
        },
      ).catch(() => undefined);
      if (!off) return;
      if (!alive.current) return off();
      subs.current.get(device)?.();
      subs.current.set(device, off);
    },
    [subscribe, hear],
  );

  useEffect(() => {
    if (!connected || !any) return;
    alive.current = true;
    let stopped = false;
    setError(undefined);
    (async () => {
      const ids = Object.keys(known.current), found: Record<string, Press[]> = {};
      let failed = 0, last: unknown;
      for (let i = 0; i < ids.length && !stopped; i += BATCH)
        await Promise.all(ids.slice(i, i + BATCH).map((id) => list(id).then((p) => void (p.length && (found[id] = p)), (e) => void (failed++, (last = e)))));
      if (stopped) return;
      if (failed === ids.length) setError(errorText(last));
      // Was beim Suchen schon neu gedrückt wurde, behalten
      setByDevice((old) => ({ ...found, ...old }));
      for (const [id, p] of Object.entries(found)) if (!subs.current.has(id)) void listen(id, p);
    })();

    // Allererster Druck: Zigbee2MQTT meldet die Taste gerade erst an
    let off: (() => void) | undefined;
    subscribe<{ payload: string; retain?: number | boolean }>({ type: "mqtt/subscribe", topic: "+/device_automation/+/+/config" }, async (m) => {
      if (m.retain || !m.payload) return;
      let c: { subtype?: string; type?: string; device?: { identifiers?: string | string[] } };
      try {
        c = JSON.parse(m.payload);
      } catch {
        return;
      }
      const idents = [c.device?.identifiers ?? []].flat();
      for (const ms of NEW_MS) {
        await new Promise((r) => setTimeout(r, ms));
        if (stopped) return;
        const d = Object.values(known.current).find((x: DeviceInfo) => x.identifiers?.some(([, i]) => idents.includes(i)));
        const presses = d && (await list(d.id).catch(() => undefined));
        const p = presses?.find((x) => x.type === c.type && x.subtype === c.subtype);
        if (stopped || !d || !presses || !p) continue;
        setByDevice((old) => ({ ...old, [d.id]: presses }));
        void listen(d.id, presses);
        hear(d.id, p);
        return;
      }
    }).then((u) => (stopped ? u() : (off = u)), () => undefined); // ohne MQTT nur die bekannten Tasten
    const mine = subs.current;
    return () => {
      stopped = true;
      alive.current = false;
      off?.();
      mine.forEach((u) => u());
      mine.clear();
    };
  }, [connected, any, subscribe, list, listen, hear]);

  return { byDevice, heard, error };
}
