import { useEffect, useMemo, useState } from "react";
import { Check, ChevronLeft, ChevronRight, ExternalLink, LoaderCircle, Pointer, Radio, Router, SignalLow, Sun, TriangleAlert, Wifi, Workflow, X, Zap, type LucideIcon } from "lucide-react";
import { errorText, useHass } from "../ha/HassContext";
import { openHomeAssistant } from "../ha/connection";
import type { Area, DeviceInfo } from "../ha/types";
import { AWAY, SURPLUS, type Model } from "../automation";
import { KIND_LABEL, KIND_SHORT, looksTechnical, suggestDevices, type DeviceSuggestion, type Kind } from "../discovery";
import { startDraft } from "../drafts";
import { cleanName, ieeeOf, JOIN_SECONDS, useAdopt, useZigbee, type Joined, type Zigbee } from "../zigbee";
import { store } from "../ha/store";
import { EntityTile } from "../components/controls";
import { RoomSensor } from "../components/RoomSensor";
import { WEAK_LINK } from "../components/feedback";
import { Card, Empty, Segments, Skeleton } from "../components/ui";

const SHORT: Partial<Record<Kind, string>> = { ...KIND_SHORT, motion: "Bewegung", water_leak: "Wassermelder", smoke: "Rauchmelder" };
const FIXED: Kind[] = ["pv", "wallbox", "acthor", "pellet"];

/** „Fenster Büro“, bei Bedarf „Fenster Büro 2“ */
export function proposeName(label: string, room: string | undefined, taken: string[]): string {
  const base = room ? `${label} ${room}` : label;
  const used = new Set(taken.map((t) => t.toLowerCase()));
  if (!used.has(base.toLowerCase())) return base;
  for (let n = 2; ; n++) if (!used.has(`${base} ${n}`.toLowerCase())) return `${base} ${n}`;
}

function useNow(active: boolean) {
  const [now, set] = useState(Date.now);
  useEffect(() => {
    if (!active) return;
    set(Date.now());
    const t = window.setInterval(() => set(Date.now()), 500);
    return () => window.clearInterval(t);
  }, [active]);
  return now;
}

/* --------------------------------------------------------- 1. Verbinden -- */

const STAGE: Record<Joined["stage"], string> = {
  joined: "meldet sich …",
  interview: "wird eingelesen – das kann eine Minute dauern. Batteriegeräte ab und zu kurz drücken.",
  ready: "verbunden",
  failed: "Einlesen abgebrochen. Gerät näher an den Stick halten und den Kopplungsknopf noch einmal drücken.",
};

