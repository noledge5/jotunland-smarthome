import packageYaml from "../../homeassistant/packages/jotunland.yaml?raw";
import { dayKey, type Holidays } from "./roomPlan";

/**
 * Feiertage für die Demo, gerechnet wie sensor.jotunland_feiertage im Paket und mit dessen Tabelle.
 * Im echten Haus kommt die fertige Liste aus Home Assistant.
 */
const TABLE = JSON.parse(/set feste = (\[[\s\S]*?\]) -%\}/.exec(packageYaml)![1]) as [day: string | number, name: string, lands?: string[]][];
/** Auswahl wie im Paket; die erste gilt nach der Installation */
export const HOLIDAY_OPTIONS = /\n {2}jotunland_feiertage:[\s\S]*?options:\n((?: {6}- .*\n)+)/.exec(packageYaml)![1].trim().split("\n").map((l) => l.trim().slice(2));

/** Ostersonntag nach Oudin, in dieser kurzen Form gültig von 2000 bis 2099 */
function easter(y: number, plus = 0): Date {
  const q = (a: number, b: number) => Math.floor(a / b);
  const g = y % 19, h = (19 * g + 24) % 30, i = h - q(h, 28) * (1 - q(29, h + 1) * q(21 - g, 11));
  return new Date(y, 2, 28 + i - ((y + q(y, 4) + i + 1) % 7) + plus);
}

/** Feiertage von letztem bis nächstem Jahr */
export function holidays(choice: string, year: number): Holidays {
  const out: Holidays = {}, land = choice.split(" (")[0];
  if (choice === "Keine") return out;
  for (let y = year - 1; y <= year + 1; y++)
    for (const [day, name, lands] of TABLE) {
      if (lands && !lands.includes(choice) && !lands.includes(land)) continue;
      const d = typeof day === "number" ? easter(y, day) : new Date(y, Number(day.slice(0, 2)) - 1, Number(day.slice(3)));
      // Buß- und Bettag ist der letzte Mittwoch bis zum 22. November
      if (day === "11-22") d.setDate(d.getDate() - ((d.getDay() + 4) % 7));
      out[dayKey(d)] = name;
    }
  return out;
}
