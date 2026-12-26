import { PRICES, SUN, type PriceDays, type SunPlan } from "../cheap";
import { addDays } from "../history";
import { HOLIDAY_OPTIONS, holidays } from "../holidays";
import { BOOST, dayKey, heatingAt, HOLIDAYS, holidaysOf, HOUSE_IDS, HOUSE_WEEKEND, MANUAL, modeOf, OWN, planIdsOf, type PlanEntry, weekendIdsOf, type Span } from "../roomPlan";
import { isDimmable } from "../dim";
import { draftStore } from "../drafts";
import type { HassEntities, HassEntity } from "home-assistant-js-websocket";
import type { Area, DeviceInfo, RegEntity } from "./types";

/**
 * Simuliertes Zuhause für den Demo-Modus (?demo in der URL oder im Einrichtungsdialog).
 * Die entity_ids ähneln denen der echten Integrationen, damit die automatische
 * Zuordnung sichtbar funktioniert.
 */

const now = () => new Date().toISOString();

function e(entity_id: string, state: string | number, attributes: Record<string, unknown> = {}): HassEntity {
  const t = now();
  return {
    entity_id,
    state: String(state),
    attributes: { friendly_name: entity_id, ...attributes },
    last_changed: t,
    last_updated: t,
    context: { id: "demo", user_id: null, parent_id: null },
  };
}

const thermostat = (id: string, name: string, cur: number, target: number) =>
  e(`climate.${id}`, "heat", {
    friendly_name: name,
    current_temperature: cur,
    temperature: target,
    min_temp: 5,
    max_temp: 30,
    target_temp_step: 0.5,
    hvac_modes: ["heat", "auto", "off"],
    hvac_action: cur < target ? "heating" : "idle",
  });

export const demoAreas: Area[] = [
  { area_id: "wohnzimmer", name: "Wohnzimmer" },
  { area_id: "kueche", name: "Küche" },
  { area_id: "schlafzimmer", name: "Schlafzimmer" },
  { area_id: "bad", name: "Bad" },
  { area_id: "technik", name: "Technikraum" },
  { area_id: "garage", name: "Garage" },
];

// Bewusst teils "technische" Namen und fehlende Räume, wie frisch angelernte Zigbee-Geräte.
const DEVICES: (DeviceInfo & { platform: string; entities: string[] })[] = [
  { id: "d_envoy", name: "Envoy 122301", manufacturer: "Enphase", model: "Envoy-S Metered", area_id: "technik", platform: "enphase_envoy", entities: ["sensor.envoy_122301_current_power_production", "sensor.envoy_122301_energy_production_today", "sensor.envoy_122301_current_power_consumption", "sensor.envoy_122301_current_net_power_consumption"] },
  { id: "d_encharge", name: "Encharge 482231", manufacturer: "Enphase", model: "Encharge", area_id: "technik", platform: "enphase_envoy", entities: ["sensor.envoy_122301_battery", "sensor.encharge_482231_power"] },
  { id: "d_goe", name: "go-eCharger 204512", manufacturer: "go-e", model: "Gemini flex 11kW", area_id: null, platform: "goecharger_api2", entities: ["sensor.wallbox_status", "sensor.wallbox_leistung", "sensor.wallbox_geladen_session", "switch.wallbox_laden", "number.wallbox_ladestrom_ampere"] },
  { id: "d_thor", name: "AC THOR 9s", manufacturer: "my-PV", model: "AC•THOR 9s", area_id: "technik", platform: "mypv", entities: ["sensor.ac_thor_leistung", "sensor.ac_thor_temperatur", "input_boolean.ac_thor_manual_override", "input_boolean.ac_thor_surplus_enabled", "input_number.ac_thor_manual_setpoint_w", "input_number.ac_thor_max_temp_messwert", "input_number.ac_thor_battery_min_soc", "binary_sensor.ac_thor_speicher_voll"] },
  { id: "d_froeling", name: "Fröling P4", manufacturer: "Fröling", model: "Lambdatronic P 3200", area_id: "technik", platform: "froeling_connect", entities: ["sensor.froeling_kesselzustand", "sensor.froeling_kesseltemperatur", "sensor.froeling_puffer_oben", "sensor.froeling_puffer_unten", "sensor.aussentemperatur", "sensor.froeling_pelletvorrat", "binary_sensor.froeling_stoerung"] },
  { id: "d_trv1", name: "0x00158d0004a1b2c3", manufacturer: "_TZE200_ckud7u2l", model: "TS0601", area_id: "wohnzimmer", platform: "mqtt", entities: ["climate.wohnzimmer", "number.wohnzimmer_external_temperature_input", "select.wohnzimmer_temperature_sensor_select"] },
  { id: "d_trv2", name: "Thermostat Küche", manufacturer: "Bosch", model: "BTH-RA", area_id: "kueche", platform: "zha", entities: ["climate.kueche"] },
  { id: "d_trv3", name: "TS0601_thermostat", manufacturer: "_TZE200_hue3yfsn", model: "TS0601", area_id: null, platform: "zha", entities: ["climate.schlafzimmer"] },
  { id: "d_trv4", name: "Thermostat Bad", manufacturer: "Danfoss", model: "eTRV0100", area_id: "bad", platform: "zha", entities: ["climate.bad"] },
  { id: "d_win1", name: "lumi.sensor_magnet.aq2", manufacturer: "LUMI", model: "lumi.sensor_magnet.aq2", area_id: "wohnzimmer", platform: "zha", entities: ["binary_sensor.fenster_wohnzimmer"] },
  { id: "d_win2", name: "0x00158d00045d6e7f", manufacturer: "LUMI", model: "lumi.sensor_magnet.aq2", area_id: null, platform: "zha", entities: ["binary_sensor.fenster_schlafzimmer"] },
  { id: "d_win3", name: "Fenster Bad", manufacturer: "Aqara", model: "MCCGQ11LM", area_id: "bad", platform: "zha", entities: ["binary_sensor.fenster_bad"] },
  { id: "d_hum", name: "SNZB-02", manufacturer: "SONOFF", model: "SNZB-02", area_id: "bad", platform: "zha", entities: ["sensor.bad_luftfeuchtigkeit"] },
  { id: "d_temp", name: "Temperatur Wohnzimmer", manufacturer: "Aqara", model: "WSDCGQ11LM", area_id: "wohnzimmer", platform: "zha", entities: ["sensor.wohnzimmer_temperatur"] },
  { id: "d_l1", name: "IKEA of Sweden TRADFRI bulb E27 WS", manufacturer: "IKEA of Sweden", model: "TRADFRI bulb E27 WS opal 980lm", area_id: "wohnzimmer", platform: "zha", entities: ["light.wohnzimmer_decke"] },
  { id: "d_l2", name: "Stehlampe", manufacturer: "Philips", model: "LCA001", area_id: "wohnzimmer", platform: "zha", entities: ["light.wohnzimmer_stehlampe"] },
  { id: "d_l3", name: "Küchenlicht", manufacturer: "IKEA of Sweden", model: "TRADFRI Driver 30W", area_id: "kueche", platform: "zha", entities: ["light.kueche"] },
  { id: "d_l4", name: "Nachttisch", manufacturer: "Innr", model: "RB 285 C", area_id: "schlafzimmer", platform: "zha", entities: ["light.schlafzimmer"] },
  { id: "d_plug", name: "S26R2ZB", manufacturer: "SONOFF", model: "S26R2ZB", area_id: "kueche", platform: "zha", entities: ["switch.kaffeemaschine", "sensor.kaffeemaschine_leistung"] },
  { id: "d_rollo", name: "Rollo Wohnzimmer", manufacturer: "Ubisys", model: "J1", area_id: "wohnzimmer", platform: "zha", entities: ["cover.wohnzimmer_rollo"] },
  { id: "d_btn1", name: "Taster Flur", manufacturer: "SONOFF", model: "Wireless button", area_id: null, platform: "mqtt", entities: ["sensor.taster_flur_batterie"] },
  { id: "d_btn2", name: "Fernbedienung Wohnzimmer", manufacturer: "IKEA", model: "STYRBAR remote control", area_id: "wohnzimmer", platform: "mqtt", entities: ["sensor.fernbedienung_wohnzimmer_batterie"] },
];

