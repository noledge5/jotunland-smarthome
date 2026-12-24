import type { HassEntities } from "home-assistant-js-websocket";
import type { Sample } from "./history";
import { dayKey } from "./roomPlan";

/* ------------------------------------------------------------------------- *
 * Günstigste Zeit: die billigsten Stunden am Stück in einem Zeitraum.
 * Gerechnet wird zweimal: hier für Vorschau und Rückblick, als Vorlage in
 * Home Assistant fürs Starten. Immer beide ändern – guenstig.test.ts vergleicht
 * mit Ergebnissen, die Home Assistant selbst ausgerechnet hat.
 * ------------------------------------------------------------------------- */

/** Sensor im Paket: Börsenpreise von gestern bis morgen */
export const PRICES = "sensor.jotunland_strompreise";
/** Kürzer lohnt nicht: Die Börse handelt Viertelstunden */
export const SHORTEST = 15;

export interface Cheap {
  /** Dauer in Minuten */
  len: number;
  /** frühestens – fertig bis. Zweimal dieselbe Uhrzeit = 24 Stunden, 00:00–00:00 also irgendwann am Tag */
  from: string;
  to: string;
  /** Anlass ist nicht der Beginn der Stunden, sondern ihr Ende */
  end?: boolean;
}

/** Je Tag JJJJ-MM-TT die Preise in Hundertstel Cent je kWh, eine Zahl je Viertelstunde ab Mitternacht. seit: ab wann bekannt (Unix-Zeit) */
export type PriceDays = Record<string, { seit: number; preise: number[] }>;
export const priceDays = (s: HassEntities): PriceDays => (s[PRICES]?.attributes.tage as PriceDays | undefined) ?? {};

/** „20:00“–„06:00“ in Minuten */
export const spanOf = (z: Pick<Cheap, "from" | "to">): number => {
  const [a, b] = [z.from, z.to].map((t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)));
  return b > a ? b - a : b - a + 1440;
};
export const wholeDay = (z: Pick<Cheap, "from" | "to">) => z.from === "00:00" && z.to === "00:00";

export interface CheapTime {
  /** Beginn und Ende des Zeitraums */
  from: number;
  to: number;
  start: number;
  end: number;
  /** Börsenpreis im Mittel, ct/kWh ohne Steuern. Fehlt er, waren die Preise nicht bekannt – dann sind es die letzten Stunden im Zeitraum */
  ct?: number;
}

const QUARTER = 900_000;
const at = (d: Date, clock: string, days = 0) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, Number(clock.slice(0, 2)), Number(clock.slice(3, 5)));

/** Beginn des Zeitraums, zu dem ein Moment gehört. shift: 1 = der danach */
export const periodAt = (z: Cheap, t: number, shift = 0): number => {
  const d = new Date(t), a = at(d, z.from);
  return at(d, z.from, (a.getTime() > t ? -1 : 0) + shift).getTime();
};

/** Günstigste Stunden im Zeitraum, der bei a beginnt. after: nur noch, was danach anfängt */
export function cheapIn(z: Cheap, days: PriceDays, a: number, after = a): CheapTime {
  const d = new Date(a), l = z.len * 60_000, b = at(d, z.to, z.to > z.from ? 0 : 1).getTime();
  const s = at(d, "00:00").getTime(), first = dayKey(d), last = dayKey(new Date(b - 1000));
  let start = Math.max(a, b - l), sum: number | undefined;
  const k = Math.ceil(z.len / 15);
  if (days[first] && days[last]) {
    const p = last === first ? days[first].preise : [...days[first].preise, ...days[last].preise];
    const from = Math.max(after, days[first].seit * 1000, days[last].seit * 1000);
    for (let i = Math.ceil((from - s) / QUARTER); i <= Math.floor((b - l - s) / QUARTER); i++) {
      const c = p.slice(i, i + k).reduce((x, y) => x + y, 0);
      // Erst ab 0,1 ct Unterschied lohnt es sich, später anzufangen
      if (sum === undefined || c < sum - 10 * k) (sum = c), (start = s + i * QUARTER);
    }
  }
  return { from: a, to: b, start, end: start + l, ...(sum === undefined ? {} : { ct: sum / k / 100 }) };
}