function ZigbeeCard({ z, onSetup }: { z: Zigbee; onSetup: (deviceId: string) => void }) {
  const { devices, meta, settings, refreshRegistry } = useHass();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string>();
  const now = useNow(!!z.until);
  const left = z.until ? Math.max(0, Math.ceil((z.until - now) / 1000)) : 0;
  const byIeee = useMemo(() => new Map(Object.values(devices).map((d) => [ieeeOf(d)?.toLowerCase(), d])), [devices]);
  // Fertig gekoppelt, aber noch nicht in Home Assistant zu sehen: nachfragen, statt nur auf die Benachrichtigung zu warten
  const missing = z.found.some((j) => j.stage === "ready" && !byIeee.has(j.ieee.toLowerCase()));
  useEffect(() => {
    if (!missing) return;
    const t = window.setInterval(() => void refreshRegistry(), 1500);
    return () => window.clearInterval(t);
  }, [missing, refreshRegistry]);
  const zha = useMemo(() => Object.values(meta).some((m) => m.platform === "zha"), [meta]);
  const run = async (f: () => Promise<void>) => {
    setBusy(true);
    setErr(undefined);
    try {
      await f();
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  if (z.bridge === "suchen") return <Card title="Zigbee" icon={Radio}><Skeleton h={48} /></Card>;
  if (z.bridge !== "online")
    return (
      <Card title="Zigbee" icon={Radio}>
        {zha && z.bridge === "fehlt" ? (
          <>
            <p className="muted">Dein Zigbee läuft über ZHA. Koppeln geht dort, Name und Raum vergibst du danach hier.</p>
            <button type="button" className="btn primary" onClick={() => openHomeAssistant("/config/zha/add", settings.url)}><ExternalLink size={16} /> In Home Assistant koppeln</button>
          </>
        ) : (
          <>
            <p className="note bad">{z.bridge === "offline" ? "Zigbee2MQTT ist gerade aus oder startet neu." : "Zigbee2MQTT antwortet nicht. Läuft die App, und ist die MQTT-Integration in Home Assistant eingerichtet?"}</p>
            <button type="button" className="btn" onClick={z.retry}>Nochmal suchen</button>
          </>
        )}
      </Card>
    );
  return (
    <Card title="Zigbee" icon={Radio} sub="Sensoren, Thermostate, Steckdosen, Lampen">
      {z.until ? (
        <div className="joining" role="status">
          <svg viewBox="0 0 72 72" width="72" height="72" aria-hidden="true">
            <circle cx="36" cy="36" r="32" className="ring" />
            <circle cx="36" cy="36" r="32" className="ring left" pathLength={1} strokeDasharray={`${left / JOIN_SECONDS} 1`} transform="rotate(-90 36 36)" />
            <text x="36" y="42" textAnchor="middle">{left}</text>
          </svg>
          <div>
            <strong>Jetzt koppeln</strong>
            <p className="muted">Kopplungsknopf am Gerät etwa 5 Sekunden drücken, bis es blinkt. Am besten nah am Zigbee-Stick oder an einer Zigbee-Steckdose.</p>
          </div>
        </div>
      ) : (
        <p className="muted">Zwei Minuten lang dürfen sich neue Geräte anmelden. Leg das Gerät bereit und die Batterie ein.</p>
      )}
      {z.found.length > 0 && (
        <ul className="rows">
          {z.found.map((j) => {
            const d = byIeee.get(j.ieee.toLowerCase());
            const own = d?.name_by_user || d?.name || "";
            const named = !!d && !looksTechnical(own, d);
            return (
              <li key={j.ieee}>
                <span className="join-icon" data-stage={j.stage}>{j.stage === "ready" ? <Check size={18} /> : j.stage === "failed" ? <TriangleAlert size={18} /> : <LoaderCircle size={18} className="spin" />}</span>
                <div className="row-text">
                  <strong>{named ? own : [j.vendor, j.model].filter(Boolean).join(" ") || "Neues Gerät"}</strong>
                  <small>{named && j.stage === "ready" ? "eingerichtet" : j.stage === "ready" && !j.supported ? "verbunden, aber Zigbee2MQTT kennt dieses Modell nicht" : j.stage === "ready" && !d ? "Home Assistant legt es an …" : STAGE[j.stage]}</small>
                </div>
                {j.stage === "ready" && d && <button type="button" className={`btn small ${named ? "" : "primary"}`} onClick={() => onSetup(d.id)}>{named ? "Ändern" : "Einrichten"}</button>}
              </li>
            );
          })}
        </ul>
      )}
      {err && <p className="hint bad" role="alert">{err}</p>}
      <div className="btn-row">
        {z.until ? <button type="button" className="btn" disabled={busy} onClick={() => run(z.close)}><X size={16} /> Beenden</button> : <button type="button" className="btn primary" disabled={busy} onClick={() => run(z.open)}>{busy ? <LoaderCircle size={16} className="spin" /> : <Radio size={16} />} {z.found.length ? "Weiteres Gerät koppeln" : "Kopplung starten"}</button>}
      </div>
    </Card>
  );
}

interface Flow {
  flow_id: string;
  handler: string;
  context?: { source?: string; title_placeholders?: { name?: string } };
}

function NetworkCard() {
  const { ws, settings } = useHass();
  const [flows, setFlows] = useState<Flow[]>();
  useEffect(() => {
    let stopped = false;
    const load = () => ws<Flow[]>({ type: "config_entries/flow/progress" }).then((f) => !stopped && setFlows(f.filter((x) => x.context?.source !== "user" && x.context?.source !== "reauth")), () => !stopped && setFlows((o) => o ?? []));
    load();
    // Rückkehr aus Home Assistant: Liste auffrischen
    const on = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", on);
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", on);
    };
  }, [ws]);
  if (!flows) return null;
  return (
    <Card title="WLAN und Netzwerk" icon={Wifi} sub={flows.length ? "Von Home Assistant gefunden" : undefined}>
      {flows.length > 0 ? (
        <ul className="rows compact">
          {flows.map((f) => <li key={f.flow_id}><span className="row-text"><strong>{f.context?.title_placeholders?.name ?? f.handler}</strong>{f.context?.title_placeholders?.name && <small>{f.handler}</small>}</span></li>)}
        </ul>
      ) : (
        <p className="muted">Home Assistant hat im Netzwerk gerade nichts Neues gefunden.</p>
      )}
      <button type="button" className="btn" onClick={() => openHomeAssistant("/config/integrations/dashboard", settings.url)}><ExternalLink size={16} /> In Home Assistant hinzufügen</button>
      <p className="hint">Die Anmeldung am Gerät läuft in Home Assistant. Danach taucht es hier zum Benennen auf.</p>
    </Card>
  );
}

/* ----------------------------------------------------- 2. Name und Raum -- */

function NameStep({ s, z, onDone, onBack }: { s: DeviceSuggestion; z: Zigbee; onDone: (notes: string[]) => void; onBack: () => void }) {
  const { areas, devices, ws, refreshRegistry } = useHass();
  const adopt = useAdopt(z);
  const contact = s.kind === "window" || s.kind === "door";
  const [as, setAs] = useState<"window" | "door">(s.kind === "door" ? "door" : "window");
  const [area, setArea] = useState<string | null>(s.device.area_id ?? s.suggestedArea?.area_id ?? null);
  const [typed, setTyped] = useState<string>();
  const [newRoom, setNewRoom] = useState<string>();
  const [busy, setBusy] = useState<string>();
  const [err, setErr] = useState<string>();
  const label = contact ? SHORT[as]! : SHORT[s.kind] ?? KIND_LABEL[s.kind];
  const others = Object.values(devices).filter((d) => d.id !== s.device.id).map((d) => d.name_by_user || d.name || "");
  const name = typed ?? (s.technical ? proposeName(label, areas.find((a) => a.area_id === area)?.name, others) : s.currentName);
  const clean = cleanName(name);
  const double = others.some((o) => o.toLowerCase() === clean.toLowerCase());

  const addRoom = async () => {
    const n = newRoom?.trim();
    if (!n) return;
    try {
      const old = areas.find((a) => a.name.toLowerCase() === n.toLowerCase());
      const a = old ?? (await ws<Area>({ type: "config/area_registry/create", name: n }));
      if (!old) await refreshRegistry();
      setArea(a.area_id);
      setNewRoom(undefined);
    } catch (e) {
      setErr(`Raum nicht angelegt: ${errorText(e)}`);
    }
  };
  const save = async () => {
    setErr(undefined);
    setBusy("Speichert …");
    try {
      onDone(await adopt({ device: s.device, name: clean, areaId: area, contact: contact ? as : undefined }, setBusy));
    } catch (e) {
      setErr(`Nicht fertig geworden: ${errorText(e)}. Du kannst es einfach noch einmal versuchen.`);
      setBusy(undefined);
    }
  };

  return (
    <>
      <Card title={KIND_LABEL[s.kind]} icon={Radio} sub={[s.device.manufacturer, s.device.model].filter(Boolean).join(" · ")}>
        {contact && <Segments label="Art" value={as} onChange={(v) => setAs(v as "window" | "door")} options={[{ value: "window", label: "Am Fenster" }, { value: "door", label: "An einer Tür" }]} />}
        <div className="field">
          <span>Raum</span>
          <div className="chips" role="radiogroup" aria-label="Raum">
            {areas.map((a) => <button key={a.area_id} type="button" role="radio" aria-checked={area === a.area_id} className="chip" onClick={() => setArea(a.area_id)}>{a.name}</button>)}
            <button type="button" className="chip ghost" aria-expanded={newRoom !== undefined} onClick={() => setNewRoom(newRoom === undefined ? "" : undefined)}>+ Neuer Raum</button>
          </div>
          {newRoom !== undefined && (
            <form className="inline-form" onSubmit={(e) => (e.preventDefault(), void addRoom())}>
              <input className="input" autoFocus aria-label="Name des Raums" placeholder="Name des Raums" value={newRoom} onChange={(e) => setNewRoom(e.target.value)} />
              <button type="submit" className="btn" disabled={!newRoom.trim()}>Anlegen</button>
            </form>
          )}
        </div>
        <label className="field">
          <span>Name</span>
          <input className="input" value={name} maxLength={60} onChange={(e) => setTyped(e.target.value)} />
          {double && <small className="hint bad">Diesen Namen gibt es schon.</small>}
        </label>
        {err && <p className="note bad" role="alert">{err}</p>}
      </Card>
      <div className="save-bar">
        <button type="button" className="btn" disabled={!!busy} onClick={onBack}>Zurück</button>
        <button type="button" className="btn primary" disabled={!!busy || !clean || double} onClick={save}>{busy ? <><LoaderCircle size={16} className="spin" /> {busy}</> : <><Check size={16} /> Fertig</>}</button>
      </div>
    </>
  );
}

/* ------------------------------------------------- 3. Fertig, Vorschläge -- */

/** Funkqualität aus der laufenden Meldung des Geräts – den Sensor dazu gibt es in HA oft nicht */
function Signal({ device }: { device: DeviceInfo }) {
  const { subscribe } = useHass();
  const [lq, setLq] = useState<number>();
  const topic = device.name;
  const zigbee = !!ieeeOf(device);
  useEffect(() => {
    if (!zigbee || !topic) return;
    let off: (() => void) | undefined, stopped = false;
    subscribe<{ payload: string }>({ type: "mqtt/subscribe", topic: `+/${topic}` }, (m) => {
      try {
        const v = Number(JSON.parse(m.payload).linkquality);
        if (Number.isFinite(v)) setLq(v);
      } catch {
        /* keine Gerätemeldung */
      }
    }).then((u) => (stopped ? u() : (off = u)), () => undefined);
    return () => {
      stopped = true;
      off?.();
    };
  }, [subscribe, topic, zigbee]);
  if (lq === undefined) return null;
  return lq < WEAK_LINK
    ? <p className="note"><SignalLow size={16} /> Der Funk ist schwach ({lq} von 255). Eine Zigbee-Steckdose auf halbem Weg verstärkt das Netz.</p>
    : <p className="hint">Funkqualität gut ({lq} von 255).</p>;
}

interface Idea {
  icon: LucideIcon;
  title: string;
  text: string;
  href?: string;
  model?: Partial<Model>;
}

function ideas(s: DeviceSuggestion, room: DeviceSuggestion[]): Idea[] {
  const find = (domain: string, ...dc: string[]) => s.entities.find((e) => e.domain === domain && (!dc.length || dc.includes(e.deviceClass)) && !e.meta?.hidden)?.id;
  const out: Idea[] = [];
  const name = s.currentName;
  if (s.kind === "remote") out.push({ icon: Pointer, title: "Taster belegen", text: "Drücken schaltet ein Licht oder Gerät um", model: { triggers: [{ k: "button", device: s.device.id, press: {} }], actions: [{ k: "do", entity: "", service: "" }] } });
  const contact = find("binary_sensor", "window", "door", "opening");
  if (contact) {
    if (room.some((r) => r.kind === "thermostat")) out.push({ icon: Zap, title: "Fenster offen → Heizung aus", text: "Richtet der Assistent ein („Aktualisieren“)", href: "#/einrichtung" });
    out.push({ icon: Workflow, title: "Meldung, wenn es lange offen ist", text: "Nach 15 Minuten aufs Handy", model: { triggers: [{ k: "state", entity: contact, to: "on", min: 15 }], actions: [{ k: "notify", title: name, message: `${name} steht seit 15 Minuten offen.` }] } });
  }
  const sw = find("light") ?? find("switch");
  if (sw && store.states[SURPLUS]) out.push({ icon: Sun, title: "Mit Sonnenstrom einschalten", text: "Wenn genug PV-Überschuss da ist", model: { triggers: [{ k: "number", entity: SURPLUS, op: "above", value: 1500, min: 10 }], actions: [{ k: "do", entity: sw, service: "turn_on" }] } });
  if (sw && store.states[AWAY]) out.push({ icon: Workflow, title: "Beim Verlassen ausschalten", text: "Wenn „Abwesend“ eingeschaltet wird", model: { triggers: [{ k: "state", entity: AWAY, to: "on", min: 0 }], actions: [{ k: "do", entity: sw, service: "turn_off" }] } });
  const motion = find("binary_sensor", "motion", "occupancy", "presence");
  if (motion) {
    const light = room.flatMap((r) => r.entities).find((e) => e.domain === "light")?.id ?? "";
    out.push({ icon: Workflow, title: "Licht bei Bewegung", text: "Nur wenn es dunkel ist", model: { triggers: [{ k: "state", entity: motion, to: "on", min: 0 }], conditions: [{ k: "dark", dark: true }], actions: [{ k: "do", entity: light, service: light ? "turn_on" : "" }] } });
  }
  const alarm = find("binary_sensor", "moisture", "smoke");
  if (alarm) out.push({ icon: TriangleAlert, title: "Sofort melden", text: "Aufs Handy, sobald er auslöst", model: { triggers: [{ k: "state", entity: alarm, to: "on", min: 0 }], actions: [{ k: "notify", title: name, message: `${name} hat ausgelöst!` }] } });
  const hum = find("sensor", "humidity");
  if (hum) out.push({ icon: Workflow, title: "Ans Lüften erinnern", text: "Wenn die Feuchte über 65 % steigt", model: { triggers: [{ k: "number", entity: hum, op: "above", value: 65, min: 10 }], actions: [{ k: "notify", title: "Lüften", message: `${name}: Luftfeuchte über 65 %.` }] } });
  return out;
}

function DoneStep({ s, all, notes, onAgain }: { s: DeviceSuggestion; all: DeviceSuggestion[]; notes: string[]; onAgain: () => void }) {
  const tiles = s.entities.filter((e) => !e.meta?.hidden && ["light", "switch", "cover", "climate", "fan", "lock", "binary_sensor", "sensor"].includes(e.domain)).slice(0, 6);
  const room = all.filter((x) => x.device.area_id && x.device.area_id === s.device.area_id);
  const list = ideas(s, room);
  // Raumthermometer oder Thermostat dazugekommen: gleich anbieten, beide zu verbinden
  const trvs = (s.kind === "thermostat" ? [s] : s.kind === "climate_sensor" ? room : []).flatMap((x) => x.entities.filter((e) => e.domain === "climate"));
  return (
    <>
      <Card title={`${s.currentName} ist dabei`} icon={Check} tone="battery" sub={s.areaName ?? "Ohne Raum"}>
        {tiles.length > 0 ? <div className="tiles inset">{tiles.map((t) => <EntityTile key={t.id} id={t.id} />)}</div> : <p className="muted">Werte kommen, sobald sich das Gerät das erste Mal meldet.</p>}
        <Signal device={s.device} />
        {s.kind === "thermostat" && <p className="hint">Die Heizzeiten gelten ab sofort auch für dieses Thermostat.</p>}
        {trvs.map((t) => <RoomSensor key={t.id} climate={t.id} />)}
        {(s.kind === "plug" || s.kind === "switch" || s.kind === "light") && ieeeOf(s.device) && <p className="hint"><Router size={14} /> Geräte mit festem Stromanschluss verstärken nebenbei das Zigbee-Netz.</p>}
        {notes.map((n) => <p key={n} className="note">{n}</p>)}
      </Card>
      {list.length > 0 && (
        <section>
          <h2 className="section-title">Gleich etwas daraus machen?</h2>
          <nav className="card list-card" aria-label="Vorschläge">
            {list.map((i) => {
              const inner = <><span className="icon-disc"><i.icon size={18} /></span><span><b>{i.title}</b><small>{i.text}</small></span><ChevronRight size={18} /></>;
              return i.href ? <a key={i.title} className="more-link" href={i.href}>{inner}</a> : <button key={i.title} type="button" className="more-link" onClick={() => startDraft(i.model)}>{inner}</button>;
            })}
          </nav>
        </section>
      )}
      <div className="btn-row"><button type="button" className="btn" onClick={onAgain}>Weiteres Gerät</button><a className="btn primary" href="#/geraete">Zu den Geräten</a></div>
    </>
  );
}

/* ---------------------------------------------------------------- Seite -- */

export function NewDevice() {
  const { infos, devices, areas, registryAvailable } = useHass();
  const z = useZigbee();
  const [current, setCurrent] = useState<string>();
  const [notes, setNotes] = useState<string[]>();
  const list = useMemo(() => suggestDevices(infos, devices, areas), [infos, devices, areas]);
  const unnamed = list.filter((s) => s.technical && s.kind !== "other" && !FIXED.includes(s.kind) && !z.found.some((j) => j.ieee === ieeeOf(s.device)));
  const s = list.find((x) => x.device.id === current);
  const go = (id?: string) => {
    setCurrent(id);
    setNotes(undefined);
  };
  useEffect(() => void window.scrollTo(0, 0), [current, notes]);

  return (
    <div className="view narrow">
      <header className="view-head col">
        <a className="back" href="#/geraete"><ChevronLeft size={18} />Geräte</a>
        <h1>{!current ? "Neues Gerät" : notes ? "Fertig" : "Name und Raum"}</h1>
      </header>
      {!registryAvailable ? (
        <Empty>Geräte anlernen braucht einen Home-Assistant-Benutzer mit Administratorrechten.</Empty>
      ) : current && !s ? (
        <Card><p className="muted"><LoaderCircle size={16} className="spin" /> Das Gerät hat noch keine Werte gemeldet. Batteriegeräte kurz auslösen …</p><button type="button" className="btn" onClick={() => go()}>Zurück</button></Card>
      ) : s && notes ? (
        <DoneStep s={s} all={list} notes={notes} onAgain={() => go()} />
      ) : s ? (
        <NameStep key={s.device.id} s={s} z={z} onDone={setNotes} onBack={() => go()} />
      ) : (
        <>
          <ZigbeeCard z={z} onSetup={go} />
          {unnamed.length > 0 && (
            <Card title="Noch ohne richtigen Namen" sub="Schon verbunden, aber nicht eingerichtet">
              <ul className="rows">
                {unnamed.map((u) => (
                  <li key={u.device.id}>
                    <div className="row-text"><strong>{KIND_LABEL[u.kind]}{u.areaName ? ` · ${u.areaName}` : ""}</strong><small>{u.currentName}</small></div>
                    <button type="button" className="btn small" onClick={() => go(u.device.id)}>Einrichten</button>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          <NetworkCard />
        </>
      )}
    </div>
  );
}