const PRESSES: Record<string, string[]> = {
  d_btn1: ["single", "double", "long"],
  "d_0x00124b002c4d5e6f": ["single", "double", "long"],
  d_btn2: ["on", "off", "brightness_move_up", "brightness_move_down", "brightness_stop", "arrow_left_click", "arrow_right_click"],
};

export interface DemoRegistry {
  devices: DeviceInfo[];
  entities: RegEntity[];
}

function initialRegistry(): DemoRegistry {
  return {
    devices: DEVICES.map(({ platform: _p, entities: _e, ...d }) => ({ ...d })),
    entities: [
      ...DEVICES.flatMap((d) => d.entities.map((entity_id) => ({ entity_id, device_id: d.id, platform: d.platform, area_id: null, ...(/external_temp|sensor_select/.test(entity_id) ? { entity_category: "config" } : {}) }))),
      { entity_id: "sensor.nord_pool_ger_aktueller_preis", device_id: null, platform: "nordpool", area_id: null },
    ],
  };
}

function initialStates(): HassEntities {
  const list: HassEntity[] = [
    e("sensor.envoy_122301_current_power_production", 5230, { friendly_name: "Envoy Aktuelle Produktion", unit_of_measurement: "W", device_class: "power" }),
    e("sensor.envoy_122301_energy_production_today", 21.4, { friendly_name: "Envoy Produktion heute", unit_of_measurement: "kWh", device_class: "energy" }),
    e("sensor.envoy_122301_current_power_consumption", 1480, { friendly_name: "Envoy Aktueller Verbrauch", unit_of_measurement: "W", device_class: "power" }),
    e("sensor.envoy_122301_current_net_power_consumption", -2550, { friendly_name: "Envoy Netz", unit_of_measurement: "W", device_class: "power" }),

    e("sensor.envoy_122301_battery", 78, { friendly_name: "Envoy Batterie", unit_of_measurement: "%", device_class: "battery" }),
    e("sensor.encharge_482231_power", -1200, { friendly_name: "Encharge Leistung", unit_of_measurement: "W", device_class: "power" }),

    e("sensor.taster_flur_batterie", 91, { friendly_name: "Taster Flur Batterie", unit_of_measurement: "%", device_class: "battery" }),
    e("sensor.fernbedienung_wohnzimmer_batterie", 64, { friendly_name: "Fernbedienung Wohnzimmer Batterie", unit_of_measurement: "%", device_class: "battery" }),
    e("sensor.wallbox_status", "Lädt", { friendly_name: "Wallbox Status" }),
    e("sensor.wallbox_leistung", 0, { friendly_name: "Wallbox Leistung", unit_of_measurement: "W", device_class: "power" }),
    e("sensor.wallbox_geladen_session", 7.8, { friendly_name: "Wallbox geladen", unit_of_measurement: "kWh", device_class: "energy" }),
    e("switch.wallbox_laden", "on", { friendly_name: "Wallbox Laden" }),
    e("number.wallbox_ladestrom_ampere", 10, { friendly_name: "Wallbox Ladestrom", min: 6, max: 16, step: 1, unit_of_measurement: "A" }),

    e("sensor.ac_thor_leistung", 900, { friendly_name: "AC THOR Leistung", unit_of_measurement: "W", device_class: "power" }),
    e("sensor.ac_thor_temperatur", 54.5, { friendly_name: "Warmwasser", unit_of_measurement: "°C", device_class: "temperature" }),
    e("input_boolean.ac_thor_manual_override", "off", { friendly_name: "AC Thor Handbetrieb" }),
    e("input_boolean.ac_thor_surplus_enabled", "on", { friendly_name: "AC Thor PV-Überschuss automatisch" }),
    e("input_number.ac_thor_manual_setpoint_w", 3000, { friendly_name: "AC Thor Handbetrieb Leistung", min: 0, max: 9000, step: 100, unit_of_measurement: "W", mode: "slider" }),
    e("input_number.ac_thor_auto_sollwert_w", 900, { friendly_name: "AC Thor Sollwert (automatisch)", min: 0, max: 9000, step: 50, unit_of_measurement: "W", mode: "box" }),
    e("input_number.ac_thor_max_temp_messwert", 60, { friendly_name: "AC Thor Abschalten ab (Messwert)", min: 40, max: 75, step: 1, unit_of_measurement: "°C" }),
    e("input_number.ac_thor_battery_min_soc", 90, { friendly_name: "AC Thor Batterie-Vorrang bis", min: 0, max: 100, step: 5, unit_of_measurement: "%" }),
    e("binary_sensor.ac_thor_speicher_voll", "off", { friendly_name: "AC THOR Speicher voll" }),

    e("sensor.froeling_kesselzustand", "Heizen", { friendly_name: "Kesselzustand" }),
    e("sensor.froeling_kesseltemperatur", 71, { friendly_name: "Kesseltemperatur", unit_of_measurement: "°C", device_class: "temperature" }),
    e("sensor.froeling_puffer_oben", 66, { friendly_name: "Puffer oben", unit_of_measurement: "°C", device_class: "temperature" }),
    e("sensor.froeling_puffer_unten", 41, { friendly_name: "Puffer unten", unit_of_measurement: "°C", device_class: "temperature" }),
    e("sensor.aussentemperatur", 8.5, { friendly_name: "Außentemperatur", unit_of_measurement: "°C", device_class: "temperature" }),
    e("sensor.froeling_pelletvorrat", 38, { friendly_name: "Pelletvorrat", unit_of_measurement: "%" }),
    e("binary_sensor.froeling_stoerung", "off", { friendly_name: "Kessel Störung", device_class: "problem" }),

    thermostat("wohnzimmer", "Wohnzimmer", 21.2, 21.5),
    e("number.wohnzimmer_external_temperature_input", 0, { friendly_name: "Externe Temperatur", min: 0, max: 99.9, step: 0.1, unit_of_measurement: "°C" }),
    e("select.wohnzimmer_temperature_sensor_select", "local_temperature", { friendly_name: "Temperaturfühler", options: ["local_temperature", "remote_temperature", "remote_source_offline"] }),
    thermostat("kueche", "Küche", 20.1, 20),
    thermostat("schlafzimmer", "Schlafzimmer", 18.4, 18),
    thermostat("bad", "Bad", 21.8, 23),

    e("light.wohnzimmer_decke", "on", { friendly_name: "Deckenlicht", brightness: 180, supported_color_modes: ["color_temp"], color_temp_kelvin: 2700, min_color_temp_kelvin: 2200, max_color_temp_kelvin: 5000 }),
    e("light.wohnzimmer_stehlampe", "off", { friendly_name: "Stehlampe", supported_color_modes: ["brightness"] }),
    e("light.kueche", "off", { friendly_name: "Küchenlicht", supported_color_modes: ["onoff"] }),
    e("light.schlafzimmer", "off", { friendly_name: "Nachttisch", supported_color_modes: ["brightness"] }),
    e("switch.kaffeemaschine", "off", { friendly_name: "Kaffeemaschine" }),
    e("sensor.kaffeemaschine_leistung", 0, { friendly_name: "Kaffeemaschine Leistung", unit_of_measurement: "W", device_class: "power" }),
    e("cover.wohnzimmer_rollo", "open", { friendly_name: "Rollo", current_position: 100 }),
    e("binary_sensor.fenster_wohnzimmer", "off", { friendly_name: "Fenster Wohnzimmer", device_class: "window" }),
    e("binary_sensor.fenster_schlafzimmer", "on", { friendly_name: "Fenster Schlafzimmer", device_class: "window" }),
    e("binary_sensor.fenster_bad", "off", { friendly_name: "Fenster Bad", device_class: "window" }),
    e("sensor.bad_luftfeuchtigkeit", 64, { friendly_name: "Luftfeuchtigkeit Bad", unit_of_measurement: "%", device_class: "humidity" }),
    e("sensor.wohnzimmer_temperatur", 21.2, { friendly_name: "Temperatur Wohnzimmer", unit_of_measurement: "°C", device_class: "temperature" }),
    e("sensor.keller_sensor_temperature", 14.6, { friendly_name: "Keller Sensor Temperatur", unit_of_measurement: "°C", device_class: "temperature" }),
    e("sensor.keller_sensor_humidity", 58, { friendly_name: "Keller Sensor Luftfeuchtigkeit", unit_of_measurement: "%", device_class: "humidity" }),
    e("sensor.jotunland_heizplan", "aktiv", { friendly_name: "Jotunland Heizplan", plan: {} }),
    e("sensor.jotunland_pv_ueberschuss", 0, { friendly_name: "Jotunland PV Ueberschuss", unit_of_measurement: "W", device_class: "power" }),
    e("binary_sensor.flur_bewegung", "off", { friendly_name: "Bewegung Flur", device_class: "motion" }),
    e("sun.sun", "above_horizon", { friendly_name: "Sonne" }),
    e("person.alex", "home", { friendly_name: "Alex" }),
    e("person.kim", "home", { friendly_name: "Kim" }),
    e("zone.home", 2, { friendly_name: "Zuhause", persons: ["person.alex", "person.kim"] }),
    e("weather.forecast_home", "partlycloudy", { friendly_name: "Zuhause", temperature: 9.4, temperature_unit: "°C", cloud_coverage: 40, supported_features: 3 }),
    e("sensor.nord_pool_ger_aktueller_preis", 0.0843, { friendly_name: "Nord Pool GER Aktueller Preis", unit_of_measurement: "EUR/kWh", state_class: "measurement" }),
    e(PRICES, "unknown", { friendly_name: "Jotunland Strompreise", device_class: "date", tage: {}, start: Date.now() / 1000 - 260_000 }),
    e(SUN, "unknown", { friendly_name: "Jotunland Sonne", unit_of_measurement: "kWh", fassungen: [] }),

    e("input_boolean.jotunland_abwesend", "off", { friendly_name: "Abwesend", icon: "mdi:airplane" }),
    e("input_boolean.jotunland_sommerbetrieb", "off", { friendly_name: "Sommerbetrieb (Pellets aus)" }),
    e("input_select.jotunland_wallbox_modus", "PV-Überschuss", { friendly_name: "Wallbox Lademodus", options: ["Aus", "Sofort", "PV-Überschuss", "Min + PV"] }),
    e("input_number.jotunland_wallbox_min_ampere", 6, { friendly_name: "Wallbox min. Strom", min: 6, max: 16, step: 1, unit_of_measurement: "A", mode: "slider" }),
    e("input_number.jotunland_wallbox_max_ampere", 16, { friendly_name: "Wallbox max. Strom", min: 6, max: 32, step: 1, unit_of_measurement: "A", mode: "slider" }),
    e("input_number.jotunland_wallbox_phasen", 3, { friendly_name: "Wallbox Phasen", min: 1, max: 3, step: 1, mode: "box" }),
    e("input_number.jotunland_komfort_temperatur", 21.5, { friendly_name: "Komforttemperatur", min: 16, max: 25, step: 0.5, unit_of_measurement: "°C", mode: "slider" }),
    e("input_number.jotunland_eco_temperatur", 18, { friendly_name: "Absenktemperatur", min: 12, max: 21, step: 0.5, unit_of_measurement: "°C", mode: "slider" }),
    e("input_number.jotunland_batterie_vorrang", 90, { friendly_name: "Batterie-Vorrang bis", min: 0, max: 100, step: 5, unit_of_measurement: "%", mode: "slider" }),
    e("input_number.jotunland_warmwasser_minimum", 45, { friendly_name: "Warmwasser Minimum", min: 35, max: 60, step: 1, unit_of_measurement: "°C", mode: "slider" }),
    e("input_datetime.jotunland_heizen_start", "06:00:00", { friendly_name: "Heizen ab", has_date: false, has_time: true }),
    e("input_datetime.jotunland_heizen_ende", "22:00:00", { friendly_name: "Absenken ab", has_date: false, has_time: true }),
    e("input_boolean.jotunland_wochenende", "off", { friendly_name: "Am Wochenende andere Heizzeiten" }),
    e("input_datetime.jotunland_wochenende_start", "08:00:00", { friendly_name: "Heizen ab (Wochenende)", has_date: false, has_time: true }),
    e("input_datetime.jotunland_wochenende_ende", "23:00:00", { friendly_name: "Absenken ab (Wochenende)", has_date: false, has_time: true }),
    e(HOLIDAYS.wahl, HOLIDAY_OPTIONS[0], { friendly_name: "Feiertage wie Wochenende", options: HOLIDAY_OPTIONS }),
    e(HOLIDAYS.liste, "", { friendly_name: "Jotunland Feiertage", tage: {} }),

    e("automation.jotunland_wallbox_pv_ueberschuss", "on", { id: "jotunland_wallbox_pv_ueberschuss", friendly_name: "Wallbox: PV-Überschussladen", last_triggered: now() }),
    e("automation.jotunland_heizzeiten", "on", { id: "jotunland_heizzeiten", friendly_name: "Heizung: Heizzeiten", last_triggered: lastRun("jotunland_heizzeiten") }),
    e("automation.jotunland_abwesenheit", "on", { id: "jotunland_abwesenheit", friendly_name: "Heizung: Abwesenheit", last_triggered: null }),
    e("automation.jotunland_fenster_wohnzimmer", "on", { id: "jotunland_fenster_wohnzimmer", friendly_name: "Fenster offen → Wohnzimmer aus", last_triggered: lastRun("jotunland_fenster_wohnzimmer") }),
    e("automation.jotunland_wallbox_pv_pause", "on", { id: "jotunland_wallbox_pv_pause", friendly_name: "Wallbox: Pause bei zu wenig Sonne", last_triggered: null }),
    e("automation.jotunland_pelletvorrat_niedrig", "on", { id: "jotunland_pelletvorrat_niedrig", friendly_name: "Pelletkessel: Vorrat niedrig", last_triggered: null }),
    e("automation.jotunland_pellet_stoerung", "on", { id: "jotunland_pellet_stoerung", friendly_name: "Pelletkessel: Störung melden", last_triggered: null }),
    e("automation.jotunland_warmwasser_nachheizen", "off", { id: "jotunland_warmwasser_nachheizen", friendly_name: "Warmwasser: Pellet-Nachheizung", last_triggered: null }),
    e("script.jotunland_alles_aus", "off", { friendly_name: "Alles aus (Verlassen)" }),
    e("script.jotunland_heizung_boost", "off", { friendly_name: "Heizung Boost 1 h" }),
    e("script.jotunland_auto_sofort_laden", "off", { friendly_name: "Auto sofort laden" }),
  ];
  return Object.fromEntries(list.map((x) => [x.entity_id, x]));
}

