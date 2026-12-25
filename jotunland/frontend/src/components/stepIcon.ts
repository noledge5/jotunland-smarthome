import { Bell, CalendarDays, Clock, Euro, Gauge, Hourglass, Moon, Palmtree, Pointer, Power, Sun, SunDim, Sunset, TimerReset, Users, type LucideIcon } from "lucide-react";
import { AWAY, HOME, SURPLUS, type Step } from "../automation";
import { store } from "../ha/store";
import { iconFor } from "./controls";

/** Symbol eines Schritts in der Liste */
export function stepIcon(x: Step): LucideIcon {
  if (x.k === "time") return Clock;
  if (x.k === "sun") return Sunset;
  if (x.k === "cheap") return Euro;
  if (x.k === "button") return Pointer;
  if (x.k === "days") return CalendarDays;
  if (x.k === "dark") return Moon;
  if (x.k === "pause") return TimerReset;
  if (x.k === "notify") return Bell;
  if (x.k === "wait" || x.k === "until") return Hourglass;
  if (x.k === "dim") return SunDim;
  if (x.entity === SURPLUS) return Sun;
  if (x.entity === HOME) return Users;
  if (x.entity === AWAY) return Palmtree;
  const e = store.states[x.entity];
  return e ? iconFor(e) : x.k === "number" ? Gauge : Power;
}
