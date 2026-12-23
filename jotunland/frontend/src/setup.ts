import { useEffect, useMemo, useState } from "react";
import { load } from "./load";
import { useHass } from "./ha/HassContext";
import { store, useEntityById, useStates } from "./ha/store";
import { suggestDevices, type DeviceSuggestion } from "./discovery";

/** Die wichtigsten Funktionen je Gerät – daran misst der Assistent "erkannt". */
export const CORE_SLOTS: { group: string; slots: string[] }[] = [
  { group: "Solar", slots: ["energy.pv_power"] },
  { group: "Wallbox", slots: ["wallbox.power", "wallbox.charging_switch"] },
  { group: "AC THOR", slots: ["acthor.temperature", "acthor.power"] },
  { group: "Pelletkessel", slots: ["pellet.boiler_temp", "pellet.state"] },
];

export const HELPER_MARKER = "input_select.jotunland_wallbox_modus";

/** Adapter- und Hilfsskripte des Pakets – Bausteine der Automationen, keine Schnellaktionen */
export const INTERNAL_SCRIPT = /^script\.jotunland_(wallbox_(start|stop|strom)|pellet_anfordern|melden|thermostate)$/;

// Das HA-Paket (YAML-Vorlage) erst laden, wenn die Startseite steht – es wird nur zum Vergleich gebraucht
type PackageModule = typeof import("./haPackage");
let loaded: PackageModule | undefined;
export function usePackageModule(): PackageModule | undefined {
  const [mod, setMod] = useState(loaded);
  useEffect(() => {
    if (loaded) return setMod(loaded);
    let stop = false;
    const t = window.setTimeout(() => {
      load(() => import("./haPackage")).then(
        (m) => {
          loaded = m;
          if (!stop) setMod(m);
        },
        () => undefined,
      );
    }, 300);
    return () => {
      stop = true;
      window.clearTimeout(t);
    };
  }, []);
  return mod;
}

/** Was ist eingerichtet, was fehlt noch? Grundlage für Assistent und Hinweis auf der Übersicht. */
export function useSetupState() {
  const { infos, devices, areas, mapping, rooms, addon, registryAvailable, ready } = useHass();
  const mod = usePackageModule();
  const helpersInstalled = !!useEntityById(HELPER_MARKER);
  const helpersNeedingDefaults = useStates((s) => (mod ? Object.keys(mod.HELPER_DEFAULTS).filter((id) => needsDefault(s[id])) : []));

  return useMemo(() => {
    const suggestions = registryAvailable ? suggestDevices(infos, devices, areas).filter((s) => s.suggestedName || s.suggestedArea) : [];
    const groups = CORE_SLOTS.map((g) => ({ group: g.group, found: g.slots.some((s) => !!mapping[s]) }));
    const pkg = mod?.renderPackage(mapping, rooms);
    const hausCurrent = !addon?.haus || addon.haus.files.every((f) => f.current);
    // Fingerabdruck des installierten Pakets (meldet das Add-on ab Paket 8) – erkennt auch eine
    // geänderte Zuordnung bei gleicher Version. Ältere Add-ons melden ihn nicht → nur Version.
    const installedHash = addon?.package.hash;
    const packageCurrent =
      addon && mod && pkg
        ? addon.package.installed && (addon.package.version ?? 0) >= mod.PACKAGE_VERSION && (!installedHash || installedHash === pkg.hash) && hausCurrent
        : helpersInstalled;
    const windowRooms = rooms.filter((r) => r.window).length;
    // solange noch geladen wird, keine offenen Schritte behaupten
    const settled = !!mod && ready && addon !== undefined;
    const open = settled ? [!packageCurrent, suggestions.length > 0, helpersInstalled && helpersNeedingDefaults.length > 0].filter(Boolean).length : 0;
    return { suggestions, groups, pkg, helpersInstalled, packageCurrent, helpersNeedingDefaults, windowRooms, open };
  }, [infos, devices, areas, mapping, rooms, addon, registryAvailable, ready, mod, helpersInstalled, helpersNeedingDefaults]);
}

function needsDefault(e?: { state: string; attributes: Record<string, unknown> }): boolean {
  if (!e) return false;
  if (e.attributes.has_time !== undefined) return e.state === "00:00:00";
  return e.attributes.min !== undefined && Number(e.state) === Number(e.attributes.min);
}

export function useSetupActions() {
  const { ws, refreshRegistry, callService, addonApi, refreshAddon } = useHass();

  const applySuggestions = async (list: DeviceSuggestion[]) => {
    for (const s of list) {
      const msg: Record<string, unknown> = { type: "config/device_registry/update", device_id: s.device.id };
      if (s.suggestedName) msg.name_by_user = s.suggestedName;
      if (s.suggestedArea) msg.area_id = s.suggestedArea.area_id;
      await ws(msg);
    }
    await refreshRegistry();
  };

  const applyDefaults = async () => {
    const { HELPER_DEFAULTS } = await load(() => import("./haPackage"));
    for (const [id, value] of Object.entries(HELPER_DEFAULTS)) {
      if (!needsDefault(store.states[id])) continue;
      if (id.startsWith("input_datetime.")) await callService("input_datetime", "set_datetime", { entity_id: id, time: value });
      else await callService("input_number", "set_value", { entity_id: id, value });
    }
  };

  const installPackage = async (yaml: string) => {
    const res = await addonApi<{ ok: boolean; steps: string[]; restarting: boolean }>("install", { yaml, restart: true });
    await refreshAddon();
    return res;
  };

  return { applySuggestions, applyDefaults, installPackage };
}
