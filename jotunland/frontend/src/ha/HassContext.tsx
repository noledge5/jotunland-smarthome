import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { callService as haCallService, ERR_CANNOT_CONNECT, ERR_CONNECTION_LOST, ERR_INVALID_AUTH, type Connection, type HassEntities, type HassEntity } from "home-assistant-js-websocket";
import { addonApi, clearTokens, coreApi, connect, connectAddon, loadSettings, needsSetup, probeAddon, saveSettings, servedViaIngress, sessionExpired, type AddonStatus, type ConnSettings, type Method } from "./connection";
import type { DemoHome } from "./demo";
import type { Area, DeviceInfo, EntityMeta, RegEntity } from "./types";
import { EMPTY_CONFIG, loadConfig, resolveMapping, resolveRooms, type JotunConfig, type Mapping, type MappingSource, type RoomConfig } from "../config";
import { buildInfos, type EntityInfo } from "../discovery";
import { EntityFeed, type EntityEvent } from "./entities";
import { load } from "../load";
import { createStore, deviceNames, onReset, store, useEntityById, useShape } from "./store";

export type Status = "setup" | "connecting" | "connected" | "reconnecting" | "error";

/** Alles, was sich selten ändert. Messwerte kommen aus ha/store.ts (useEntity, useStates). */
interface HassCtx {
  status: Status;
  error?: string;
  /** erste Zustände sind da */
  ready: boolean;
  /** Ist Home Assistant ganz hochgefahren? Vorher stehen Regelungen still. undefined = noch unbekannt */
  running?: boolean;
  settings: ConnSettings;
  isDemo: boolean;
  /** null = kein Add-on, undefined = wird noch geprüft */
  addon: AddonStatus | null | undefined;
  refreshAddon: () => Promise<void>;
  addonApi: typeof addonApi;
  areas: Area[];
  devices: Record<string, DeviceInfo>;
  meta: Record<string, EntityMeta>;
  /** Alle Entitäten mit Geräte-/Herstellerinfos, Grundlage der Erkennung. `entity` ist der Stand
   *  bei der letzten Erkennung – aktuelle Werte immer über useEntityById/useStates lesen. */
  infos: EntityInfo[];
  /** false = Registry nicht lesbar (kein Admin) → keine Räume/Geräte */
  registryAvailable: boolean;
  config: JotunConfig;
  mapping: Mapping;
  mappingSource: Record<string, MappingSource>;
  overrides: Mapping;
  rooms: RoomConfig[];
  areaName: (id?: string | null) => string | undefined;
  callService: (domain: string, service: string, data?: Record<string, unknown>) => Promise<void>;
  notify: (text: string, tone?: Toast["tone"], action?: Toast["action"]) => void;
  ws: <T>(msg: Record<string, unknown>) => Promise<T>;
  /** Laufende Nachrichten (z. B. mqtt/subscribe); überlebt eine Neuverbindung. Liefert das Abmelden. */
  subscribe: <T>(msg: Record<string, unknown>, cb: (ev: T) => void) => Promise<() => void>;
  /** Automationen aus automations.yaml. GET einer Paket-Automation scheitert mit status 404. */
  automationApi: <T>(method: Method, id: string, body?: unknown) => Promise<T>;
  refreshRegistry: () => Promise<void>;
  setOverride: (slot: string, entityId: string | null) => Promise<void>;
  applySettings: (s: ConnSettings | null) => void;
}

export interface Decision {
  message: string;
  when: number;
}

const DECISION = /^jotunland /i;
/** An diesen Entitäten hängen die Entscheidungen der Regelungen (logbook.log … entity_id) */
const DECISION_ENTITIES = ["input_number.jotunland_komfort_temperatur", "input_select.jotunland_wallbox_modus", "input_number.ac_thor_auto_sollwert_w", "sensor.ac_thor_leistung"];

export interface Toast {
  id: number;
  text: string;
  tone: "ok" | "bad" | "info";
  /** z. B. „Rückgängig“ */
  action?: { label: string; run: () => void };
}

