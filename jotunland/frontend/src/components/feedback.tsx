import { useCallback, useEffect, useState } from "react";
import type { HassEntities } from "home-assistant-js-websocket";
import { ChevronRight, Lock, SignalLow } from "lucide-react";
import { useDecisions, useHass } from "../ha/HassContext";
import { store, useEntityById } from "../ha/store";
import type { EntityMeta } from "../ha/types";
import { relTime } from "../format";
import { Badge } from "./ui";

/** Zeitlimits für die Rückmeldung je Gerät (siehe CONTEXT.md „Rückmeldung“) */
export const WAIT = { schalter: 10_000, thermostat: 15_000, wallbox: 60_000 } as const;

interface Pending {
  check: (e: HassEntities) => boolean;
  until: number;
  value: unknown;
}

/**
 * Befehl mit Rückmeldung: zeigt den gewünschten Wert, bis das Gerät selbst ihn meldet.
 * Kommt bis zum Zeitlimit nichts, springt die Anzeige auf den echten Wert zurück.
 */
export function useConfirm<V>() {
  const { callService } = useHass();
  const [pending, setPending] = useState<Pending | null>(null);
  const [timedOut, setTimedOut] = useState(false);

  useEffect(() => {
    if (!pending) return;
    const test = () => pending.check(store.states) && setPending((p) => (p === pending ? null : p));
    test();
    const unsub = store.subscribe(test);
    const t = window.setTimeout(() => {
      setPending(null);
      setTimedOut(true);
    }, pending.until - Date.now());
    return () => {
      unsub();
      window.clearTimeout(t);
    };
  }, [pending]);

  useEffect(() => {
    if (!timedOut) return;
    const t = window.setTimeout(() => setTimedOut(false), 8000);
    return () => window.clearTimeout(t);
  }, [timedOut]);

  /** Beliebige Befehlsfolge mit Rückmeldung */
  const run = useCallback(async (value: V, check: (e: HassEntities) => boolean, ms: number, action: () => Promise<unknown>) => {
    setTimedOut(false);
    const mine: Pending = { check, until: Date.now() + ms, value };
    setPending(mine);
    try {
      await action();
    } catch {
      setPending((p) => (p === mine ? null : p)); // Fehler meldet callService schon als Hinweis
    }
  }, []);

  const send = useCallback(
    (value: V, check: (e: HassEntities) => boolean, ms: number, domain: string, service: string, data?: Record<string, unknown>) =>
      run(value, check, ms, () => callService(domain, service, data)),
    [callService, run],
  );

  return { sending: !!pending, value: pending?.value as V | undefined, timedOut, send, run };
}

/** Zigbee-Funkqualität (linkquality 0–255) darunter gilt als schwach */
export const WEAK_LINK = 40;

// device_id → sensor.…_linkquality, einmal je Registry-Stand
const lqIndex = new WeakMap<Record<string, EntityMeta>, Map<string, string>>();
function lqSensors(meta: Record<string, EntityMeta>) {
  let m = lqIndex.get(meta);
  if (!m) {
    m = new Map();
    for (const [id, x] of Object.entries(meta)) if (x.device_id && id.startsWith("sensor.") && id.endsWith("_linkquality")) m.set(x.device_id, id);
    lqIndex.set(meta, m);
  }
  return m;
}

/**
 * Funk eines Geräts: Sensor …_linkquality am selben Gerät (Zigbee2MQTT) oder Attribut `linkquality`.
 * Der Sensor ist in HA oft deaktiviert – dann ist `lq` undefined und wir raten nicht.
 */
export function linkOf(states: HassEntities, meta: Record<string, EntityMeta>, entityId: string) {
  const dev = meta[entityId]?.device_id;
  const sensor = dev ? states[lqSensors(meta).get(dev) ?? ""] : undefined;
  const e = states[entityId];
  const raw = sensor && sensor.state !== "unavailable" && sensor.state !== "unknown" ? sensor.state : e?.attributes.linkquality;
  const lq = raw == null || raw === "" || !Number.isFinite(Number(raw)) ? undefined : Number(raw);
  const offline = e?.state === "unavailable" || sensor?.state === "unavailable";
  return { lq, offline, weak: !offline && lq !== undefined && lq < WEAK_LINK };
}

export function useLink(entityId?: string) {
  const { meta } = useHass();
  const dev = entityId ? meta[entityId]?.device_id : undefined;
  useEntityById(entityId);
  useEntityById(dev ? lqSensors(meta).get(dev) : undefined);
  return entityId ? linkOf(store.states, meta, entityId) : { lq: undefined, offline: false, weak: false };
}

/** Kleines Schild „Funk schwach“ für Thermostat-/Gerätekarten – nur bei bekanntem, schwachem Funk */
export function LinkBadge({ entity }: { entity?: string }) {
  const { lq, weak } = useLink(entity);
  if (!weak) return null;
  return <Badge tone="warn"><SignalLow size={12} /><span title={`Funkqualität ${lq}/255`}>Funk schwach</span></Badge>;
}

/** Kleiner Hinweis neben dem Bedienelement: „wird gesendet …“ / „keine Rückmeldung – Grund“ / Sperre */
export function Fb({ fb, blocked, entity }: { fb: { sending: boolean; timedOut: boolean }; blocked?: string; entity?: string }) {
  const link = useLink(entity);
  if (blocked) return <span className="fb blocked"><Lock size={13} /> gesperrt: {blocked}</span>;
  if (fb.sending) return <span className="fb sending" role="status">wird gesendet …</span>;
  if (fb.timedOut) {
    // Befehl ging an HA raus, das Gerät hat ihn aber nicht gemeldet – sagen, woran es wahrscheinlich liegt
    const why = link.offline ? "Gerät offline" : link.weak ? `keine Rückmeldung – Funk schwach (${link.lq}/255)` : "keine Rückmeldung vom Gerät";
    return <span className="fb bad" role="status">{why}</span>;
  }
  return null;
}

/** Zeichnet jede Minute neu, damit „vor 3 min“ weiterläuft */
export function useMinute() {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => tick((n) => n + 1), 60_000);
    return () => window.clearInterval(t);
  }, []);
}

/** Statuszeile: letzte Entscheidung der Regelung mit Grund. Messwerte dahinter stehen klein darunter. */
export function StatusLine({ name, title }: { name: string; title?: string }) {
  const d = useDecisions()[name];
  useMinute();
  if (!d) return null;
  // „Sollwert 1200 → 900 W · Überschuss … · Netz …“ → Kern zuerst, Messwerte leiser
  const [main, ...rest] = d.message.split(" · ");
  return (
    <a className="status-line" href="#/verlauf" title={d.message}>
      <span className="status-text">
        {title && <small className="status-name">{title}</small>}
        <span>{main}</span>
        {rest.length > 0 && <small>{rest.join(" · ")}</small>}
      </span>
      <time>{relTime(new Date(d.when).toISOString())}</time>
      <ChevronRight size={16} />
    </a>
  );
}