export interface DemoHome {
  call(domain: string, service: string, data?: Record<string, unknown>): Promise<void>;
  /** Teilmenge der WebSocket-API (Registries, Benutzerdaten) */
  ws<T>(msg: Record<string, unknown>): Promise<T>;
  subscribe<T>(msg: Record<string, unknown>, cb: (ev: T) => void): Promise<() => void>;
  automation(method: string, id: string, body?: Record<string, unknown>): Promise<unknown>;
  stop(): void;
}

/** Geräte, die sich in der Demo beim Anlernen nacheinander melden */
const JOINING = [
  { ieee: "0x00124b002a1b3c4d", vendor: "SONOFF", model: "SNZB-04P", description: "Contact sensor", entity: "binary_sensor", suffix: "contact", attributes: { device_class: "door", friendly_name: "0x00124b002a1b3c4d Kontakt" }, state: "off" },
  { ieee: "0x00124b0029e0f1a2", vendor: "SONOFF", model: "S26R2ZB", description: "Zigbee smart plug", entity: "switch", suffix: "switch", attributes: { friendly_name: "0x00124b0029e0f1a2", device_class: "outlet" }, state: "off" },
  { ieee: "0x00124b002c4d5e6f", vendor: "SONOFF", model: "SNZB-01P Wireless button", description: "Wireless button", entity: "sensor", suffix: "battery", attributes: { friendly_name: "0x00124b002c4d5e6f Batterie", device_class: "battery", unit_of_measurement: "%" }, state: "100" },
];

