import { useState } from "react";
import { errorText, useHass } from "../ha/HassContext";
import { store, until, useEntityById, useStates } from "../ha/store";
import { fmtTemp, name } from "../format";
import { HOUSE, houseValue, MANUAL, missingHelpers, modeOf, MODES, OWN, PLAN_LABEL, PLAN_SENSOR, planIdsOf, planOf, type PlanValue } from "../roomPlan";
import { HelperControl } from "./controls";
import { DayBand } from "./DayBand";
import { Segments } from "./ui";

/** Heizplan eines Heizkörpers: Werte fürs ganze Haus, eigene, oder gar keiner */
export function RoomPlan({ climate }: { climate: string }) {
  const { ws, callService, refreshRegistry } = useHass();
  const ids = planIdsOf(climate);
  const installed = !!useEntityById(PLAN_SENSOR);
  const mode = useStates((s) => modeOf(s, climate));
  const plan = useStates((s) => planOf(s, climate));
  const away = useEntityById("input_boolean.jotunland_abwesend")?.state === "on";
  const house = useStates((s) => `${fmtTemp(Number(houseValue(s, "komfort")))} von ${String(houseValue(s, "start")).slice(0, 5)} bis ${String(houseValue(s, "ende")).slice(0, 5)} Uhr, sonst ${fmtTemp(Number(houseValue(s, "absenkung")))}`);
  const [target, setTarget] = useState<string>();
  const [err, setErr] = useState<string>();
  const odd = useStates((s) => mode === OWN && Number(s[ids.absenkung]?.state) > Number(s[ids.komfort]?.state));

  const fill = (v: PlanValue) => {
    const value = houseValue(store.states, v);
    return typeof value === "number"
      ? callService("input_number", "set_value", { entity_id: ids[v], value })
      : callService("input_datetime", "set_datetime", { entity_id: ids[v], time: value });
  };

  const choose = async (next: string) => {
    if (next === mode) return;
    setTarget(next);
    setErr(undefined);
    try {
      const missing = missingHelpers(store.states, climate, name(store.states[climate], climate), next);
      // Die Auswahl entsteht zuletzt. Fehlt sie, brach ein früherer Versuch ab: dann alle Werte neu füllen
      const fresh = !store.states[ids.modus];
      for (const h of missing) {
        const [domain, object] = h.id.split(".");
        await ws({ type: `${domain}/create`, name: object, ...h.create });
        if (!(await until((s) => !!s[h.id], 8000))) throw new Error("Home Assistant hat die Einstellung nicht angelegt");
        // Gleich mit dem Wert fürs Haus füllen, damit sich beim Umschalten nichts ungewollt ändert
        const v = (Object.keys(PLAN_LABEL) as PlanValue[]).find((k) => ids[k] === h.id);
        if (v) await fill(v);
        await ws({ type: "config/entity_registry/update", entity_id: h.id, name: h.title });
      }
      if (fresh && next === OWN) for (const v of (Object.keys(PLAN_LABEL) as PlanValue[]).filter((k) => !missing.some((h) => h.id === ids[k]))) await fill(v);
      if (missing.length) void refreshRegistry();
      await callService("input_select", "select_option", { entity_id: ids.modus, option: next });
      if (!(await until((s) => modeOf(s, climate) === next, 8000))) throw new Error("Home Assistant hat die Auswahl nicht bestätigt");
    } catch (e) {
      setErr(`Nicht umgestellt: ${errorText(e)}`);
    } finally {
      setTarget(undefined);
    }
  };

  return (
    <section className="sheet-section">
      <div className="section-head"><h3>Heizplan</h3></div>
      {!installed ? (
        <p className="muted">Eigene Temperaturen und Zeiten für diesen Heizkörper brauchen die neuen Automationen. Einmal in der <a href="#/einrichtung">Einrichtung</a> auf „Aktualisieren“ tippen.</p>
      ) : (
        <>
          <Segments label="Heizplan" value={target ?? mode} disabled={!!target} options={MODES.map((m) => ({ value: m, label: m }))} onChange={(m) => void choose(m)} />
          {mode === HOUSE && <p className="hint">{house}. Ändern unter Heizung → Heizprogramm.</p>}
          {mode === MANUAL && <p className="hint">Jotunland stellt hier keine Temperatur ein, auch nicht bei „Abwesend“. „Fenster offen“ und „Sommerbetrieb“ schalten weiter aus.</p>}
          {mode === OWN && (
            <>
              <div className="helpers">{(["komfort", "absenkung"] as const).map((k) => <HelperControl key={k} id={ids[k]} label={PLAN_LABEL[k]} tone="heat" />)}<DayBand ids={ids} /></div>
              {odd && <p className="hint bad">Die Absenktemperatur liegt über der Komforttemperatur.</p>}
            </>
          )}
          {plan && <p className="hint" role="status">Gerade gilt: {plan.komfort ? "Komforttemperatur" : "Absenktemperatur"} {fmtTemp(plan.soll)}{away ? " (abwesend)" : ""}. Von Hand Verstelltes bleibt bis zum nächsten Wechsel.</p>}
          {err && <p className="hint bad" role="alert">{err}</p>}
        </>
      )}
    </section>
  );
}
