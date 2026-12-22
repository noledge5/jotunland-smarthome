import { useCallback, useEffect, useRef, useState } from "react";
import { errorText, useHass } from "./ha/HassContext";
import { store } from "./ha/store";
import type { DeviceInfo, RegEntity } from "./ha/types";
import { planIdsOf } from "./roomPlan";

/* ------------------------------------------------------------------------- *
 * Anlernen über Zigbee2MQTT. Gesprochen wird über die MQTT-Integration von
 * Home Assistant (mqtt/subscribe, mqtt.publish) – kein eigener MQTT-Zugang nötig.
 * ------------------------------------------------------------------------- */

export const JOIN_SECONDS = 120;
/** So lange wartet Zigbee2MQTT mit einer Antwort höchstens */
const REPLY_MS = 12_000;
/** Der Status liegt als „retained“ Nachricht bereit und kommt sofort – oder gar nicht */
const FIND_MS = 3_000;

export interface Joined {
  ieee: string;
  /** Name in Zigbee2MQTT, anfangs die Funkadresse */
  name: string;
  stage: "joined" | "interview" | "ready" | "failed";
  vendor?: string;
  model?: string;
  description?: string;
  /** Zigbee2MQTT kennt das Modell */
  supported: boolean;
}

interface BridgeEvent {
  type?: string;
  data?: { ieee_address?: string; friendly_name?: string; status?: string; supported?: boolean; definition?: { vendor?: string; model?: string; description?: string } | null };
}

/** Nachricht aus zigbee2mqtt/bridge/event in die Liste der gefundenen Geräte einarbeiten */
export function reduceJoined(list: Joined[], ev: BridgeEvent): Joined[] {
  const d = ev.data, ieee = d?.ieee_address;
  if (!d || !ieee) return list;
  const old = list.find((x) => x.ieee === ieee);
  const put = (x: Joined) => (old ? list.map((y) => (y === old ? x : y)) : [x, ...list]);
  const base: Joined = old ?? { ieee, name: d.friendly_name ?? ieee, stage: "joined", supported: true };
  if (ev.type === "device_leave") return list.filter((x) => x !== old);
  if (ev.type === "device_joined") return put({ ...base, name: d.friendly_name ?? base.name, stage: base.stage === "ready" ? "ready" : "joined" });
  if (ev.type !== "device_interview") return list;
  if (d.status === "started") return put({ ...base, stage: "interview" });
  if (d.status === "failed") return put({ ...base, stage: "failed" });
  if (d.status !== "successful") return list;
  return put({ ...base, name: d.friendly_name ?? base.name, stage: "ready", supported: d.supported !== false, vendor: d.definition?.vendor, model: d.definition?.model, description: d.definition?.description });
}

export type Bridge = "suchen" | "online" | "offline" | "fehlt";
const parseJson = <T,>(s: string): T | undefined => {
  try {
    return JSON.parse(s) as T;
  } catch {
    return undefined;
  }
};
interface Mqtt {
  topic: string;
  payload: string;
}
type Reply = { status?: string; error?: string; transaction?: string };

export interface Zigbee {
  bridge: Bridge;
  /** Zeitpunkt, bis zu dem das Netz offen ist */
  until?: number;
  found: Joined[];
  open: () => Promise<void>;
  close: () => Promise<void>;
  rename: (ieee: string, to: string) => Promise<void>;
  /** nochmal nach Zigbee2MQTT suchen */
  retry: () => void;
}

