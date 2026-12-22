import { createStore } from "../ha/store";

/** Offenes Detailblatt: eine Entität, ein Raum (Thermostat-ID) oder ein Gerät der Energie */
export type SheetTarget = { kind: "entity"; id: string } | { kind: "room"; climate: string } | { kind: "system"; id: SystemId };
export type SystemId = "battery" | "wallbox" | "acthor" | "pellet";

export const sheetStore = createStore<SheetTarget | null>(null);
export const openEntity = (id: string) => sheetStore.set({ kind: "entity", id });
export const openRoom = (climate: string) => sheetStore.set({ kind: "room", climate });
export const openSystem = (id: SystemId) => sheetStore.set({ kind: "system", id });
export const closeSheet = () => sheetStore.set(null);