const Ctx = createContext<HassCtx | null>(null);

/** Letzte Entscheidung je Regelung (Logbuch-Name „Jotunland …“) */
const decisionStore = createStore<Record<string, Decision>>({});
export const useDecisions = decisionStore.use;
const toastStore = createStore<Toast[]>([]);
export const useToasts = toastStore.use;
export const dismissToast = (id: number) => toastStore.set((t) => t.filter((x) => x.id !== id));

const USER_DATA_KEY = "jotunland_mapping";
const LOCAL_MAPPING_KEY = "jotunland.mapping";
/** Home Assistant schickt jede Änderung einzeln – höchstens 5× pro Sekunde neu zeichnen */
const FLUSH_MS = 200;
/** Antwortet HA so lange nicht auf ein Ping, ist die Verbindung tot (Handy war gesperrt, WLAN gewechselt) */
const PING_MS = 4_000;
const CALL_TIMEOUT_MS = 45_000;

function localMapping(): Mapping {
  try {
    return JSON.parse(localStorage.getItem(LOCAL_MAPPING_KEY) ?? "{}") ?? {};
  } catch {
    return {};
  }
}

function withTimeout<T>(p: Promise<T>, ms: number, text: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = window.setTimeout(() => reject(new Error(text)), ms);
    p.then(resolve, reject).finally(() => window.clearTimeout(t));
  });
}

/** Fehler von Home Assistant und der Verbindung in einen verständlichen Satz */
export function errorText(err: unknown): string {
  if (err === ERR_CONNECTION_LOST) return "Verbindung zu Home Assistant unterbrochen";
  if (err === ERR_CANNOT_CONNECT) return "Verbindung zu Home Assistant nicht möglich";
  if (err === ERR_INVALID_AUTH) return "Anmeldung fehlgeschlagen (Token ungültig?)";
  if (typeof err === "number") return `Fehler ${err}`;
  const m = (err as { message?: unknown } | null)?.message;
  return typeof m === "string" && m ? m : typeof err === "string" ? err : "Unbekannter Fehler";
}

