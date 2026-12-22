import { useMemo } from "react";
import type { HassEntities } from "home-assistant-js-websocket";
import { useHass } from "./ha/HassContext";
import { useStates } from "./ha/store";
import { name, unavailable } from "./format";
import type { EntityInfo } from "./discovery";
import type { Mapping, RoomConfig } from "./config";

export interface Alert {
  id: string;
  tone: "bad" | "warn" | "info";
  title: string;
  text: string;
  /** Entität, die beim Antippen aufgeht */
  entity?: string;
  /** Raum (Thermostat), der beim Antippen aufgeht */
  room?: string;
}

const LOW_BATTERY = 15;

/** Welche Entitäten überhaupt Hinweise auslösen können – hängt nur an der Geräteliste */
export function watchList(infos: EntityInfo[], mapping: Mapping) {
  const pick = (domain: string, dc: string) => infos.filter((i) => i.domain === domain && i.deviceClass === dc && i.id !== mapping["energy.battery_soc"]);
  return {
    windows: pick("binary_sensor", "window").map((i) => i.id),
    smoke: [...pick("binary_sensor", "smoke"), ...pick("binary_sensor", "gas"), ...pick("binary_sensor", "carbon_monoxide")].map((i) => i.id),
    water: pick("binary_sensor", "moisture").map((i) => i.id),
    // Handys, Tablets und die Hausbatterie melden auch „battery“ – die gehören nicht hierher
    battery: pick("sensor", "battery").filter((i) => i.unit === "%" && i.meta?.platform !== "mobile_app" && !/encharge|envoy|enphase|speicher|wallbox/.test(i.text)).map((i) => i.id),
    batteryLow: pick("binary_sensor", "battery").map((i) => i.id),
  };
}

/** Was gerade Aufmerksamkeit braucht, das Wichtigste zuerst */
export function findAlerts(s: HassEntities, watch: ReturnType<typeof watchList>, mapping: Mapping, rooms: RoomConfig[], label: (id: string) => string): Alert[] {
  const out: Alert[] = [];
  const on = (id?: string) => !!id && s[id]?.state === "on";
  for (const id of watch.smoke.filter(on)) out.push({ id, tone: "bad", title: "Rauch oder Gas erkannt", text: label(id), entity: id });
  for (const id of watch.water.filter(on)) out.push({ id, tone: "bad", title: "Wasser erkannt", text: label(id), entity: id });
  const fault = mapping["pellet.error"];
  if (on(fault)) out.push({ id: fault!, tone: "bad", title: "Kessel meldet eine Störung", text: "Am Fröling-Display steht der genaue Grund", entity: fault });

  const dead = rooms.filter((r) => s[r.climate] && unavailable(s[r.climate]));
  if (dead.length) out.push({ id: "offline", tone: "warn", title: dead.length === 1 ? "Thermostat nicht erreichbar" : `${dead.length} Thermostate nicht erreichbar`, text: dead.map((r) => r.name).join(", "), room: dead[0].climate });

  const windows = [...new Set([...rooms.flatMap((r) => r.window ?? []), ...watch.windows])].filter(on);
  if (windows.length) {
    const room = (id: string) => rooms.find((r) => r.window === id);
    out.push({ id: "fenster", tone: "info", title: windows.length === 1 ? "Fenster offen" : `${windows.length} Fenster offen`, text: windows.map((id) => room(id)?.name ?? label(id).replace(/^fenster\s+/i, "")).join(", "), room: room(windows[0])?.climate, entity: windows[0] });
  }

  const low = [
    ...watch.battery.filter((id) => s[id] && s[id].state !== "" && Number(s[id].state) < LOW_BATTERY).map((id) => ({ id, text: `${label(id).replace(/\s*(batterie|battery)$/i, "")} (${Math.round(Number(s[id].state))} %)` })),
    ...watch.batteryLow.filter(on).map((id) => ({ id, text: label(id).replace(/\s*(batterie|battery)$/i, "") })),
  ];
  if (low.length) out.push({ id: "batterien", tone: "warn", title: low.length === 1 ? "Batterie fast leer" : `${low.length} Batterien fast leer`, text: low.slice(0, 3).map((l) => l.text).join(", ") + (low.length > 3 ? " …" : ""), entity: low[0].id });
  return out;
}

export function useAlerts(): Alert[] {
  const { infos, mapping, rooms } = useHass();
  const watch = useMemo(() => watchList(infos, mapping), [infos, mapping]);
  return useStates(
    (s) => findAlerts(s, watch, mapping, rooms, (id) => name(s[id], id)),
    (a, b) => a.length === b.length && a.every((x, i) => x.id === b[i].id && x.title === b[i].title && x.text === b[i].text),
  );
}