export function useZigbee(): Zigbee {
  const { subscribe, callService, status } = useHass();
  const [bridge, setBridge] = useState<Bridge>("suchen");
  const [base, setBase] = useState<string>();
  const [until, setUntil] = useState<number>();
  const [found, setFound] = useState<Joined[]>([]);
  const [attempt, setAttempt] = useState(0);
  const waiting = useRef(new Map<string, (r: Reply) => void>());
  const connected = status === "connected";

  // Zigbee2MQTT finden – der Hauptname des MQTT-Themas ist einstellbar (üblich: zigbee2mqtt)
  useEffect(() => {
    if (!connected) return;
    let off: (() => void) | undefined, stopped = false;
    setBridge("suchen");
    const t = window.setTimeout(() => setBridge((b) => (b === "suchen" ? "fehlt" : b)), FIND_MS);
    subscribe<Mqtt>({ type: "mqtt/subscribe", topic: "+/bridge/state" }, (m) => {
      const state = parseJson<{ state?: string }>(m.payload)?.state ?? m.payload;
      setBase(m.topic.split("/")[0]);
      setBridge(state === "online" ? "online" : "offline");
    }).then(
      (u) => (stopped ? u() : (off = u)),
      () => !stopped && setBridge("fehlt"), // MQTT-Integration nicht eingerichtet
    );
    return () => {
      stopped = true;
      window.clearTimeout(t);
      off?.();
    };
  }, [subscribe, connected, attempt]);

  useEffect(() => {
    if (!base || !connected) return;
    const offs: (() => void)[] = [];
    let stopped = false;
    const listen = (topic: string, cb: (m: Mqtt) => void) =>
      subscribe<Mqtt>({ type: "mqtt/subscribe", topic: `${base}/bridge/${topic}` }, cb).then((u) => void (stopped ? u() : offs.push(u)), () => undefined);
    listen("event", (m) => {
      const ev = parseJson<BridgeEvent>(m.payload);
      if (ev) setFound((l) => reduceJoined(l, ev));
    });
    listen("response/#", (m) => {
      const r = parseJson<Reply>(m.payload);
      const done = r?.transaction ? waiting.current.get(r.transaction) : undefined;
      if (r && done) done(r);
    });
    return () => {
      stopped = true;
      offs.forEach((u) => u());
    };
  }, [base, connected, subscribe]);

  const request = useCallback(
    async (path: string, payload: Record<string, unknown>) => {
      if (!base) throw new Error("Zigbee2MQTT nicht gefunden");
      const transaction = `jotunland-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
      const reply = new Promise<Reply>((resolve, reject) => {
        const t = window.setTimeout(() => reject(new Error("Zigbee2MQTT antwortet nicht")), REPLY_MS);
        waiting.current.set(transaction, (r) => (window.clearTimeout(t), resolve(r)));
      });
      reply.catch(() => undefined);
      try {
        await callService("mqtt", "publish", { topic: `${base}/bridge/request/${path}`, payload: JSON.stringify({ ...payload, transaction }) });
        const r = await reply;
        if (r.status !== "ok") throw new Error(r.error || "Zigbee2MQTT hat den Befehl abgelehnt");
      } finally {
        waiting.current.delete(transaction);
      }
    },
    [base, callService],
  );

  const open = useCallback(async () => {
    await request("permit_join", { time: JOIN_SECONDS });
    setUntil(Date.now() + JOIN_SECONDS * 1000);
  }, [request]);
  const close = useCallback(async () => {
    setUntil(undefined);
    await request("permit_join", { time: 0 });
  }, [request]);
  const rename = useCallback((ieee: string, to: string) => request("device/rename", { from: ieee, to, homeassistant_rename: false }), [request]);

  useEffect(() => {
    if (!until) return;
    const t = window.setTimeout(() => setUntil(undefined), until - Date.now());
    return () => window.clearTimeout(t);
  }, [until]);

  // Seite verlassen: das Netz nicht unnötig offen lassen
  const live = useRef({ until, close });
  live.current = { until, close };
  useEffect(() => () => void (live.current.until && live.current.close().catch(() => undefined)), []);

  return { bridge, until, found, open, close, rename, retry: () => setAttempt((n) => n + 1) };
}

/* ------------------------------------------------- Name, Raum und saubere ID -- */

/** Wie Home Assistant aus Namen IDs macht: „Fenster Büro“ → fenster_buro */
export const slugify = (s: string) =>
  s.toLowerCase().replace(/ß/g, "ss").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");

/** Zigbee2MQTT nutzt den Namen als MQTT-Thema */
export const cleanName = (s: string) => s.replace(/[#+/\\{}"]/g, " ").replace(/\s+/g, " ").trim();

export const ieeeOf = (d?: DeviceInfo) => d?.identifiers?.map(([, id]) => /^zigbee2mqtt_(0x[0-9a-f]{16})$/i.exec(id)?.[1]).find(Boolean);

/** Neue IDs: der technische Anfang (Funkadresse, Modell) wird durch den Namen ersetzt, das Ende bleibt. */
export function planIds(ids: string[], oldNames: string[], newName: string, taken: (id: string) => boolean): Record<string, string> {
  const next = slugify(newName);
  const prefixes = oldNames.map(slugify).filter((p) => p.length > 1).sort((a, b) => b.length - a.length);
  const out: Record<string, string> = {}, used = new Set<string>();
  for (const id of ids) {
    const [domain, obj] = id.split(".");
    const p = prefixes.find((x) => obj === x || obj.startsWith(`${x}_`));
    if (!p || !next || p === next) continue;
    const want = `${domain}.${next}${obj.slice(p.length)}`;
    let free = want;
    for (let n = 2; (taken(free) && !ids.includes(free)) || used.has(free); n++) free = `${want}_${n}`;
    used.add(free);
    if (free !== id) out[id] = free;
  }
  return out;
}

export interface Adopt {
  device: DeviceInfo;
  name: string;
  /** null = ohne Raum */
  areaId: string | null;
  /** nur für Öffnungskontakte */
  contact?: "window" | "door";
}

/** Nimmt ein Gerät ins Haus auf. Bezieht sich schon eine Automation darauf, bleiben die IDs unverändert. */
export function useAdopt(zigbee?: Zigbee) {
  const { ws, refreshRegistry } = useHass();
  return async ({ device, name, areaId, contact }: Adopt, step: (text: string) => void): Promise<string[]> => {
    const notes: string[] = [];
    const load = async () => (await ws<DeviceInfo[]>({ type: "config/device_registry/list" })).find((d) => d.id === device.id);
    let current = (await load()) ?? device;
    const oldNames = [current.name ?? "", current.name_by_user ?? ""];
    const ieee = ieeeOf(device);

    if (ieee && zigbee?.bridge === "online" && current.name !== name) {
      step("Name in Zigbee2MQTT …");
      try {
        await zigbee.rename(ieee, name);
        // Zigbee2MQTT meldet das Gerät neu an, Home Assistant übernimmt den Namen kurz darauf
        for (let i = 0; i < 16 && current.name !== name; i++) {
          await new Promise((r) => setTimeout(r, 500));
          current = (await load()) ?? current;
        }
      } catch (e) {
        notes.push(`Zigbee2MQTT hat den Namen nicht übernommen (${errorText(e)}). In Home Assistant heißt das Gerät trotzdem so.`);
      }
    }

    step("Name und Raum …");
    // Heißt das Gerät schon richtig, ist kein eigener Name nötig – er würde spätere Änderungen verdecken
    await ws({ type: "config/device_registry/update", device_id: device.id, name_by_user: current.name === name ? null : name, area_id: areaId });

    step("Saubere IDs …");
    const all = await ws<RegEntity[]>({ type: "config/entity_registry/list" });
    const mine = all.filter((e) => e.device_id === device.id).map((e) => e.entity_id);
    const known = new Set(all.map((e) => e.entity_id));
    const plan = planIds(mine, oldNames, name, (id) => known.has(id));
    // Der eigene Heizplan hängt am Namen der climate-Entität
    const planned = Object.keys(plan).some((id) => id.startsWith("climate.") && store.states[planIdsOf(id).modus]);
    const used = await Promise.all(
      Object.keys(plan).map((id) =>
        ws<Record<string, string[]>>({ type: "search/related", item_type: "entity", item_id: id }).then(
          (r) => ["automation", "script", "scene", "group"].some((k) => r[k]?.length),
          () => true, // nicht prüfbar → lieber nichts anfassen
        ),
      ),
    );
    if (planned) notes.push("Die IDs bleiben unverändert, weil das Thermostat schon einen eigenen Heizplan hat.");
    else if (used.some(Boolean)) notes.push("Die IDs bleiben unverändert, weil sie schon in einer Automation, einem Skript oder einer Szene stehen.");
    else for (const [id, to] of Object.entries(plan)) await ws({ type: "config/entity_registry/update", entity_id: id, new_entity_id: to });

    if (contact) {
      const fresh = await ws<RegEntity[]>({ type: "config/entity_registry/list" });
      const kontakt = fresh.filter((e) => e.device_id === device.id && e.entity_id.startsWith("binary_sensor.") && !e.entity_category && /contact|kontakt|opening|door|window|tur|fenster/.test(e.entity_id));
      if (kontakt.length === 1) await ws({ type: "config/entity_registry/update", entity_id: kontakt[0].entity_id, device_class: contact, name });
    }
    await refreshRegistry();
    return notes;
  };
}
