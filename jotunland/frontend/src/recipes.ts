import {
  AlarmClock, BatteryLow, Bell, Blinds, Car, DoorOpen, Droplets, Euro, Footprints, LogOut, Moon, PersonStanding, Pointer, Siren, Snowflake, Sun, SunDim, Sunset, Thermometer, TimerOff, VenetianMask, WashingMachine, Waves, type LucideIcon,
} from "lucide-react";
import { AWAY, CHARGE_MODE, emptyModel, fillSame, HOME, SURPLUS, wantOf, type Action, type Model } from "./automation";
import type { Cheap } from "./cheap";
import { candidates } from "./components/EntityPicker";
import type { Tone } from "./components/ui";
import { isDimmable, STAIR } from "./dim";
import type { EntityInfo } from "./discovery";

/* Vorlagen des Baukastens. want sagt, welche Art von Gerät noch fehlt: die Auswahl zeigt dann nur diese,
   und ein Gerät füllt alle Schritte, die dasselbe suchen. */

type Fits = (i: EntityInfo, all: EntityInfo[]) => boolean;
export interface Recipe {
  icon: LucideIcon;
  title: string;
  text: string;
  /** Zu jedem Eintrag muss es ein Gerät geben, sonst bleibt die Vorlage weg */
  needs?: Fits[];
  /** nur, wenn Home Assistant die Strompreise im Voraus kennt */
  forecast?: true;
  /** rechnet eigenen Strom ein, wenn es eine Sonnenvorhersage gibt */
  sun?: true;
  /** Alle passenden Geräte gleich vorauswählen; skip: außer denen dieser Integrationen */
  all?: { use: "state" | "number" | "do"; want: string[]; skip?: string[] };
  model: Partial<Model>;
}

const LIGHT = ["light"], CLIMATE = ["climate"], COVER = ["cover"], HUMIDITY = ["humidity"], WATER = ["moisture"];
const WINDOW = ["window", "door", "opening", "garage_door"];
const MOTION = ["motion", "occupancy", "presence"];
const COLD = ["temperature", "climate"], POWER = ["power"], SMOKE = ["smoke", "gas", "carbon_monoxide"], BATTERY = ["battery"];

const is = (want: string[]): Fits => (i) => want.includes(i.domain) || want.includes(i.deviceClass) || want.includes(i.id);
/** Steckdose, die ihren Verbrauch misst – nicht PV, Netz oder Batterie */
const plug: Fits = (i, all) => i.deviceClass === "power" && !!i.meta?.device_id && all.some((o) => o.domain === "switch" && o.meta?.device_id === i.meta!.device_id);
const dimmable: Fits = (i) => isDimmable(i.entity);

const pick: Action = { k: "do", entity: "", service: "" };
const light = (service: string): Action => ({ k: "do", entity: "", service, want: LIGHT });

