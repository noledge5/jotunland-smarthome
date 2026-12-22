import { useEffect, useMemo, useState } from "react";
import type { HassEntities } from "home-assistant-js-websocket";
import { errorText, useHass } from "../ha/HassContext";
import { automationAppears, automationById, store, until, useEntityById, useStates } from "../ha/store";
import { fmtState, name } from "../format";
import { buildSensorAutomation, INTERN, isExtern, roomSensors, sensorOf, trvOf } from "../roomSensor";
import { NOT_LOADED } from "../automation";
import { Segments, Toggle } from "./ui";

/** Heizkörperthermostat nach dem Raumthermometer regeln lassen – nur bei Thermostaten, die das können */
export function RoomSensor({ climate }: { climate: string }) {
  const { infos, meta, rooms, automationApi, callService } = useHass();
  const trv = useMemo(() => trvOf(climate, meta, store.states), [climate, meta, infos]);
  const sensors = useMemo(() => (trv ? roomSensors(trv, meta, infos) : []), [trv, meta, infos]);
  const auto = useStates((s) => {
    const a = trv && automationById(s, trv.automationId);
    return a ? `${a.entity_id}|${a.state}` : "";
  });
  const [autoEntity, autoState] = auto.split("|");
  const mode = useEntityById(trv?.select)?.state;
  const [used, setUsed] = useState<string>();
  const [choice, setChoice] = useState<string>();
  /** Ziel, solange umgestellt wird */
  const [target, setTarget] = useState<boolean>();
  const busy = target !== undefined;
  const [err, setErr] = useState<string>();
  const sensor = choice ?? used ?? sensors[0]?.id;
  const reading = useEntityById(sensor);

  const automationId = trv?.automationId;
  useEffect(() => {
    if (!automationId || !autoEntity) return setUsed(undefined);
    let stopped = false;
    automationApi<Record<string, unknown>>("GET", automationId).then((c) => !stopped && setUsed(sensorOf(c)), () => undefined);
    return () => void (stopped = true);
  }, [automationApi, automationId, autoEntity]);

  if (!trv) return null;
  const on = !!autoEntity;
  const extern = isExtern(mode);

  const run = async (to: boolean, f: () => Promise<void>) => {
    setTarget(to);
    setErr(undefined);
    try {
      await f();
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setTarget(undefined);
    }
  };
  const confirmed = (check: (s: HassEntities) => boolean) => until(check, 60_000);
  const start = (id: string) =>
    run(true, async () => {
      const room = rooms.find((r) => r.climate === climate)?.name ?? name(store.states[climate], climate);
      await automationApi("POST", trv.automationId, buildSensorAutomation(trv, id, room));
      if (!(await automationAppears(trv.automationId, 10_000))) throw new Error(NOT_LOADED);
      setUsed(id);
      const a = automationById(store.states, trv.automationId)!;
      if (a.state === "off") await callService("automation", "turn_on", { entity_id: a.entity_id });
      await callService("automation", "trigger", { entity_id: a.entity_id });
      if (!(await confirmed((s) => isExtern(s[trv.select]?.state)))) throw new Error("Das Thermostat hat noch nicht umgeschaltet. Jotunland versucht es weiter.");
    });
  const ownSensor = async () => {
    const e = store.states[trv.select];
    const option = ((e?.attributes.options as string[] | undefined) ?? []).find((o) => INTERN.includes(o));
    if (!option) throw new Error("Das Thermostat ist gerade nicht erreichbar. Schalte es gleich noch einmal um.");
    await callService("select", "select_option", { entity_id: trv.select, option });
    if (!(await confirmed((s) => s[trv.select]?.state === option))) throw new Error("Das Thermostat hat noch nicht bestätigt, dass es wieder selbst misst. Bitte gleich noch einmal versuchen.");
  };
  const stop = () =>
    run(false, async () => {
      // erst die Übertragung beenden, sonst stellt sie gleich wieder um
      if (on) await automationApi("DELETE", trv.automationId);
      setChoice(undefined);
      await ownSensor();
    });

  const sensorName = (id: string) => {
    const i = infos.find((x) => x.id === id);
    return i?.device?.name_by_user || i?.device?.name || name(store.states[id], id);
  };
  const label = reading ? `${sensorName(reading.entity_id)} (${fmtState(reading)})` : "der Raumfühler";
  const paused = on && autoState === "off";
  const text = busy ? "wird umgestellt – das Thermostat meldet sich nur ab und zu …"
    : paused ? "Angehalten: Das Thermostat bekommt keine Werte mehr."
    : on && extern ? `Regelt nach: ${label}`
    : on ? "Vom Raumfühler kommt nichts Brauchbares, das Thermostat misst selbst."
    : extern ? "Das Thermostat wartet auf einen externen Fühler, den Jotunland nicht steuert."
    : sensors.length ? `Misst jetzt selbst, direkt am Heizkörper. Genauer: ${label}`
    : "Geht mit einem Raumthermometer im selben Raum.";
  const pick = (id: string) => {
    setChoice(id);
    if (on) void start(id);
  };

  return (
    <div className="room-sensor">
      <div className="helper">
        <span className="helper-text"><span className="helper-label">Nach Raumfühler heizen</span><small className="muted" role="status">{text}</small></span>
        {(on || sensors.length > 0) && !(extern && !on) && <Toggle label="Nach Raumfühler heizen" on={target ?? on} busy={busy} disabled={busy} onChange={(v) => void (v ? start(sensor) : stop())} />}
      </div>
      {sensors.length > 1 && <Segments label="Raumfühler" value={sensor} disabled={busy} options={sensors.map((s) => ({ value: s.id, label: sensorName(s.id) }))} onChange={pick} />}
      {(paused || (extern && !on)) && !busy && (
        <div className="btn-row">
          {paused && <button type="button" className="btn small" onClick={() => void start(sensor)}>Fortsetzen</button>}
          {!on && <button type="button" className="btn small" onClick={() => void stop()}>Wieder selbst messen</button>}
        </div>
      )}
      {err && <p className="hint bad" role="alert">{err}</p>}
    </div>
  );
}