export function startDemo(onChange: (s: HassEntities) => void): DemoHome {
  const states = initialStates();
  const reg = initialRegistry();
  const userData: Record<string, unknown> = { jotunland_stromtarif: [{ ab: "", art: "boerse", ct: 17.4, einspeisung: 7.94 }] };
  const push = () => {
    if (heatPlan) heatPlan();
    onChange({ ...states });
  };
  let heatPlan: (() => void) | undefined;

  const set = (id: string, state?: string | number, attrs?: Record<string, unknown>) => {
    const old = states[id];
    if (!old) return;
    const t = now();
    states[id] = {
      ...old,
      state: state === undefined ? old.state : String(state),
      attributes: { ...old.attributes, ...attrs },
      last_updated: t,
      last_changed: state !== undefined && String(state) !== old.state ? t : old.last_changed,
    };
  };

  const num = (id: string) => Number(states[id]?.state ?? 0);

  /** Rechnet wie sensor.jotunland_heizplan im Paket und stellt, wo sich etwas ändert */
  heatPlan = () => {
    const choice = states[HOLIDAYS.wahl].state;
    if (states[HOLIDAYS.liste].state !== choice) set(HOLIDAYS.liste, choice, { tage: holidays(choice, new Date().getFullYear()) });
    const list = holidaysOf(states);
    const span = (x: { start: string; ende: string }): Span => [states[x.start]?.state ?? "06:00:00", states[x.ende]?.state ?? "22:00:00"];
    const old = states["sensor.jotunland_heizplan"].attributes.plan as Record<string, PlanEntry>;
    const plan: Record<string, PlanEntry> = {};
    for (const c of Object.keys(states).filter((k) => k.startsWith("climate."))) {
      const mode = modeOf(states, c);
      if (mode === MANUAL) continue;
      const own = mode === OWN, ids = own ? planIdsOf(c) : HOUSE_IDS;
      const we = own ? weekendIdsOf(c) : HOUSE_WEEKEND;
      const at = heatingAt(new Date(), span(ids), states[we.an]?.state === "on" ? span(we) : undefined, list);
      const [v, b] = at.span, komfort = at.komfort && states["input_boolean.jotunland_abwesend"].state === "off";
      const warm = num(ids.komfort), soll = komfort ? warm : num(ids.absenkung);
      plan[c] = { soll, komfort, eigen: own, zeit: `${v.slice(0, 5)}–${b.slice(0, 5)}`, fest: at.fest, warm, seit: old[c]?.soll === soll ? old[c].seit : Date.now() / 1000 };
      if (old[c] && old[c].soll !== soll && states[c].state !== "off") set(c, undefined, { temperature: soll });
    }
    if (JSON.stringify(plan) !== JSON.stringify(old)) set("sensor.jotunland_heizplan", undefined, { plan });
  };

  // Physik light: Sonne folgt der Uhr, Wallbox und Warmwasser dem Überschuss, Netz ergibt sich daraus.
  set("sensor.envoy_122301_battery", Math.round(simAt(Date.now()).soc));
  const tick = () => {
    const sim = simAt(Date.now());
    const pv = Math.max(0, sim.pv * (0.97 + Math.random() * 0.06));
    const house = sim.house * (0.9 + Math.random() * 0.2) + (states["switch.kaffeemaschine"].state === "on" ? 1200 : 0);
    const mode = states["input_select.jotunland_wallbox_modus"].state;
    const released = states["switch.wallbox_laden"].state === "on" && mode !== "Aus";
    let amps = num("number.wallbox_ladestrom_ampere");
    const spare = Math.floor((pv - house) / 690);
    if (mode === "PV-Überschuss" || mode === "Min + PV") set("number.wallbox_ladestrom_ampere", (amps = Math.max(6, Math.min(16, spare))));
    const wb = released && (mode !== "PV-Überschuss" || spare >= 6) ? amps * 690 : 0;
    // Batterie nimmt den Überschuss bis voll (max. 3 kW), deckt Defizite bis 10 %; der Rest geht ins Warmwasser.
    const soc = num("sensor.envoy_122301_battery");
    const surplus = pv - house - wb;
    const laden = soc < 100 ? Math.min(3000, Math.max(0, surplus)) : 0;
    const entladen = surplus < 0 && soc > 10 ? Math.min(3000, -surplus) : 0;
    // AC THOR: Hand geht vor Automatik, "Speicher voll" sperrt beides
    const temp = num("sensor.ac_thor_temperatur"), limit = num("input_number.ac_thor_max_temp_messwert");
    const full = temp >= limit || (states["binary_sensor.ac_thor_speicher_voll"].state === "on" && temp > limit - 5);
    set("binary_sensor.ac_thor_speicher_voll", full ? "on" : "off");
    const hand = states["input_boolean.ac_thor_manual_override"].state === "on";
    const auto = states["input_boolean.ac_thor_surplus_enabled"].state === "on" ? Math.max(0, Math.min(3000, surplus - laden)) : 0;
    const thor = full ? 0 : hand ? num("input_number.ac_thor_manual_setpoint_w") : auto;
    const net = house + wb + thor + laden - entladen - pv;
    set("sensor.envoy_122301_battery", Math.round(Math.max(0, Math.min(100, soc + (laden - entladen) / 20000)) * 10) / 10);
    set("sensor.encharge_482231_power", Math.round(entladen - laden));
    set("sensor.envoy_122301_current_power_production", Math.round(pv));
    set("sensor.envoy_122301_energy_production_today", Math.round(pvToday(Date.now()) * 10) / 10);
    set("sensor.envoy_122301_current_power_consumption", Math.round(pv + net));
    set("sensor.envoy_122301_current_net_power_consumption", Math.round(net));
    set("sensor.wallbox_leistung", Math.round(wb));
    set("sensor.jotunland_pv_ueberschuss", Math.max(0, Math.round(pv - house - laden)));
    set("sensor.wallbox_status", wb > 0 ? "Lädt" : "Angesteckt");
    set("sensor.ac_thor_leistung", Math.round(thor));
    set("sensor.ac_thor_temperatur", Math.round((temp + thor / 60000) * 10) / 10);
    set("sensor.nord_pool_ger_aktueller_preis", sim.price);
    const days = demoDays(Date.now()), last = Object.keys(days).at(-1)!;
    if (states[PRICES].state !== last) set(PRICES, last, { tage: days });
    const sun = demoSun(Date.now(), states[SUN].attributes.fassungen as SunPlan[]);
    if (sun) set(SUN, Math.round(sun.vorab[dayKey(new Date())]), sun);
    set("sun.sun", sim.day ? "above_horizon" : "below_horizon", sunAt(Date.now()));
    // Im Flur geht immer mal jemand vorbei
    const sec = (Date.now() / 1000) % 75;
    set("binary_sensor.flur_bewegung", sec > 50 && sec < 62 ? "on" : "off");
    for (const id of Object.keys(states).filter((k) => k.startsWith("climate."))) {
      const c = states[id].attributes;
      const cur = Number(c.current_temperature);
      const target = states[id].state === "off" ? 5 : Number(c.temperature);
      const next = Math.round((cur + Math.sign(target - cur) * 0.1) * 10) / 10;
      set(id, undefined, { current_temperature: next, hvac_action: states[id].state === "off" ? "off" : next < target ? "heating" : "idle" });
    }
    push();
  };

  tick();
  const timer = window.setInterval(tick, 3000);

  /* --- Anlernen (Zigbee2MQTT) und eigene Automationen --- */
  const areas = [...demoAreas];
  const subs = new Set<{ topic: string; cb: (ev: { topic: string; payload: string }) => void }>();
  const emit = (topic: string, payload: unknown) => {
    for (const s of [...subs]) if (new RegExp(`^${s.topic.replace(/\+/g, "[^/]+").replace("#", ".*")}$`).test(topic)) s.cb({ topic, payload: JSON.stringify(payload) });
  };
  let joinTimers: number[] = [];
  const queue = [...JOINING];
  const join = () => {
    const x = queue.shift();
    if (!x) return;
    const data = { friendly_name: x.ieee, ieee_address: x.ieee };
    const at = (ms: number, f: () => void) => joinTimers.push(window.setTimeout(f, ms));
    at(2500, () => emit("zigbee2mqtt/bridge/event", { type: "device_joined", data }));
    at(3200, () => emit("zigbee2mqtt/bridge/event", { type: "device_interview", data: { ...data, status: "started" } }));
    at(6500, () => {
      const id = `${x.entity}.${x.ieee}_${x.suffix}`;
      states[id] = e(id, x.state, x.attributes);
      reg.devices.push({ id: `d_${x.ieee}`, name: x.ieee, manufacturer: x.vendor, model: x.model, area_id: null, identifiers: [["mqtt", `zigbee2mqtt_${x.ieee}`]] });
      reg.entities.push({ entity_id: id, device_id: `d_${x.ieee}`, platform: "mqtt", area_id: null });
      push();
      emit("zigbee2mqtt/bridge/event", { type: "device_interview", data: { ...data, status: "successful", supported: true, definition: { vendor: x.vendor, model: x.model, description: x.description } } });
    });
  };
  const publish = (topic: string, raw: string) => {
    const body = JSON.parse(raw) as { transaction: string; time?: number; from?: string; to?: string };
    const path = topic.replace("zigbee2mqtt/bridge/request/", "");
    joinTimers.forEach((t) => path === "permit_join" && window.clearTimeout(t));
    if (path === "permit_join" && body.time) join();
    if (path === "device/rename") {
      const d = reg.devices.find((x) => x.identifiers?.some(([, i]) => i === `zigbee2mqtt_${body.from}`));
      if (d) d.name = body.to;
    }
    window.setTimeout(() => emit(`zigbee2mqtt/bridge/response/${path}`, { status: "ok", transaction: body.transaction }), 150);
  };
  const automations = new Map<string, Record<string, unknown>>();
  const traces = new Map<string, Record<string, unknown>[]>();
  const ran = (id: string, trigger: string | null) => {
    const t = now();
    traces.set(id, [...(traces.get(id) ?? demoTraces(id)), { run_id: `${id}${Date.now()}`, state: "stopped", script_execution: "finished", last_step: "action/0", trigger, timestamp: { start: t, finish: t } }].slice(-5));
  };
  const played = new Set<string>();

  const targets = (data?: Record<string, unknown>): string[] => {
    const id = data?.entity_id;
    return Array.isArray(id) ? (id as string[]) : id ? [String(id)] : [];
  };

  return {
    stop: () => {
      window.clearInterval(timer);
      joinTimers.forEach((t) => window.clearTimeout(t));
    },
    async subscribe<T>(msg: Record<string, unknown>, cb: (ev: T) => void) {
      if (msg.type === "subscribe_trigger") {
        // Einmal drückt der Demo-Taster von selbst – zu sehen, wie das Mithören aussieht. Zum Dimmen hält er und lässt wieder los
        const list = msg.trigger as { id: string; device_id: string; subtype: string }[];
        const dims = !!draftStore.get()?.model.actions.some((a) => a.k === "dim");
        const [device, ...keys] = dims ? ["d_btn2", "brightness_move_up", "brightness_stop"] : ["d_btn1", "double"];
        if (list[0]?.device_id !== device || played.has(device)) return () => undefined;
        const timers = keys.map((k, i) => window.setTimeout(() => (played.add(device), cb({ variables: { trigger: { id: list.find((x) => x.subtype === k)!.id } } } as T)), (dims ? 3000 : 5000) + i * 1500));
        return () => timers.forEach((t) => window.clearTimeout(t));
      }
      if (msg.type !== "mqtt/subscribe") throw new Error(`Demo kennt ${String(msg.type)} nicht`);
      const s = { topic: String(msg.topic), cb: cb as (ev: { topic: string; payload: string }) => void };
      subs.add(s);
      if (s.topic === "+/bridge/state") window.setTimeout(() => subs.has(s) && s.cb({ topic: "zigbee2mqtt/bridge/state", payload: '{"state":"online"}' }), 200);
      return () => void subs.delete(s);
    },
    async automation(method, id, body) {
      const entity = Object.values(states).find((x) => x.entity_id.startsWith("automation.") && x.attributes.id === id)?.entity_id;
      if (method === "GET") {
        const a = automations.get(id);
        if (!a) throw Object.assign(new Error("Resource not found"), { status: 404 });
        return a;
      }
      if (method === "DELETE") {
        automations.delete(id);
        if (entity) delete states[entity];
      } else {
        automations.set(id, { id, ...body });
        const eid = entity ?? `automation.${id}`;
        states[eid] = e(eid, states[eid]?.state ?? "on", { id, friendly_name: String(body?.alias ?? id), last_triggered: states[eid]?.attributes.last_triggered ?? null });
      }
      push();
      return { result: "ok" };
    },
    async ws<T>(msg: Record<string, unknown>): Promise<T> {
      const { type, ...rest } = msg;
      switch (type) {
        case "config/area_registry/list":
          return areas.map((a) => ({ ...a })) as T;
        case "config/area_registry/create": {
          const a = { area_id: String(rest.name).toLowerCase().replace(/\W+/g, "_"), name: String(rest.name) };
          areas.push(a);
          return a as T;
        }
        case "config_entries/flow/progress":
          return [{ flow_id: "demo", handler: "kiwigrid", context: { source: "zeroconf", title_placeholders: { name: "gridBox" } } }] as T;
        case "input_number/create":
        case "input_select/create":
        case "input_boolean/create":
        case "input_datetime/create": {
          const domain = type.split("/")[0], { id: _id, name: object, ...attrs } = rest;
          const id = `${domain}.${String(object)}`;
          states[id] = e(id, domain === "input_number" ? Number(rest.min) : domain === "input_select" ? (rest.options as string[])[0] : domain === "input_boolean" ? "off" : "00:00:00", { ...attrs, friendly_name: object });
          reg.entities.push({ entity_id: id, device_id: null, platform: domain, area_id: null });
          window.setTimeout(push, 60);
          return { id: object } as T;
        }
        case "automation/config": {
          const id = String(states[String(rest.entity_id)]?.attributes.id);
          return { config: automations.get(id) ?? (BUILT_IN[id] && { id, alias: states[String(rest.entity_id)].attributes.friendly_name, ...BUILT_IN[id] }) ?? null } as T;
        }
        case "trace/list":
          return (traces.get(String(rest.item_id)) ?? demoTraces(String(rest.item_id))) as T;
        case "device_automation/trigger/list":
          return (PRESSES[String(rest.device_id)] ?? []).map((subtype) => ({ trigger: "device", domain: "mqtt", device_id: rest.device_id, type: "action", subtype, metadata: {} })) as T;
        case "search/related":
          return {} as T;
        case "config/device_registry/list":
          return reg.devices.map((d) => ({ ...d })) as T;
        case "config/entity_registry/list":
          return reg.entities.map((x) => ({ ...x })) as T;
        case "config/device_registry/update": {
          const d = reg.devices.find((x) => x.id === rest.device_id);
          if (!d) throw new Error("Gerät nicht gefunden");
          if ("name_by_user" in rest) d.name_by_user = rest.name_by_user as string;
          if ("area_id" in rest) d.area_id = rest.area_id as string;
          return d as T;
        }
        case "history/history_during_period":
          return demoHistory(Date.parse(String(rest.start_time)), (rest.entity_ids as string[]) ?? [], states) as T;
        case "recorder/statistics_during_period":
          return demoStatistics(Date.parse(String(rest.start_time)), Date.parse(String(rest.end_time)), rest.statistic_ids as string[], rest.period === "hour" ? 12 : 1) as T;
        case "logbook/get_events": {
          const only = rest.entity_ids as string[] | undefined;
          return demoLogbook(Date.parse(String(rest.start_time))).filter((x) => !only || only.includes(String(x.entity_id))) as T;
        }
        case "frontend/get_user_data":
          return { value: userData[String(rest.key)] ?? null } as T;
        case "frontend/set_user_data":
          userData[String(rest.key)] = rest.value;
          return undefined as T;
        case "config/entity_registry/update": {
          const x = reg.entities.find((r) => r.entity_id === rest.entity_id);
          if (!x) throw new Error("Entität nicht gefunden");
          if ("area_id" in rest) x.area_id = rest.area_id as string;
          if ("new_entity_id" in rest) {
            const next = String(rest.new_entity_id);
            states[next] = { ...states[x.entity_id], entity_id: next };
            delete states[x.entity_id];
            x.entity_id = next;
          }
          if ("device_class" in rest) set(x.entity_id, undefined, { device_class: rest.device_class });
          if ("name" in rest) set(x.entity_id, undefined, { friendly_name: rest.name });
          push();
          return x as T;
        }
        default:
          throw new Error(`Demo kennt ${String(type)} nicht`);
      }
    },
    async call(domain, service, data) {
      if (domain === "mqtt") return publish(String(data?.topic), String(data?.payload));
      for (const id of targets(data)) {
        const cur = states[id];
        if (!cur) continue;
        const d = id.split(".")[0];
        if (service === "toggle") set(id, cur.state === "on" ? "off" : "on");
        else if (id === BOOST && service === "turn_on") {
          set(id, "on", { last_triggered: now() });
          for (const [c, p] of Object.entries(states["sensor.jotunland_heizplan"].attributes.plan as Record<string, PlanEntry>)) if (states[c].state !== "off") set(c, undefined, { temperature: p.warm + 2 });
        } else if (service === "turn_on" && d === "script") {
          set(id, "on");
          window.setTimeout(() => {
            set(id, "off");
            push();
          }, 1500);
        } else if (service === "turn_on") {
          set(id, "on", {
            ...(data?.brightness_pct ? { brightness: Math.round((Number(data.brightness_pct) / 100) * 255) } : d === "light" && isDimmable(cur) && cur.attributes.brightness == null ? { brightness: 255 } : {}),
            ...(data?.color_temp_kelvin ? { color_temp_kelvin: data.color_temp_kelvin } : {}),
          });
        }
        else if (service === "turn_off") set(id, "off");
        else if (service === "trigger") {
          set(id, undefined, { last_triggered: now() });
          ran(String(cur.attributes.id), null);
          if (cur.attributes.id === "jotunland_heizzeiten") for (const [c, p] of Object.entries(states["sensor.jotunland_heizplan"].attributes.plan as Record<string, PlanEntry>)) if (states[c].state !== "off") set(c, undefined, { temperature: p.soll });
          // Raumfühler: die echte Automation überträgt den Wert und stellt das Thermostat um
          if (String(cur.attributes.id).startsWith("jotunland_raumfuehler_")) window.setTimeout(() => {
            set("number.wohnzimmer_external_temperature_input", states["sensor.wohnzimmer_temperatur"].state);
            set("select.wohnzimmer_temperature_sensor_select", "remote_temperature");
            push();
          }, 1500);
        }
        else if (service === "set_temperature" || service === "set_hvac_mode") {
          // Zigbee-Thermostate melden sich erst nach ein paar Sekunden zurück
          window.setTimeout(() => {
            if (service === "set_temperature") set(id, undefined, { temperature: data?.temperature });
            else set(id, String(data?.hvac_mode));
            push();
          }, 2000);
        }
        else if (service === "set_value") set(id, String(data?.value));
        else if (service === "select_option") set(id, String(data?.option));
        else if (service === "set_datetime") set(id, String(data?.time));
        else if (service === "open_cover") set(id, "open", { current_position: 100 });
        else if (service === "close_cover") set(id, "closed", { current_position: 0 });
        else if (service === "set_cover_position") set(id, Number(data?.position) > 0 ? "open" : "closed", { current_position: data?.position });
        else if (service === "stop_cover") set(id, cur.state);
      }
      push();
    },
  };
}