export function HassProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<ConnSettings>(loadSettings);
  const [status, setStatus] = useState<Status>("connecting");
  const [running, setRunning] = useState<boolean>();
  const [ready, setReady] = useState(false);
  const [addon, setAddon] = useState<AddonStatus | null | undefined>(undefined);
  const [error, setError] = useState<string>();
  const [areas, setAreas] = useState<Area[]>([]);
  const [devices, setDevices] = useState<Record<string, DeviceInfo>>({});
  const [regEntities, setRegEntities] = useState<RegEntity[]>([]);
  const [registryAvailable, setRegistryAvailable] = useState(true);
  const [config, setConfig] = useState<JotunConfig>(EMPTY_CONFIG);
  const [overrides, setOverrides] = useState<Mapping>(localMapping);
  const conn = useRef<Connection | null>(null);
  const demo = useRef<DemoHome | null>(null);
  // Neuer Verbindungsversuch nach Fehlschlag (Zähler für die Wartezeit, retry löst den Versuch aus)
  const tries = useRef(0);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    loadConfig().then(setConfig);
    let stopped = false;
    let timer: number | undefined;
    const probe = (n: number) =>
      probeAddon().then((s) => {
        if (stopped) return;
        // Über Ingress ist es sicher das Add-on – keine Antwort heißt nur: Add-on startet noch
        if (!s && servedViaIngress()) {
          timer = window.setTimeout(() => probe(n + 1), Math.min(30_000, 2_000 * 2 ** n));
          return;
        }
        setAddon(s);
      });
    probe(0);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, []);

  const refreshAddon = useCallback(async () => {
    const s = await probeAddon();
    if (s) setAddon(s);
  }, []);

  const ws = useCallback(<T,>(msg: Record<string, unknown>): Promise<T> => {
    if (demo.current) return demo.current.ws<T>(msg);
    if (!conn.current) return Promise.reject(new Error("Nicht mit Home Assistant verbunden"));
    return conn.current.sendMessagePromise<T>(msg as { type: string });
  }, []);

  const subscribe = useCallback(async <T,>(msg: Record<string, unknown>, cb: (ev: T) => void): Promise<() => void> => {
    if (demo.current) return demo.current.subscribe<T>(msg, cb);
    if (!conn.current) throw new Error("Nicht mit Home Assistant verbunden");
    const off = await conn.current.subscribeMessage<T>(cb, msg as { type: string });
    return () => void off().catch(() => undefined);
  }, []);

  const automationApi = useCallback(
    async <T,>(method: Method, id: string, body?: unknown): Promise<T> => {
      if (demo.current) return demo.current.automation(method, id, body as Record<string, unknown>) as T;
      if (addon || servedViaIngress()) return addonApi<T>(`automation/${id}`, body, method);
      if (!conn.current) throw new Error("Nicht mit Home Assistant verbunden");
      return coreApi<T>(conn.current, `config/automation/config/${id}`, method, body);
    },
    [addon],
  );

  const refreshRegistry = useCallback(async () => {
    try {
      const [a, e, d] = await Promise.all([
        ws<Area[]>({ type: "config/area_registry/list" }),
        ws<RegEntity[]>({ type: "config/entity_registry/list" }),
        ws<DeviceInfo[]>({ type: "config/device_registry/list" }),
      ]);
      setAreas([...a].sort((x, y) => x.name.localeCompare(y.name, "de")));
      setRegEntities(e);
      deviceNames.clear();
      for (const x of d) deviceNames.set(x.id, x.name_by_user || x.name || "Gerät ohne Namen");
      setDevices(Object.fromEntries(d.map((x) => [x.id, x])));
      setRegistryAvailable(true);
    } catch (err) {
      // Verbindung weg: beim Wiederverbinden wird neu geladen, die alte Liste gilt solange weiter.
      // Sonst fehlen Admin-Rechte – ohne geht es auch, nur ohne Räume/Geräte.
      if (typeof err !== "number" && (err as { code?: unknown })?.code !== ERR_CONNECTION_LOST) setRegistryAvailable(false);
    }
  }, [ws]);

  /** In der App gewählte Zuordnung: pro HA-Benutzer auf dem Server gespeichert, lokal als Fallback. */
  const loadOverrides = useCallback(async () => {
    try {
      const r = await ws<{ value: Mapping | null }>({ type: "frontend/get_user_data", key: USER_DATA_KEY });
      if (r?.value) setOverrides(r.value);
    } catch {
      /* Demo oder alte HA-Version → localStorage */
    }
  }, [ws]);

  const addDecisions = useCallback((list: { name?: string; message?: string; when: number }[]) => {
    decisionStore.set((prev) => {
      let next = prev;
      for (const e of list) {
        if (!e.name || !e.message || !DECISION.test(e.name) || (next[e.name]?.when ?? 0) > e.when) continue;
        if (next === prev) next = { ...prev };
        next[e.name] = { message: e.message.trim(), when: e.when };
      }
      return next;
    });
  }, []);

  /** Heizzeiten entscheiden nur zweimal am Tag – deshalb 24 h zurück */
  const loadDecisions = useCallback(async () => {
    type Entry = { name?: string; message?: string; when: number };
    const range = { type: "logbook/get_events", start_time: new Date(Date.now() - 86_400_000).toISOString(), end_time: new Date().toISOString() };
    try {
      // Nur die Entitäten der Regelungen abfragen: das ganze Logbuch eines Tages zu lesen dauert auf einem Pi Sekunden
      let list = await ws<Entry[]>({ ...range, entity_ids: DECISION_ENTITIES });
      if (!list.some((e) => DECISION.test(e.name ?? "") && e.message)) list = await ws<Entry[]>(range);
      addDecisions(list.map((e) => ({ ...e, when: e.when * 1000 })));
    } catch {
      /* ohne Logbuch keine Statuszeilen */
    }
  }, [ws, addDecisions]);

  // Unter Ingress steht fest, dass es das Add-on ist: sofort verbinden, die Statusabfrage läuft nebenher
  const isAddon = !!addon || servedViaIngress();
  const addonKnown = addon !== undefined || isAddon;

  useEffect(() => {
    if (!addonKnown && settings.mode !== "demo") return; // Add-on-Prüfung abwarten
    if (settings.mode !== "demo" && !isAddon && needsSetup(settings)) {
      setStatus("setup");
      return;
    }
    let cancelled = false;
    let retryTimer: number | undefined;
    let flushTimer: number | undefined;
    let regTimer: number | undefined;
    let startTimer: number | undefined;
    let lastFlush = 0;
    let latest = (): HassEntities => ({});
    const unsubs: (() => void)[] = [];
    const flush = () => {
      flushTimer = undefined;
      lastFlush = Date.now();
      if (cancelled) return;
      store.set(latest());
      setReady(true);
    };
    const onChange = () => {
      flushTimer ??= window.setTimeout(flush, Math.max(0, lastFlush + FLUSH_MS - Date.now()));
    };
    const loadAll = () => {
      refreshRegistry();
      loadOverrides();
      loadDecisions();
    };
    /** Nach einem Neustart steht die Verbindung lange vor den Regelungen, manchmal Minuten */
    const checkRunning = async (c: Connection) => {
      window.clearTimeout(startTimer);
      const state = await c.sendMessagePromise<{ state?: string }>({ type: "get_config" }).then((x) => x.state, () => undefined);
      if (cancelled || !c.connected) return;
      // Keine Auskunft heißt „läuft“: Sonst wartete der Assistent ewig
      const up = state !== "NOT_RUNNING" && state !== "STARTING";
      setRunning(up);
      if (!up) startTimer = window.setTimeout(() => void checkRunning(c), 3000);
    };
    setStatus("connecting");
    if (!tries.current) setError(undefined); // bei Wiederholung den letzten Fehler stehen lassen

    if (settings.mode === "demo") {
      load(() => import("./demo")).then(({ startDemo }) => {
        if (cancelled) return;
        demo.current = startDemo((s) => {
          latest = () => s;
          onChange();
        });
        setStatus("connected");
        setRunning(true);
        loadAll();
      });
      return () => {
        cancelled = true;
        window.clearTimeout(flushTimer);
        demo.current?.stop();
        demo.current = null;
      };
    }

    // Verbindung prüfen, sobald die App wieder sichtbar ist: ein gesperrtes Handy kappt sie, ohne dass
    // der Browser es merkt – die Werte stünden sonst still und Befehle gingen ins Leere.
    let pinging = false;
    const check = () => {
      const c = conn.current;
      if (!c?.connected || pinging || document.visibilityState !== "visible") return;
      pinging = true;
      withTimeout(c.ping(), PING_MS, "ping")
        .catch(() => conn.current === c && c.connected && c.reconnect(true))
        .finally(() => (pinging = false));
    };
    const heartbeat = window.setInterval(check, 30_000);
    document.addEventListener("visibilitychange", check);
    window.addEventListener("pageshow", check);
    window.addEventListener("online", check);

    (isAddon ? connectAddon() : connect(settings))
      .then((c) => {
        if (cancelled) return c.close();
        conn.current = c;
        c.addEventListener("disconnected", () => {
          if (cancelled) return;
          setStatus("reconnecting");
          setRunning(undefined);
        });
        c.addEventListener("ready", () => {
          if (cancelled) return;
          setStatus("connected");
          setError(undefined);
          void checkRunning(c);
          // während der Trennung kann sich Registry/Zuordnung geändert haben
          loadAll();
          if (isAddon) refreshAddon();
        });
        // Neuverbindung scheitert an der Anmeldung (Token abgelaufen/widerrufen) – die Bibliothek gibt dann auf
        c.addEventListener("reconnect-error", (_c, err) => {
          if (cancelled) return;
          if (err === ERR_INVALID_AUTH && !isAddon && settings.mode === "auto") clearTokens();
          setError(err === ERR_INVALID_AUTH ? "Anmeldung abgelaufen – bitte neu anmelden" : `Neuverbindung fehlgeschlagen (${errorText(err)})`);
          setStatus("error");
        });
        const keep = (off: () => Promise<void>) => void (cancelled ? off().catch(() => undefined) : unsubs.push(() => void off().catch(() => undefined)));
        const feed = new EntityFeed();
        latest = feed.take;
        c.addEventListener("ready", feed.restart);
        const states = c.subscribeMessage<EntityEvent>((ev) => {
          feed.add(ev);
          onChange();
        }, { type: "subscribe_entities" });
        // ohne Admin-Rechte nur die geladenen Daten
        const listen = <T,>(cb: (ev: T) => void, type: string) => c.subscribeEvents<T>(cb, type).then(keep, () => undefined);
        listen<{ data: { name?: string; message?: string }; time_fired: string }>((ev) => addDecisions([{ ...ev.data, when: Date.parse(ev.time_fired) }]), "logbook_entry");
        // Umbenannt oder angelernt (auch direkt in HA): Räume und Namen von selbst nachziehen
        const registryChanged = () => {
          window.clearTimeout(regTimer);
          regTimer = window.setTimeout(refreshRegistry, 800);
        };
        for (const t of ["area_registry_updated", "device_registry_updated", "entity_registry_updated"]) listen(registryChanged, t);
        tries.current = 0;
        setError(undefined);
        setStatus("connected");
        void checkRunning(c);
        loadAll();
        return states.then(keep);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(errorText(err));
        // Falsches Token/abgelehnte Anmeldung: neu anmelden. Sonst (HA startet neu, Netz weg, Add-on) später nochmal.
        const permanent = !isAddon && typeof err === "number" && err !== ERR_CANNOT_CONNECT;
        if (permanent) {
          if (err === ERR_INVALID_AUTH && settings.mode === "auto") clearTokens();
          tries.current = 0;
          setStatus("error");
          return;
        }
        setStatus("connecting");
        retryTimer = window.setTimeout(() => setRetry((n) => n + 1), Math.min(30_000, 2_000 * 2 ** tries.current++));
      });

    return () => {
      cancelled = true;
      window.clearInterval(heartbeat);
      window.clearTimeout(flushTimer);
      window.clearTimeout(retryTimer);
      window.clearTimeout(regTimer);
      window.clearTimeout(startTimer);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("pageshow", check);
      window.removeEventListener("online", check);
      const c = conn.current;
      conn.current = null;
      // erst abmelden, dann schließen – die Abmeldung einer schon toten Verbindung darf scheitern
      for (const u of unsubs) {
        try {
          u();
        } catch {
          /* egal */
        }
      }
      c?.close();
    };
  }, [settings, addonKnown, isAddon, retry, refreshRegistry, loadOverrides, loadDecisions, addDecisions, refreshAddon]);

  // Ingress-Sitzung abgelaufen: Neuverbinden kann nie klappen → sagen, was hilft, statt ewig „Verbinde neu …“
  useEffect(() => {
    if (!isAddon || (status !== "reconnecting" && status !== "connecting")) return;
    const t = window.setInterval(async () => {
      if (await sessionExpired()) {
        setError("Die Sitzung in Home Assistant ist abgelaufen");
        setStatus("error");
      }
    }, 12_000);
    return () => window.clearInterval(t);
  }, [isAddon, status]);

  const notify = useCallback((text: string, tone: Toast["tone"] = "info", action?: Toast["action"]) => {
    const id = Date.now() + Math.random();
    // dieselbe Meldung nicht stapeln (z. B. Serie von Befehlen ohne Verbindung)
    toastStore.set((t) => [...t.filter((x) => x.text !== text).slice(-2), { id, text, tone, action }]);
    window.setTimeout(() => dismissToast(id), tone === "bad" || action ? 9000 : 4000);
  }, []);

  /** Dienstaufruf mit sichtbarer Fehlermeldung – sonst scheitert eine Bedienung stumm */
  const callService = useCallback(
    async (domain: string, service: string, data?: Record<string, unknown>) => {
      try {
        if (demo.current) return await demo.current.call(domain, service, data);
        if (!conn.current) throw new Error("Nicht mit Home Assistant verbunden");
        await withTimeout(haCallService(conn.current, domain, service, data) as Promise<unknown>, CALL_TIMEOUT_MS, "Home Assistant antwortet nicht");
      } catch (err) {
        const msg = errorText(err);
        const ids = [data?.entity_id ?? []].flat() as string[];
        const names = ids.map((id) => String(store.states[id]?.attributes.friendly_name ?? id)).join(", ");
        notify(`${names || `${domain}.${service}`}: ${msg}`, "bad");
        // Aufrufer ohne eigene Fehlerbehandlung: schon gemeldet, nicht zusätzlich als Konsolenfehler
        throw Object.assign(new Error(msg), { gemeldet: true });
      }
    },
    [notify],
  );

  const setOverride = useCallback(
    async (slot: string, entityId: string | null) => {
      const next = { ...overrides };
      if (entityId) next[slot] = entityId;
      else delete next[slot];
      setOverrides(next);
      try {
        localStorage.setItem(LOCAL_MAPPING_KEY, JSON.stringify(next));
      } catch {
        /* egal */
      }
      if (!demo.current) {
        try {
          await ws({ type: "frontend/set_user_data", key: USER_DATA_KEY, value: next });
        } catch {
          notify("Zuordnung nur auf diesem Gerät gespeichert – Home Assistant hat sie nicht angenommen", "bad");
        }
      }
    },
    [overrides, ws, notify],
  );

  const applySettings = useCallback((s: ConnSettings | null) => {
    tries.current = 0;
    saveSettings(s);
    store.set({});
    decisionStore.set({});
    onReset.forEach((f) => f());
    setReady(false);
    setSettings(s ?? loadSettings());
  }, []);

  const meta = useMemo(() => {
    const m: Record<string, EntityMeta> = {};
    for (const r of regEntities) {
      const dev = r.device_id ? devices[r.device_id] : undefined;
      m[r.entity_id] = {
        area_id: r.area_id ?? dev?.area_id ?? undefined,
        device_id: r.device_id ?? undefined,
        platform: r.platform,
        hidden: !!r.entity_category || !!r.hidden_by,
        ...(r.hidden_by ? { off: true } : {}),
      };
    }
    return m;
  }, [regEntities, devices]);

  // Zuordnung und Räume hängen an der Art der Entitäten, nicht an ihren Messwerten
  const shape = useShape();
  const infoCache = useMemo(() => new WeakMap<HassEntity, EntityInfo>(), [meta, devices]);
  const infos = useMemo(() => buildInfos(store.known, meta, devices, infoCache), [shape, meta, devices, infoCache]);
  const areaName = useCallback((id?: string | null) => areas.find((a) => a.area_id === id)?.name, [areas]);
  const { mapping, source } = useMemo(() => resolveMapping(config, overrides, infos), [config, overrides, infos]);
  const rooms = useMemo(() => resolveRooms(config, infos, areaName), [config, infos, areaName]);

  const value = useMemo<HassCtx>(
    () => ({
      status, error, ready, running, settings, isDemo: settings.mode === "demo", addon, refreshAddon, addonApi, areas, devices, meta, infos, registryAvailable, config,
      mapping, mappingSource: source, overrides, rooms, areaName, callService, notify, ws, subscribe, automationApi, refreshRegistry, setOverride, applySettings,
    }),
    [status, error, ready, running, settings, addon, refreshAddon, areas, devices, meta, infos, registryAvailable, config, mapping, source, overrides, rooms, areaName, callService, notify, ws, subscribe, automationApi, refreshRegistry, setOverride, applySettings],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useHass(): HassCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error("useHass außerhalb des HassProvider");
  return c;
}

/** Entität per Zuordnungsschlüssel ("wallbox.power") oder direkt per entity_id. */
export function useEntity(idOrSlot?: string): HassEntity | undefined {
  const { mapping } = useHass();
  return useEntityById(idOrSlot && (idOrSlot in mapping ? mapping[idOrSlot] : idOrSlot));
}
