import type { HassEntities } from "home-assistant-js-websocket";
import type { EntityInfo } from "./discovery";
import type { EntityMeta } from "./ha/types";

/**
 * Externer Raumfühler für Heizkörperthermostate (SONOFF TRVZB und Verwandte an Zigbee2MQTT).
 *
 * Das Thermostat nimmt eine Temperatur entgegen (number …_external_temperature_input) und wählt über
 * …_temperature_sensor_select, wonach es regelt. Übertragen muss sie Home Assistant – das macht je
 * Thermostat eine Automation. Fällt der Raumfühler aus, stellt sie auf den eingebauten Fühler zurück.
 */
export const SENSOR_PREFIX = "jotunland_raumfuehler_";
export const SENSOR_LOG = "Jotunland Raumfühler";
/** Älter darf der letzte Wert des Raumfühlers nicht sein */
export const STALE_HOURS = 3;

export interface Trv {
  climate: string;
  device: string;
  /** nimmt die Raumtemperatur entgegen */
  input: string;
  /** wählt eingebauten oder externen Fühler */
  select: string;
  automationId: string;
}

/** Zigbee2MQTT hat die Werte umbenannt: internal/external → local_temperature/remote_temperature */
export const INTERN = ["local_temperature", "internal"];
export const EXTERN = ["remote_temperature", "external"];
export const isExtern = (state?: string) => !!state && EXTERN.includes(state);

/** Kann dieses Thermostat einen externen Fühler nutzen? */
export function trvOf(climate: string, meta: Record<string, EntityMeta>, states: HassEntities): Trv | undefined {
  const device = meta[climate]?.device_id;
  if (!device) return undefined;
  const mine = Object.keys(meta).filter((id) => meta[id].device_id === device && states[id]);
  const input = mine.find((id) => /^number\..*external_temperature/.test(id));
  const select = mine.find((id) => /^select\..*temperature_sensor_select/.test(id));
  return input && select ? { climate, device, input, select, automationId: SENSOR_PREFIX + device } : undefined;
}

/** Raumthermometer im selben Raum – mit Luftfeuchte zuerst, das sind die echten Raumfühler */
export function roomSensors(trv: Trv, meta: Record<string, EntityMeta>, infos: EntityInfo[]): EntityInfo[] {
  const area = meta[trv.climate]?.area_id;
  if (!area) return [];
  const same = infos.filter((i) => i.domain === "sensor" && i.meta?.area_id === area && !i.meta.hidden && i.meta.device_id && i.meta.device_id !== trv.device);
  // Kessel, Speicher und Heizkörper anderer Thermostate messen nicht die Raumluft
  const other = new Set(infos.filter((i) => i.domain === "climate" || /my pv|froeling|enphase|wallbox/.test(i.vendor)).map((i) => i.meta?.device_id));
  const humid = new Set(same.filter((i) => i.deviceClass === "humidity").map((i) => i.meta?.device_id));
  return same
    .filter((i) => i.deviceClass === "temperature" && i.unit === "°C" && !other.has(i.meta?.device_id))
    .sort((a, b) => Number(humid.has(b.meta?.device_id)) - Number(humid.has(a.meta?.device_id)) || a.name.localeCompare(b.name, "de"));
}

const pick = (select: string, names: string[]) => `{{ (state_attr('${select}', 'options') or []) | select('in', ${JSON.stringify(names).replace(/"/g, "'")}) | first | default('') }}`;

export function buildSensorAutomation(trv: Trv, sensor: string, room: string): Record<string, unknown> {
  const { input, select, climate } = trv;
  const label = room.replace(/[{}]/g, "");
  const log = (message: string) => ({ action: "logbook.log", data: { name: SENSOR_LOG, message, entity_id: climate } });
  const choose = (name: "intern" | "extern", done: string) => [
    { action: "select.select_option", target: { entity_id: select }, data: { option: `{{ ${name} }}` } },
    // Entscheidung erst mit Rückmeldung melden – sonst stünde sie bei jedem neuen Versuch wieder im Verlauf
    { wait_template: `{{ is_state('${select}', ${name}) }}`, timeout: "00:01:00", continue_on_timeout: true },
    { if: "{{ wait.completed }}", then: [log(done)], else: [{ if: "{{ takt }}", then: [log(`Nicht übernommen: Thermostat ${label} wechselt den Fühler nicht`)] }] },
  ];
  return {
    alias: `Raumfühler: ${label}`,
    description: "Von Jotunland angelegt: überträgt die Raumtemperatur an das Thermostat. Ein- und ausschalten in Jotunland beim Thermostat, damit es danach wieder selbst misst.",
    triggers: [
      { trigger: "state", entity_id: sensor, to: null, id: "wert" },
      // Auch bei gleichbleibender Temperatur senden: Ohne neue Werte hält das Thermostat den Fühler nach etwa 2 h für ausgefallen
      { trigger: "time_pattern", minutes: "/30", id: "takt" },
      { trigger: "state", entity_id: sensor, to: ["unavailable", "unknown"], for: { minutes: 10 }, id: "ausfall" },
    ],
    conditions: [],
    actions: [
      {
        variables: {
          // von Hand oder aus Jotunland gestartet: wie der regelmäßige Takt
          takt: "{{ trigger.id | default('takt') != 'wert' }}",
          intern: pick(select, INTERN),
          extern: pick(select, EXTERN),
          // Gleichbleibende Werte schreibt HA nicht neu – deshalb zählt das jüngste Lebenszeichen des ganzen Geräts
          // Gerundet, weil HA Zahlen wie 2.7e-07 als Text weitergibt
          alter_h: `{% set l = expand(device_entities(device_id('${sensor}')) + ['${sensor}']) | rejectattr('state', 'in', ['unavailable', 'unknown']) | map(attribute='last_updated') | list %}{{ ((now() - (l | max)).total_seconds() / 3600) | round(3) if l else 99 }}`,
          wert: `{{ states('${sensor}') | float(-99) | round(1) }}`,
        },
      },
      {
        choose: [
          {
            conditions: `{{ wert > 0 and wert < 45 and alter_h < ${STALE_HOURS} }}`,
            sequence: [
              {
                if: `{{ takt or (states('${input}') | float(-99) - wert) | abs >= 0.05 }}`,
                then: [{ action: "number.set_value", target: { entity_id: input }, data: { value: "{{ wert }}" } }],
              },
              { if: `{{ extern != '' and states('${select}') not in [extern, 'unavailable'] }}`, then: choose("extern", `Thermostat ${label} regelt nach dem Raumfühler ({{ (wert | string).replace('.', ',') }} °C)`) },
            ],
          },
        ],
        default: [
          {
            // kurze Aussetzer (Neustart von Zigbee2MQTT) abwarten
            if: `{{ takt and intern != '' and states('${select}') == extern and (has_value('${sensor}') or (now() - states['${sensor}'].last_changed).total_seconds() > 540 if states['${sensor}'] else true) }}`,
            then: choose("intern", `Raumfühler ${label} meldet nichts Brauchbares → Thermostat misst selbst`),
          },
        ],
      },
    ],
    mode: "single",
    max_exceeded: "silent",
  };
}

/** Welchen Fühler nutzt eine gespeicherte Automation? */
export function sensorOf(config: Record<string, unknown> | undefined): string | undefined {
  const t = (config?.triggers as { id?: string; entity_id?: string | string[] }[] | undefined)?.find((x) => x.id === "wert")?.entity_id;
  return Array.isArray(t) ? t[0] : t;
}