/* ------------------------------------------------- Eingebaute Abläufe ---- */

/** Auszüge aus dem Paket: genug, um sie im Baukasten anzusehen */
const BUILT_IN: Record<string, Record<string, unknown>> = {
  jotunland_heizzeiten: { description: "Stellt jedes Thermostat zu Beginn seiner Heizzeit auf Komfort und am Ende auf Absenktemperatur – mit den Werten fürs Haus oder eigenen je Heizkörper. Von Hand Eingestelltes gilt bis zum nächsten Wechsel." },
  jotunland_wallbox_pv_ueberschuss: { description: "Passt jede Minute den Ladestrom an den PV-Überschuss an. Bei „Min + PV“ wird mindestens mit dem Mindeststrom geladen, auch ohne Sonne." },
  jotunland_pellet_stoerung: {
    description: "Meldet eine Störung des Kessels sofort.",
    triggers: [{ trigger: "state", entity_id: "binary_sensor.froeling_stoerung", to: "on" }],
    actions: [{ action: "persistent_notification.create", data: { title: "Pelletkessel", message: "Der Kessel meldet eine Störung." } }],
  },
  jotunland_pelletvorrat_niedrig: {
    description: "Erinnert ans Nachfüllen, bevor der Vorrat zu Ende geht.",
    triggers: [{ trigger: "numeric_state", entity_id: "sensor.froeling_pelletvorrat", below: 15, for: "01:00:00" }],
    actions: [{ action: "persistent_notification.create", data: { title: "Pellets", message: "Der Vorrat geht zu Ende: {{ states('sensor.froeling_pelletvorrat', rounded=True, with_unit=True) | replace('.', ',') }}." } }],
  },
  jotunland_fenster_wohnzimmer: {
    triggers: [{ trigger: "state", entity_id: "binary_sensor.fenster_wohnzimmer", to: "on", for: "00:01:00" }],
    conditions: [{ condition: "state", entity_id: "climate.wohnzimmer", state: "heat" }],
    actions: [{ action: "climate.set_hvac_mode", target: { entity_id: "climate.wohnzimmer" }, data: { hvac_mode: "off" } }],
  },
};