export const RECIPES: { group: string; tone: Tone; list: Recipe[] }[] = [
  {
    group: "Licht und Rollladen", tone: "sun",
    list: [
      { icon: Sunset, title: "Licht am Abend", text: "Geht bei Sonnenuntergang an", needs: [is(LIGHT)], model: { triggers: [{ k: "sun", event: "sunset", offset: 0 }], actions: [light("turn_on")] } },
      {
        icon: PersonStanding, title: "Licht bei Bewegung", text: "Wenn es dunkel ist – und geht von selbst wieder aus", needs: [is(MOTION), is(LIGHT)],
        model: {
          triggers: [{ k: "state", entity: "", to: "on", min: 0, want: MOTION }],
          conditions: [{ k: "dark", dark: true }],
          actions: [light("turn_on"), { k: "until", test: { k: "state", entity: "", to: "off", want: MOTION }, min: 3, max: 120 }, light("turn_off")],
        },
      },
      { icon: TimerOff, title: "Licht vergessen", text: "Geht nach zwei Stunden von selbst aus", needs: [is(LIGHT)], model: { triggers: [{ k: "state", entity: "", to: "on", min: 120, want: LIGHT }], actions: [light("turn_off")] } },
      { icon: Moon, title: "Alles aus am Abend", text: "Zu einer festen Zeit alle Lichter aus", needs: [is(LIGHT)], all: { use: "do", want: LIGHT }, model: { alias: "Alles aus am Abend", triggers: [{ k: "time", at: "23:30" }], actions: [light("turn_off")] } },
      { icon: Blinds, title: "Rollladen am Abend", text: "Fährt bei Sonnenuntergang herunter", needs: [is(COVER)], model: { triggers: [{ k: "sun", event: "sunset", offset: 0 }], actions: [{ k: "do", entity: "", service: "close_cover", want: COVER }] } },
      { icon: Pointer, title: "Taster belegen", text: "Drücken schaltet ein Licht oder Gerät um", model: { triggers: [{ k: "button", device: "", press: {} }], actions: [pick] } },
      { icon: SunDim, title: "Dimmen mit dem Taster", text: "Halten macht heller oder dunkler, Loslassen stoppt", needs: [dimmable], model: { triggers: [{ k: "button", device: "", press: {} }], actions: [{ k: "dim", entity: "", dir: "both", step: STAIR, want: LIGHT }] } },
    ],
  },
  {
    group: "Aufpassen", tone: "house",
    list: [
      { icon: DoorOpen, title: "Fenster vergessen", text: "Meldung, wenn eines zu lange offen steht", needs: [is(WINDOW)], all: { use: "state", want: WINDOW }, model: { alias: "Fenster vergessen", triggers: [{ k: "state", entity: "", to: "on", min: 15, want: WINDOW }], actions: [{ k: "notify", title: "Noch offen", message: "[Gerät] steht noch offen." }] } },
      { icon: BatteryLow, title: "Batterie schwach", text: "Meldung, bevor ein Sensor oder Thermostat ausfällt", needs: [is(BATTERY)], all: { use: "number", want: BATTERY, skip: ["enphase_envoy", "mobile_app"] }, model: { alias: "Batterie schwach", triggers: [{ k: "number", entity: "", op: "below", value: 15, min: 0, want: BATTERY }], actions: [{ k: "notify", title: "Batterie schwach", message: "[Gerät]: nur noch [Wert]. Bitte bald wechseln." }] } },
      { icon: Waves, title: "Wasser am Boden", text: "Sofort Bescheid geben", needs: [is(WATER)], all: { use: "state", want: WATER }, model: { alias: "Wasser am Boden", triggers: [{ k: "state", entity: "", to: "on", min: 0, want: WATER }], actions: [{ k: "notify", title: "Wasser!", message: "[Gerät] meldet Wasser." }] } },
      { icon: Siren, title: "Rauch oder Gas", text: "Sofort Bescheid geben, auch unterwegs", needs: [is(SMOKE)], all: { use: "state", want: SMOKE }, model: { alias: "Rauch oder Gas", triggers: [{ k: "state", entity: "", to: "on", min: 0, want: SMOKE }], actions: [{ k: "notify", title: "Alarm!", message: "[Gerät] schlägt an." }] } },
      { icon: WashingMachine, title: "Waschmaschine fertig", text: "Erkennt am Stromverbrauch, dass sie steht", needs: [plug], model: { alias: "Waschmaschine fertig", triggers: [{ k: "number", entity: "", op: "below", value: 5, min: 5, want: POWER }], actions: [{ k: "notify", title: "Fertig", message: "Die Waschmaschine ist fertig." }] } },
      { icon: AlarmClock, title: "Erinnerung", text: "Meldung aufs Handy zu einer festen Zeit", model: { triggers: [{ k: "time", at: "19:00" }], actions: [{ k: "notify", title: "Erinnerung", message: "" }] } },
    ],
  },
  {
    group: "Heizung und Luft", tone: "heat",
    list: [
      { icon: Droplets, title: "Bitte lüften", text: "Wenn die Luft zu feucht wird, höchstens alle drei Stunden", needs: [is(HUMIDITY)], model: { triggers: [{ k: "number", entity: "", op: "above", value: 65, min: 10, want: HUMIDITY }], conditions: [{ k: "pause", min: 180 }], actions: [{ k: "notify", title: "Bitte lüften", message: "[Gerät]: [Wert]." }] } },
      { icon: Snowflake, title: "Raum wird zu kalt", text: "Meldung, wenn es unter 16 °C geht", needs: [is(COLD)], model: { triggers: [{ k: "number", entity: "", op: "below", value: 16, min: 10, want: COLD }], actions: [{ k: "notify", title: "Zu kalt", message: "[Gerät]: nur noch [Wert]." }] } },
      { icon: Thermometer, title: "Raum absenken", text: "Einen Raum zu einer festen Zeit kühler stellen", needs: [is(CLIMATE)], model: { triggers: [{ k: "time", at: "20:00" }], actions: [{ k: "do", entity: "", service: "set_temperature", value: 17, want: CLIMATE }] } },
    ],
  },
  {
    group: "Kommen und Gehen", tone: "car",
    list: [
      { icon: LogOut, title: "Beim Verlassen", text: "Wenn „Abwesend“ eingeschaltet wird", needs: [is([AWAY])], model: { triggers: [{ k: "state", entity: AWAY, to: "on", min: 0 }], actions: [pick] } },
      { icon: Footprints, title: "Abwesend von selbst", text: "Zehn Minuten, nachdem der Letzte gegangen ist", needs: [is([AWAY]), is(["person"])], model: { alias: "Abwesend von selbst", triggers: [{ k: "number", entity: HOME, op: "below", value: 1, min: 10 }], actions: [{ k: "do", entity: AWAY, service: "turn_on" }] } },
      {
        icon: VenetianMask, title: "Als wäre jemand da", text: "Licht am Abend, solange „Abwesend“ an ist", needs: [is([AWAY]), is(LIGHT)],
        model: { alias: "Als wäre jemand da", triggers: [{ k: "sun", event: "sunset", offset: 30 }], conditions: [{ k: "state", entity: AWAY, to: "on" }], actions: [light("turn_on"), { k: "wait", min: 180 }, light("turn_off")] },
      },
    ],
  },
  {
    group: "Strom", tone: "battery",
    list: [
      { icon: Sun, title: "Sonnenstrom nutzen", text: "Gerät einschalten, wenn genug übrig ist", needs: [is([SURPLUS])], model: { triggers: [{ k: "number", entity: SURPLUS, op: "above", value: 1500, min: 10 }], actions: [pick] } },
      { icon: Bell, title: "Sonne satt", text: "Meldung, wenn jetzt gut Zeit zum Waschen wäre", needs: [is([SURPLUS])], model: { alias: "Sonne satt", triggers: [{ k: "number", entity: SURPLUS, op: "above", value: 2500, min: 15 }], conditions: [{ k: "time", from: "09:00", to: "16:00" }, { k: "pause", min: 720 }], actions: [{ k: "notify", title: "Sonne satt", message: "Gerade sind [Wert] übrig – gute Zeit für Waschmaschine oder Spüler." }] } },
      { icon: Euro, title: "Zur günstigsten Zeit einschalten", text: "Gerät läuft, wenn der Strom am wenigsten kostet", forecast: true, sun: true, model: { triggers: [{ k: "cheap", len: 0, from: "00:00", to: "00:00" }], actions: [pick] } },
      { icon: Bell, title: "Strom ist günstig", text: "Meldung, wenn tagsüber die billigsten Stunden anfangen", forecast: true, sun: true, model: { alias: "Strom ist günstig", triggers: [{ k: "cheap", len: 180, from: "07:00", to: "22:00" }], actions: [{ k: "notify", title: "Strom ist gerade günstig", message: "Bis [Ende] Uhr kostet er am wenigsten – gute Zeit für Waschmaschine oder Spüler." }] } },
      { icon: Car, title: "Auto günstig laden", text: "Nachts in den billigsten Stunden, sonst mit Sonne", forecast: true, needs: [is(["automation.jotunland_wallbox_pv_ueberschuss"])], model: { triggers: [{ k: "cheap", len: 240, from: "20:00", to: "06:00" }], conditions: [{ k: "state", entity: CHARGE_MODE, to: "PV-Überschuss" }], actions: [{ k: "do", entity: CHARGE_MODE, service: "select_option", value: "Sofort" }] } },
    ],
  },
];

