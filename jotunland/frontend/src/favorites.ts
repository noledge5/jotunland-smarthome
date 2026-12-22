import { useCallback, useEffect } from "react";
import { errorText, useHass } from "./ha/HassContext";
import { createStore } from "./ha/store";

/* Lieblingsgeräte für die Startseite: je HA-Benutzer gespeichert, also auf Handy und Rechner gleich.
   Der Browser merkt sie sich nur, damit sie beim Öffnen sofort dastehen. */
const USER_KEY = "jotunland_favoriten";
const LOCAL_KEY = "jotunland.favoriten";

const ids = (x: unknown): string[] => (Array.isArray(x) ? [...new Set(x.filter((i): i is string => typeof i === "string"))] : []);

function cached(): string[] {
  try {
    return ids(JSON.parse(localStorage.getItem(LOCAL_KEY) ?? "[]"));
  } catch {
    return [];
  }
}

export const pin = (id: string) => (list: string[]) => (list.includes(id) ? list : [...list, id]);
export const unpin = (id: string) => (list: string[]) => list.filter((x) => x !== id);
/** Einen Platz nach vorn */
export const moveUp = (id: string) => (list: string[]) => {
  const i = list.indexOf(id);
  return i < 1 ? list : [...list.slice(0, i - 1), id, list[i - 1], ...list.slice(i + 1)];
};

const favorites = createStore<string[]>(cached());
let queue: Promise<unknown> = Promise.resolve();
let waiting = 0;

export function useFavorites() {
  const { ws, status, isDemo, notify } = useHass();
  const list = favorites.use();

  const keep = useCallback(
    (next: string[]) => {
      favorites.set(next);
      if (isDemo) return;
      try {
        localStorage.setItem(LOCAL_KEY, JSON.stringify(next));
      } catch {
        /* steht dann erst nach dem Verbinden da */
      }
    },
    [isDemo],
  );
  const read = useCallback(() => ws<{ value: unknown }>({ type: "frontend/get_user_data", key: USER_KEY }).then((r) => ids(r?.value)), [ws]);

  useEffect(() => {
    if (status !== "connected") return;
    read().then((l) => !waiting && keep(l), () => undefined);
  }, [status, read, keep]);

  /** Sofort zeigen, dann auf den Stand in Home Assistant anwenden – vielleicht wurde er auf einem anderen Gerät geändert */
  const change = useCallback(
    (edit: (list: string[]) => string[]) => {
      favorites.set(edit);
      waiting++;
      queue = queue.then(async () => {
        let next: string[] | undefined;
        try {
          next = edit(await read());
          await ws({ type: "frontend/set_user_data", key: USER_KEY, value: next });
        } catch (e) {
          next = cached();
          notify(`Favoriten nicht gespeichert: ${errorText(e)}`, "bad");
        }
        if (!--waiting) keep(next);
      });
    },
    [ws, read, keep, notify],
  );
  return { list, change };
}