/** Der Moment, in dem der Ablauf läuft */
export const momentOf = (z: Cheap, x: CheapTime) => (z.end ? x.end : x.start);
/** Der nächste Lauf ab jetzt: in diesem Zeitraum oder im nächsten */
export function nextCheap(z: Cheap, days: PriceDays, now: number): CheapTime {
  // Das Ende der letzten Stunden fällt auf den Beginn des nächsten Zeitraums
  const t = now - (z.end ? Math.min(z.len, 60) * 60_000 : 0), here = cheapIn(z, days, periodAt(z, t));
  return momentOf(z, here) > now ? here : cheapIn(z, days, periodAt(z, t, 1));
}

/**
 * Preise der letzten Tage für den Rückblick, aus dem Verlauf des Preissensors. factor: seine Einheit → ct/kWh.
 * Kurze Lücken (Home Assistant startet neu) überbrückt der letzte Wert. Was live bekannt ist, geht vor.
 */
export function pastDays(list: Sample[], factor: number, from: number, to: number, live: PriceDays): PriceDays {
  const out: PriceDays = {};
  let i = 0, last: { v: number; t: number } | undefined, gone: number | undefined;
  for (let day = from, end: number; day < to; day = end) {
    end = at(new Date(day), "00:00", 1).getTime();
    const key = dayKey(new Date(day)), preise: number[] = live[key]?.preise ?? [];
    if (!live[key])
      for (let t = day + QUARTER / 2; t < end; t += QUARTER) {
        for (; i < list.length && list[i].t <= t; i++) {
          const v = list[i].s.trim() ? Number(list[i].s) : NaN;
          if (Number.isFinite(v)) (last = { v, t: list[i].t }), (gone = undefined);
          else gone ??= list[i].t;
        }
        if (last && t < to && t - (gone ?? t) < 3 * 3_600_000) preise.push(Math.round(last.v * factor * 100));
      }
    // Fest stehen die Preise seit etwa 13 Uhr am Tag davor
    if (preise.length === Math.round((end - day) / QUARTER)) out[key] = { seit: (day - 39_600_000) / 1000, preise };
  }
  return out;
}

/* ------------------------------------------------- Vorlage für Home Assistant -- */

/* Dieselbe Rechnung wie cheapIn(). Der Text steht so in gespeicherten Abläufen und wird Zeichen für Zeichen
   zurückgelesen: Ändert er sich, muss readCheap() den alten weiter kennen. */