/** Letzte Läufe, wie Home Assistant sie aufhebt */
function demoTraces(id: string): Record<string, unknown>[] {
  const day = dayStart(Date.now());
  const list = (hours: [number, string | null, string?, string?][]) =>
    hours
      .map(([h, trigger, script_execution = "finished", last_step = "action/0"], i) => ({ at: day + h * 3_600_000, run_id: `${id}${i}`, state: "stopped", script_execution, last_step, trigger }))
      .filter((x) => x.at < Date.now())
      .map(({ at, ...x }) => ({ ...x, timestamp: { start: new Date(at).toISOString(), finish: new Date(at + 400).toISOString() } }));
  if (id === "jotunland_heizzeiten") return list([[-26, "state of sensor.jotunland_heizplan"], [-18, "state of sensor.jotunland_heizplan"], [-2, "state of sensor.jotunland_heizplan"], [6, "state of sensor.jotunland_heizplan"]]);
  if (id === "jotunland_fenster_wohnzimmer") return list([[-40.7, "state of binary_sensor.fenster_wohnzimmer"], [-16.8, "state of binary_sensor.fenster_wohnzimmer", "failed_conditions", "condition/0/entity_id/0"], [7.2, "state of binary_sensor.fenster_wohnzimmer"]]);
  return [];
}

const lastRun = (id: string) => (demoTraces(id).at(-1)?.timestamp as { start: string } | undefined)?.start ?? null;

/* ------------------------------------------------------ Demo-Verlauf ---- */

const DAY_MS = 86_400_000;
const dayStart = (ms: number) => {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};
/** Sonnenauf- und -untergang der Demo, in Stunden */
const RISE = 6.2, SET = 19.8;
/** Stand der Sonne wie bei sun.sun */
function sunAt(t: number) {
  const day = dayStart(t), h = (t - day) / 3_600_000, at = (x: number) => new Date(day + (h < x ? x : x + 24) * 3_600_000).toISOString();
  const night = ((h < RISE ? h + 24 : h) - SET) / (24 - SET + RISE), up = h > RISE && h < SET, f = (h - RISE) / (SET - RISE);
  return {
    next_rising: at(RISE), next_setting: at(SET), rising: h < 13,
    elevation: Math.round((up ? 52 * Math.sin(f * Math.PI) : -38 * Math.sin(night * Math.PI)) * 10) / 10,
    azimuth: Math.round(up ? 72 + f * 216 : (288 + night * 144) % 360),
  };
}
/** reproduzierbarer Zufall je Tag */
const rand = (seed: number) => {
  const x = Math.sin(seed * 9301 + 49297) * 233280;
  return x - Math.floor(x);
};


/* Ein Tag in 5-Minuten-Schritten: Sonne, Haus, Batterie, Auto, Warmwasser. Verlauf, Statistik und die
   laufenden Werte kommen aus derselben Rechnung und passen deshalb zusammen. */
const STEP_MS = 300_000;
interface Sim {
  pv: number;
  house: number;
  wallbox: number;
  thor: number;
  /** + Entladen */
  battery: number;
  /** + Bezug */
  grid: number;
  soc: number;
  day: boolean;
  /** Börsenpreis, EUR/kWh */
  price: number;
}
const simCache = new Map<number, Sim[]>();

