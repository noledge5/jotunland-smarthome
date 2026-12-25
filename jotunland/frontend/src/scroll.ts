import { useDeferredValue } from "react";

/** Scrollposition je Seite: zurück zur Liste heißt zurück an dieselbe Stelle */
export const scrollAt = new Map<string, number>();

/**
 * Was erst beim Scrollen zu sehen ist, kommt einen Augenblick später: Die Seite steht dann schneller da.
 * Wer hier schon weiter unten war, bekommt alles auf einmal, sonst ginge es nicht zurück an dieselbe Stelle.
 */
export const useRest = (page: string): boolean => useDeferredValue(true, (scrollAt.get(page) ?? 0) > 0);
