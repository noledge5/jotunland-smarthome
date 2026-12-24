import { createUserData } from "./userData";

/* Lieblingsgeräte für die Startseite */

export const pin = (id: string) => (list: string[]) => (list.includes(id) ? list : [...list, id]);
export const unpin = (id: string) => (list: string[]) => list.filter((x) => x !== id);
/** Einen Platz nach vorn */
export const moveUp = (id: string) => (list: string[]) => {
  const i = list.indexOf(id);
  return i < 1 ? list : [...list.slice(0, i - 1), id, list[i - 1], ...list.slice(i + 1)];
};

const ids = (x: unknown): string[] => (Array.isArray(x) ? [...new Set(x.filter((i): i is string => typeof i === "string"))] : []);

const useList = createUserData<string[]>({ key: "jotunland_favoriten", local: "jotunland.favoriten", parse: ids, what: "Favoriten" });
export function useFavorites() {
  const { value: list, change } = useList();
  return { list, change };
}