function simDay(day: number): Sim[] {
  let out = simCache.get(day);
  if (out) return out;
  out = [];
  const r = rand(day / DAY_MS);
  const sunny = 0.55 + 0.45 * r;
  const carDay = day === dayStart(Date.now()) || r > 0.35;
  let soc = 19 + r * 9;
  for (let i = 0; i < 288; i++) {
    const h = i / 12;
    const noise = (rand(day / DAY_MS + i * 1.7) + rand(day / DAY_MS + (i >> 1) * 3.1) + rand(day / DAY_MS + (i >> 2) * 5.3)) / 3;
    const arc = Math.max(0, Math.sin(((h - RISE) / (SET - RISE)) * Math.PI));
    const cloud = 1 - (1 - sunny) * (0.4 + 0.9 * Math.abs(Math.sin(h * 2.1 + r * 9)) * noise);
    const pv = h > RISE && h < SET ? 9200 * arc ** 1.25 * Math.max(0.12, cloud) : 0;
    const meal = (at: number, w: number, size: number) => size * Math.exp(-(((h - at) / w) ** 2));
    const house = 280 + noise * 160 + meal(7.1, 0.7, 1500) + meal(12.4, 0.5, 1300) + meal(19, 1.1, 1900) + (h > 17 && h < 23 ? 260 : 0);
    let rest = pv - house;
    const wallbox = carDay && h > 10 && h < 14.5 && rest > 4140 ? Math.min(16, Math.floor(rest / 690)) * 690 : 0;
    rest -= wallbox;
    const charge = soc < 100 ? Math.min(3000, Math.max(0, rest)) : 0;
    const thor = h > 9 && soc > 90 ? Math.max(0, Math.min(3000, rest - charge)) : 0;
    // Nach trüben Tagen lädt die Batterie nachts günstig aus dem Netz
    const battery = h >= 2 && h < 4 && sunny < 0.85 ? -1800 : rest < 0 && soc > 12 ? Math.min(3000, -rest) : -charge;
    const grid = house + wallbox + thor - pv - battery;
    soc = Math.max(10, Math.min(100, soc - battery / 12 / 100));
    out.push({ pv, house, wallbox, thor, battery, grid, soc, day: pv > 0, price: demoPrice(day, Math.floor(i / 3) / 4) });
  }
  simCache.set(day, out);
  return out;
}
/** Börsenpreis je Viertelstunde: morgens und abends teuer, mittags drückt die Sonne ihn, nachts ruht er */
function demoPrice(day: number, h: number): number {
  const n = day / DAY_MS, hill = (at: number, w: number, size: number) => size * Math.exp(-(((h - at) / w) ** 2));
  const ct = 8.6 + 3 * rand(n + 11) + hill(7.6, 1.6, 4.4) + hill(19.2, 2.1, 8.6) - hill(13.2, 2.9, 5 + 5 * rand(n)) - hill(3, 2.4, 1.6) + 1.1 * (rand(n + h * 4.3) - 0.5);
  return Math.round(ct * 100) / 10000;
}
/** Wie sensor.jotunland_strompreise im Paket: gestern, heute und ab 13 Uhr morgen */
function demoDays(now: number): PriceDays {
  const today = dayStart(now), days = [-1, 0, ...(now >= today + 13 * 3_600_000 ? [1] : [])].map((k) => addDays(today, k));
  return Object.fromEntries(days.map((day) => {
    const n = Math.round((addDays(day, 1) - day) / 900_000);
    return [dayKey(new Date(day)), { seit: (day - 39_600_000) / 1000, preise: Array.from({ length: n }, (_, i) => Math.round(demoPrice(day, i / 4) * 10_000)) }];
  }));
}
/** Wie sensor.jotunland_sonne im Paket: alle drei Stunden eine neue Vorhersage. Sie liegt je Tag etwas daneben. undefined: es ist noch die alte */
function demoSun(now: number, old: SunPlan[]) {
  const today = dayStart(now), every = 3 * 3_600_000, newest = today + Math.floor((now + 600_000 - today) / every) * every - 600_000;
  if (old.at(-1)?.ab === newest / 1000) return undefined;
  const mean = (day: number, h: number, f: (x: Sim) => number) => simDay(day).slice(h * 12, h * 12 + 12).reduce((sum, x) => sum + f(x), 0) / 12;
  const pv = (day: number) => Array.from({ length: 24 }, (_, h) => Math.round(mean(day, h, (x) => x.pv) * (0.86 + 0.24 * rand(day / DAY_MS + 5))));
  const uebrig = (day: number) => {
    let platz = 7500;
    return pv(day).map((w, h) => {
      const o = Math.max(0, w - mean(day, h, (x) => x.house)), b = Math.min(o, platz);
      platz -= b;
      return Math.round(o - b);
    });
  };
  const key = (day: number) => dayKey(new Date(day)), kwh = (day: number) => Math.round(pv(day).reduce((a, b) => a + b, 0) / 100) / 10;
  return {
    pv: Object.fromEntries([today, addDays(today, 1)].map((d) => [key(d), pv(d)])),
    fassungen: Array.from({ length: 10 }, (_, k): SunPlan => {
      const ab = newest - (9 - k) * every, tag = dayStart(ab);
      return { ab: ab / 1000, tag: tag / 1000, uebrig: [...uebrig(tag), ...uebrig(addDays(tag, 1))] };
    }),
    vorab: Object.fromEntries(Array.from({ length: 8 }, (_, k) => addDays(today, k - 7)).map((d) => [key(d), kwh(d)])),
    gelernt: { am: key(today) },
  };
}
const simAt = (t: number): Sim => {
  const day = dayStart(t);
  return simDay(day)[Math.min(287, Math.floor((t - day) / STEP_MS))];
};
const pvToday = (t: number) => {
  const day = dayStart(t);
  return simDay(day).slice(0, Math.floor((t - day) / STEP_MS)).reduce((sum, x) => sum + x.pv / 12_000, 0);
};

/** Auto unterwegs: morgens kurz weg, nachmittags noch einmal */
const carAway = (h: number) => (h > 7.6 && h < 9.4) || (h > 15.2 && h < 17.8);

const FIELD: Record<string, (x: Sim) => number> = {
  "sensor.envoy_122301_current_power_production": (x) => x.pv,
  "sensor.envoy_122301_current_net_power_consumption": (x) => x.grid,
  "sensor.envoy_122301_current_power_consumption": (x) => x.pv + x.grid,
  "sensor.encharge_482231_power": (x) => x.battery,
  "sensor.envoy_122301_battery": (x) => x.soc,
  "sensor.wallbox_leistung": (x) => x.wallbox,
  "sensor.ac_thor_leistung": (x) => x.thor,
  "sensor.jotunland_pv_ueberschuss": (x) => Math.max(0, x.pv - x.house + Math.min(0, x.battery)),
  "sensor.nord_pool_ger_aktueller_preis": (x) => x.price,
};

function demoStatistics(from: number, to: number, ids: string[], steps: number) {
  const out: Record<string, { start: number; end: number; mean: number }[]> = {};
  for (const id of ids) {
    const f = FIELD[id];
    if (!f) continue;
    out[id] = [];
    const size = steps * STEP_MS;
    for (let t = from; t + size <= to; t += size) {
      let sum = 0;
      for (let k = 0; k < steps; k++) sum += f(simAt(t + k * STEP_MS));
      out[id].push({ start: t, end: t + size, mean: sum / steps });
    }
  }
  return out;
}

/** Läufe eines Geräts an einem Tag: [Startstunde, Endstunde, Spitzenleistung W] */
function demoRuns(entity: string, day: number): [number, number, number][] {
  const f = FIELD[entity];
  const runs: [number, number, number][] = [];
  simDay(day).forEach((x, i) => {
    const w = f(x), h = i / 12;
    if (w <= 100) return;
    const last = runs[runs.length - 1];
    if (last && h - last[1] < 0.5) (last[1] = h + 1 / 12), (last[2] = Math.max(last[2], w));
    else runs.push([h, h + 1 / 12, w]);
  });
  return runs;
}

type Point = { s: string; lu: number; a?: Record<string, unknown> };