const body = (z: Cheap) => `{#- Günstigste Zeit, gebaut im Baukasten von Jotunland. Die Preise kommen aus dem Jotunland-Paket. -#}
{%- set dauer, von, bis, ende = ${z.len}, '${z.from}', '${z.to}', ${z.end ? "true" : "false"} -%}
{%- set tage = state_attr('${PRICES}', 'tage') or {} -%}
{%- set n, l = as_timestamp(now()), dauer * 60 -%}
{#- a bis b: der Zeitraum, der gerade läuft. Am Ende der Stunden zählt der, zu dem sie gehören. -#}
{%- set h = [l, 3600] | min if ende else 0 -%}
{%- set j = as_local(as_datetime(n - h)) -%}
{%- set a = j.replace(hour=von[:2] | int, minute=von[3:] | int, second=0, microsecond=0, fold=0) -%}
{%- set a = a - timedelta(days=1) if as_timestamp(a) > as_timestamp(j) else a -%}
{%- set b = a.replace(hour=bis[:2] | int, minute=bis[3:] | int) -%}
{%- set b = as_timestamp(b if b > a else b + timedelta(days=1)) -%}
{%- set d, z = a.strftime('%Y-%m-%d'), as_local(as_datetime(b - 1)).strftime('%Y-%m-%d') -%}
{%- set s, a = as_timestamp(a.replace(hour=0, minute=0)), as_timestamp(a) -%}
{#- t: Beginn der günstigsten Stunden. Fehlen die Preise, sind es die letzten im Zeitraum – ausfallen soll nichts. -#}
{%- set x = namespace(t=[a, b - l] | max, c=none) -%}
{%- if d in tage and z in tage -%}
{%- set p = tage[d].preise + (tage[z].preise if z != d else []) -%}
{%- set f, k = [a, tage[d].seit, tage[z].seit] | max, (dauer / 15) | round(0, 'ceil') | int -%}
{%- for i in range(((f - s) / 900) | round(0, 'ceil') | int, ((b - l - s) / 900) | round(0, 'floor') | int + 1) -%}
{%- set c = p[i:i + k] | sum -%}
{%- if x.c is none or c < x.c - 10 * k -%}
{%- set x.c = c -%}{%- set x.t = s + i * 900 -%}
{%- endif -%}
{%- endfor -%}
{%- endif -%}
`;

export const cheapTrigger = (z: Cheap) => ({
  trigger: "template",
  value_template: `${body(z)}{#- w: der Moment, auf den es ankommt. War Home Assistant gerade aus, holt er ihn zwei Minuten nach dem Start nach. -#}
{%- set w = [x.t + (l if ende else 0), (state_attr('${PRICES}', 'start') or 0) + 120] | max -%}
{#- m: Beginn des nächsten Zeitraums. Eine Minute davor ist Ruhe, sonst ginge das Nachholen in seinen Start über und er fiele aus. -#}
{%- set m = as_timestamp(as_local(as_datetime(a)) + timedelta(days=1)) + h -%}
{{ w <= n < [w + 600, m - 60] | min and (ende or n < x.t + l) }}`,
  // Beginn, Ende und der Moment, auf den es ankommt
  variables: { guenstig: `${body(z)}{{ [x.t, x.t + l, x.t + (l if ende else 0)] | map('int') | list }}` },
});
/** Nur einmal, auch wenn Home Assistant danach neu startet. Und nichts nachholen, was vor dem Speichern lag. Andere Auslöser lässt sie durch. */
const guard = (saved: number) => `{{ guenstig is not defined or [as_timestamp(this.attributes.last_triggered, 0), ${saved}] | max < guenstig[2] }}`;
export const cheapGuard = (now: number) => ({ condition: "template", value_template: guard(Math.floor(now / 1000)) });
export const isCheapGuard = (o: unknown): boolean => {
  const { value_template: v, ...rest } = (o ?? {}) as Record<string, unknown>;
  return JSON.stringify(rest) === '{"condition":"template"}' && typeof v === "string" && v === guard(Number(/, (\d+)\] \| max </.exec(v)?.[1]));
};
/** Uhrzeit, zu der die günstigsten Stunden vorbei sind. Von Hand gestartet gibt es keine */
export const CHEAP_END = "{{ guenstig[1] | timestamp_custom('%H:%M') if guenstig is defined else '--:--' }}";

/** Vorlage aus cheapTrigger() zurücklesen; null, wenn jemand sie geändert hat */
export function readCheap(value_template: unknown, variables: unknown): Cheap | null {
  const m = typeof value_template === "string" ? /ende = (\d+), '(\d\d:\d\d)', '(\d\d:\d\d)', (true|false) -%}/.exec(value_template) : null;
  if (!m) return null;
  const z: Cheap = { len: Number(m[1]), from: m[2], to: m[3], ...(m[4] === "true" ? { end: true } : {}) }, same = cheapTrigger(z);
  return same.value_template === value_template && JSON.stringify(same.variables) === JSON.stringify(variables) ? z : null;
}
