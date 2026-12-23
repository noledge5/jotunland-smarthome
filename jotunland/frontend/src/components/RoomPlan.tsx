import { useState } from "react";
import { errorText, useHass } from "../ha/HassContext";
import { store, until, useEntityById, useStates } from "../ha/store";
import { fmtTemp, name } from "../format";
import { comingUp, HOUSE, HOUSE_WEEKEND, houseText, houseValue, MANUAL, missingHelpers, missingWeekend, modeOf, MODES, OWN, PLAN_LABEL, PLAN_SENSOR, planIdsOf, planOf, weekendIdsOf, whenText, type NewHelper, type PlanValue } from "../roomPlan";
import { HelperControl } from "./controls";
import { HeatingTimes } from "./DayBand";
import { useMinute } from "./feedback";
import { Segments } from "./ui";

/** Heizplan eines Heizkörpers: Werte fürs ganze Haus, eigene, oder gar keiner */
export function RoomPlan({ climate }: { climate: string }) {
  const { ws, callService, refreshRegistry } = useHass();
  const ids = planIdsOf(climate), weekend = weekendIdsOf(climate);
  const installed = !!useEntityById(PLAN_SENSOR);
  const mode = useStates((s) => modeOf(s, climate));
  const plan = useStates((s) => planOf(s, climate));
  const away = useEntityById("input_boolean.jotunland_abwesend")?.state === "on";
  useMinute();
  const next = useStates((s) => {
    const now = new Date(), n = comingUp(s, now, climate);
    // An der Minutengrenze rechnet Home Assistant noch: erst wieder zeigen, wenn beide dasselbe sagen
    return n && planOf(s, climate)?.komfort !== n.komfort ? `, ${whenText(n.at, now)} dann ${fmtTemp(n.soll)}` : "";
  });
  const house = useStates((s) => houseText(s, fmtTemp));
  const [target, setTarget] = useState<string>();
  const [weekendBusy, setWeekendBusy] = useState(false);
  const [err, setErr] = useState<string>();
  const odd = useStates((s) => mode === OWN && Number(s[ids.absenkung]?.state) > Number(s[ids.komfort]?.state));

  const put = (id: string, value: number | string) =>
    typeof value === "number" ? callService("input_number", "set_value", { entity_id: id, value }) : callService("input_datetime", "set_datetime", { entity_id: id, time: value });
  const fill = (v: PlanValue) => put(ids[v], houseValue(store.states, v));
  /** Helfer anlegen und gleich mit dem Wert fürs Haus füllen, damit sich beim Umschalten nichts ungewollt ändert */
  const make = async (list: NewHelper[], first: (id: string) => Promise<void> | undefined) => {
    for (const h of list) {
      const [domain, object] = h.id.split(".");
      await ws({ type: `${domain}/create`, name: object, ...h.create });
      if (!(await until((s) => !!s[h.id], 8000))) throw new Error("Home Assistant hat die Einstellung nicht angelegt");
      await first(h.id);
      await ws({ type: "config/entity_registry/update", entity_id: h.id, name: h.title });
    }
    if (list.length) void refreshRegistry();
  };

  const choose = async (next: string) => {
    if (next === mode) return;
    setTarget(next);
    setErr(undefined);
    try {
      const missing = missingHelpers(store.states, climate, name(store.states[climate], climate), next);
      // Die Auswahl entsteht zuletzt. Fehlt sie, brach ein früherer Versuch ab: dann alle Werte neu füllen
      const fresh = !store.states[ids.modus];
      await make(missing, (id) => {
        const v = (Object.keys(PLAN_LABEL) as PlanValue[]).find((k) => ids[k] === id);
        return v && fill(v);
      });
      if (fresh && next === OWN) for (const v of (Object.keys(PLAN_LABEL) as PlanValue[]).filter((k) => !missing.some((h) => h.id === ids[k]))) await fill(v);
      await callService("input_select", "select_option", { entity_id: ids.modus, option: next });
      if (!(await until((s) => modeOf(s, climate) === next, 8000))) throw new Error("Home Assistant hat die Auswahl nicht bestätigt");
    } catch (e) {
      setErr(`Nicht umgestellt: ${errorText(e)}`);
    } finally {
      setTarget(undefined);
    }
  };

  const setWeekend = async (on: boolean) => {
    setWeekendBusy(true);
    setErr(undefined);
    try {
      if (on && !store.states[weekend.an]) {
        // Der Schalter entsteht zuletzt: ungefüllte Zeiten (00:00 bis 00:00) hießen „den ganzen Tag heizen“
        const first = (id: string) => {
          const k = (["start", "ende"] as const).find((x) => weekend[x] === id);
          const t = k && store.states[HOUSE_WEEKEND[k]]?.state;
          return k && put(id, t?.includes(":") ? t : houseValue(store.states, k));
        };
        for (const id of [weekend.start, weekend.ende]) if (store.states[id]) await first(id);
        await make(missingWeekend(store.states, climate, name(store.states[climate], climate)), first);
      }
      await callService("input_boolean", on ? "turn_on" : "turn_off", { entity_id: weekend.an });
      if (!(await until((s) => s[weekend.an]?.state === (on ? "on" : "off"), 8000))) throw new Error("Home Assistant hat den Schalter nicht bestätigt");
    } catch (e) {
      setErr(`Nicht umgestellt: ${errorText(e)}`);
    } finally {
      setWeekendBusy(false);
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
              <div className="helpers">{(["komfort", "absenkung"] as const).map((k) => <HelperControl key={k} id={ids[k]} label={PLAN_LABEL[k]} tone="heat" />)}<HeatingTimes ids={ids} weekend={weekend} busy={weekendBusy} onWeekend={(on) => void setWeekend(on)} /></div>
              {odd && <p className="hint bad">Die Absenktemperatur liegt über der Komforttemperatur.</p>}
            </>
          )}
          {plan && <p className="hint" role="status">Gerade gilt: {plan.komfort ? "Komforttemperatur" : "Absenktemperatur"} {fmtTemp(plan.soll)}{away ? " (abwesend)" : plan.fest ? ` (${plan.fest})` : ""}{next}. Von Hand Verstelltes bleibt bis {next ? "dahin" : "zum nächsten Wechsel"}.</p>}
          {err && <p className="hint bad" role="alert">{err}</p>}
        </>
      )}
    </section>
  );
}