/** Was im Demo-Haus an einem Tag geschieht. d = Nummer des Tages, h = Stunde */
const ROUTINE: Record<string, (h: number, d: number) => string> = {
  "zone.home": (h, d) => (d % 7 === 2 || d % 7 === 3 || h < 7.9 || h > 17.6 ? "2" : h > 15.8 ? "1" : "0"),
  "sun.sun": (h) => (h > RISE && h < SET ? "above_horizon" : "below_horizon"),
  "weather.forecast_home": (h) => (h < 5 ? "clear-night" : h < 8 ? "fog" : h < 11 ? "partlycloudy" : h < 15.5 ? "sunny" : h < 18 ? "cloudy" : h < 20.5 ? "rainy" : "clear-night"),
  "sensor.froeling_kesselzustand": (h) => (h > 5 && h < 8.4 || h > 17 && h < 21.6 ? "Heizen" : "Betriebsbereit"),
  "switch.kaffeemaschine": (h) => (h > 6.6 && h < 6.9 ? "on" : "off"),
  "sensor.kaffeemaschine_leistung": (h) => (h > 6.6 && h < 6.75 ? "1240" : h > 6.6 && h < 6.9 ? "38" : "0"),
  "binary_sensor.flur_bewegung": (h, d) => ((h > 6.4 && h < 8 || h > 16.5 && h < 23.2) && rand(d * 31 + Math.floor(h * 4)) > 0.5 && h * 4 % 1 < 0.34 ? "on" : "off"),
  "binary_sensor.fenster_wohnzimmer": (h, d) => (h > 17.2 && h < 17.45 && d % 2 ? "on" : "off"),
  "binary_sensor.fenster_schlafzimmer": (h, d) => (h > 7.2 && h < (d % 3 ? 7.4 : 9.1) ? "on" : "off"),
  "binary_sensor.fenster_bad": (h) => (h > 6.9 && h < 7.1 || h > 21.2 && h < 21.4 ? "on" : "off"),
  "sensor.bad_luftfeuchtigkeit": (h, d) => String(Math.round(56 + 4 * rand(d * 7 + h) + 21 * Math.exp(-(((h - 7) / 0.7) ** 2)) + (d % 2 ? 17 * Math.exp(-(((h - 21) / 0.6) ** 2)) : 0))),
};

function demoHistory(start: number, ids: string[], states: HassEntities) {
  const now = Date.now();
  const out: Record<string, Point[]> = {};
  for (const id of ids) {
    const e = states[id];
    if (!e) continue;
    const points: Point[] = [];
    const seed = [...id].reduce((n, c) => n + c.charCodeAt(0), 0);
    const add = (t: number, s: string, a?: Record<string, unknown>) => {
      if (a || points[points.length - 1]?.s !== s) points.push({ s, lu: t / 1000, ...(a ? { a } : {}) });
    };
    const value = Number(e.state);
    for (let t = start - (start % STEP_MS); t <= now; t += STEP_MS) {
      const h = (t - dayStart(t)) / 3_600_000;
      const wave = Math.sin(((h - 9) / 24) * 2 * Math.PI) + 0.25 * rand(seed + t / STEP_MS);
      if (id === "sensor.wallbox_status") add(t, simAt(t).wallbox > 0 ? "Lädt" : carAway(h) ? "Bereit" : "Angesteckt");
      else if (ROUTINE[id]) add(t, ROUTINE[id](h, Math.floor(dayStart(t) / DAY_MS)));
      else if (FIELD[id]) add(t, String(id.endsWith("_preis") ? simAt(t).price : Math.round(FIELD[id](simAt(t)))));
      else if (e.attributes.device_class === "temperature") add(t, (value + wave * (/kessel|puffer|thor/.test(id) ? 5 : 0.8)).toFixed(1));
      else if (e.attributes.device_class === "humidity") add(t, String(Math.round(value + wave * 4)));
      else if (id.startsWith("climate.")) {
        const target = h >= 6 && h < 22 ? Number(e.attributes.temperature) : 18;
        const room = Math.round((Number(e.attributes.current_temperature) + wave * 0.9 - 0.5) * 10) / 10;
        add(t, e.state, { ...e.attributes, temperature: target, current_temperature: room, hvac_action: e.state === "off" ? "off" : room < target ? "heating" : "idle" });
      } else if (e.attributes.device_class === "window") add(t, h > 7.2 && h < 7.5 ? "on" : "off");
      else if (id.startsWith("light.")) add(t, h > 17.5 + (seed % 3) && h < 22.6 ? "on" : "off");
    }
    if (!points.length) points.push({ s: e.state, lu: start / 1000 });
    out[id] = points;
  }
  return out;
}

function demoLogbook(start: number) {
  const now = Date.now();
  const at = (day: number, h: number) => (day + h * 3_600_000) / 1000;
  const list: Record<string, unknown>[] = [];
  for (let day = dayStart(start); day <= now; day += DAY_MS) {
    for (const [a, b, peak] of demoRuns("sensor.ac_thor_leistung", day)) {
      list.push({ when: at(day, a), name: "Jotunland AC THOR", message: `Sollwert 0 → ${Math.round(peak / 50) * 50} W · Überschuss ${Math.round(peak + 120)} W · Netz -120 W · Batterie 0 W · SoC 96 % · Speicher 54,5 °C`, entity_id: "input_number.ac_thor_auto_sollwert_w" });
      list.push({ when: at(day, b), name: "Jotunland AC THOR", message: "Sollwert 450 → 0 W · Überschuss 0 W · Netz 40 W · Batterie 210 W · SoC 94 %", entity_id: "input_number.ac_thor_auto_sollwert_w" });
    }
    for (const [a, b] of demoRuns("sensor.wallbox_leistung", day)) {
      for (let h = a; h < b; h += 1 / 60) {
        list.push({ when: at(day, h), name: "Wallbox: PV-Überschussladen", message: "triggered by time pattern", entity_id: "automation.jotunland_wallbox_pv_ueberschuss", domain: "automation", source: "time pattern" });
      }
      list.push({ when: at(day, a), name: "Jotunland Wallbox", message: "PV-Überschuss: Überschuss reicht für 8 A → 8 A", entity_id: "input_select.jotunland_wallbox_modus" });
      list.push({ when: at(day, b + 0.05), name: "Wallbox: Pause bei zu wenig Sonne", message: "triggered by template", entity_id: "automation.jotunland_wallbox_pv_pause", domain: "automation" });
      list.push({ when: at(day, b + 0.05), name: "Jotunland Wallbox", message: "Pause: Überschuss reicht seit 5 min nicht für den Mindeststrom (6 A)", entity_id: "input_select.jotunland_wallbox_modus" });
    }
    list.push({ when: at(day, 6), name: "Heizung: Heizzeiten", message: "triggered by time", entity_id: "automation.jotunland_heizzeiten", domain: "automation" });
    list.push({ when: at(day, 6), name: "Jotunland Heizung", message: "Komfort 21,0 °C – Heizzeit 06:00–22:00 · übersprungen: Schlafzimmer (aus)", entity_id: "input_number.jotunland_komfort_temperatur" });
    list.push({ when: at(day, 22), name: "Heizung: Heizzeiten", message: "triggered by time", entity_id: "automation.jotunland_heizzeiten", domain: "automation" });
    list.push({ when: at(day, 22), name: "Jotunland Heizung", message: "Absenkung 18,0 °C – außerhalb der Heizzeit 06:00–22:00", entity_id: "input_number.jotunland_komfort_temperatur" });
    if (rand(day / DAY_MS + 7) > 0.5) {
      list.push({ when: at(day, 18.5), entity_id: "input_boolean.ac_thor_manual_override", state: "on", context_user_id: "demo" });
      list.push({ when: at(day, 18.5), name: "Jotunland AC THOR", message: "Hand: Sollwert 3000 W", entity_id: "sensor.ac_thor_leistung" });
      list.push({ when: at(day, 18.9), name: "Jotunland AC THOR", message: "Speicher voll (Messwert 60 °C) → Sollwert 0 W, gilt auch im Handbetrieb", entity_id: "sensor.ac_thor_leistung" });
      list.push({ when: at(day, 19.2), entity_id: "input_boolean.ac_thor_manual_override", state: "off", context_user_id: "demo" });
    }
    list.push({ when: at(day, 7.2), entity_id: "binary_sensor.fenster_schlafzimmer", state: "on" });
    list.push({ when: at(day, 7.2) + 30, name: "Fenster offen → Heizung aus (Schlafzimmer)", message: "triggered by state of Fenster Schlafzimmer", entity_id: "automation.jotunland_fenster_schlafzimmer", domain: "automation" });
    list.push({ when: at(day, 7.5), entity_id: "binary_sensor.fenster_schlafzimmer", state: "off" });
  }
  return list
    .filter((e) => (e.when as number) * 1000 >= start && (e.when as number) * 1000 <= now)
    .sort((a, b) => (a.when as number) - (b.when as number));
}