/** Vorlagen, für die es im Haus Geräte gibt */
export const shownRecipes = (infos: EntityInfo[], forecast: boolean) =>
  RECIPES.map((g) => ({ ...g, list: g.list.filter((r) => (!r.forecast || forecast) && (r.needs ?? []).every((fits) => infos.some((i) => fits(i, infos)))) })).filter((g) => g.list.length);

type Filled = Recipe & { tone: Tone; model: Model };
/** Vorlagen für einen gerade verbundenen Taster */
export const recipesForButton = (device: string, infos: EntityInfo[]): Filled[] =>
  shownRecipes(infos, false).flatMap((g) => g.list.filter((r) => r.model.triggers?.[0].k === "button").map((r) => ({ ...r, tone: g.tone, model: { ...modelOf(r, infos), triggers: [{ k: "button", device, press: {} }] } })));

/** Vorlagen, in denen ein gerade verbundenes Gerät mitspielt, schon mit ihm gefüllt */
export function recipesFor(own: EntityInfo[], infos: EntityInfo[], forecast: boolean, sun?: Cheap["sun"]): Filled[] {
  return shownRecipes(infos, forecast).flatMap((g) => g.list.flatMap((r) => {
    const m = modelOf(r, infos, sun);
    // Eine Batterie hat fast jedes Gerät – das ist kein Vorschlag wert
    const steps = [...(r.model.triggers ?? []), ...(r.model.actions ?? [])], want = steps.map(wantOf).filter((w) => w && w !== BATTERY);
    for (const w of want) {
      const hit = own.find((i) => is(w!)(i, infos) && r.needs?.some((fits) => fits(i, infos)));
      if (hit) return [{ ...r, tone: g.tone, model: r.all ? m : fillSame(m, w, { k: "state", entity: hit.id, to: "" }) }];
    }
    // „irgendein Gerät“ ist bei einer Steckdose oder einem Schalter gemeint
    const sw = own.find((i) => i.domain === "switch");
    return sw && steps.includes(pick) && steps[0].k !== "button" ? [{ ...r, tone: g.tone, model: { ...m, actions: [{ k: "do", entity: sw.id, service: steps[0].k === "state" ? "turn_off" : "turn_on" }] } }] : [];
  }));
}

/** sun: wie eigener Strom zählt; undefined, solange es keine Sonnenvorhersage gibt */
export function modelOf(r: Recipe, infos: EntityInfo[], sun?: Cheap["sun"]): Model {
  const m = { ...emptyModel(), ...r.model };
  if (r.sun && sun) m.triggers = m.triggers.map((t) => (t.k === "cheap" ? { ...t, sun } : t));
  if (!r.all) return m;
  const [entity, ...more] = candidates(infos, r.all.use, r.all.want, r.all.skip);
  return entity ? fillSame(m, r.all.want, { k: "state", entity, more, to: "" }) : m;
}
