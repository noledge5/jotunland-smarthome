import { CalendarClock, Thermometer } from "lucide-react";
import { useHass } from "../ha/HassContext";
import { useStates } from "../ha/store";
import { Card, Empty, Guard } from "../components/ui";
import { fmtTemp } from "../format";
import { HelperControl, RoomCard } from "../components/controls";
import { HeatingTimes } from "../components/DayBand";
import { AcThorCard, PelletCard } from "../components/systems";
import { StatusLine, useMinute } from "../components/feedback";
import { openRoom } from "../components/sheets";
import { boostUntil, comingUp, HOUSE, modeOf, OWN, whenText } from "../roomPlan";

const HEATING_HELPERS = [
  "input_number.jotunland_komfort_temperatur",
  "input_number.jotunland_eco_temperatur",
  "input_number.jotunland_warmwasser_minimum",
];

export function Heating() {
  const { rooms } = useHass();
  const helpers = useStates((s) => HEATING_HELPERS.filter((id) => s[id]));
  const special = useStates((s) => rooms.filter((r) => modeOf(s, r.climate) !== HOUSE).map((r) => `${r.climate}|${modeOf(s, r.climate)}`));
  const summary = useStates((s) => {
    const n = rooms.filter((r) => s[r.climate]?.attributes.hvac_action === "heating" && s[r.climate].state !== "off").length;
    return !rooms.length ? "" : n === 0 ? "Kein Raum heizt gerade" : `${n} von ${rooms.length} Räumen ${n === 1 ? "heizt" : "heizen"} gerade`;
  });
  useMinute();
  const next = useStates((s) => {
    const now = new Date(), boost = boostUntil(s);
    if (boost) return `Boost bis ${whenText(boost, now).replace("um ", "")}`;
    const n = rooms.some((r) => modeOf(s, r.climate) === HOUSE) ? comingUp(s, now) : undefined;
    return n ? `${whenText(n.at, now).replace(/^./, (c) => c.toUpperCase())} ${n.komfort ? "wärmer" : "kühler"}: ${fmtTemp(n.soll)}` : "";
  });
  return (
    <div className="view">
      <header className="view-head">
        <div>
          <h1>Heizung</h1>
          {(summary || next) && <p className="sub">{[summary, next].filter(Boolean).join(" · ")}</p>}
        </div>
      </header>
      <Guard name="Räume">
        {rooms.length === 0 ? (
          <Empty icon={Thermometer}>Noch keine Thermostate in Home Assistant gefunden. Wie sie angelernt werden, steht in der <a href="#/einrichtung/anleitungen/trvzb">Anleitung</a>.</Empty>
        ) : (
          <div className="rooms">
            {rooms.map((r) => <RoomCard key={r.climate} id={r.climate} title={r.name} windowId={r.window} humidityId={r.humidity} onOpen={() => openRoom(r.climate)} />)}
          </div>
        )}
      </Guard>
      <div className="cards">
        {helpers.length > 0 && (
          <Guard name="Heizprogramm">
            <Card title="Heizprogramm" icon={CalendarClock} tone="heat">
              <StatusLine name="Jotunland Heizung" />
              <div className="helpers">{helpers.filter((id) => !/warmwasser/.test(id)).map((id) => <HelperControl key={id} id={id} tone="heat" />)}<HeatingTimes />{helpers.filter((id) => /warmwasser/.test(id)).map((id) => <HelperControl key={id} id={id} tone="heat" />)}</div>
              {special.length > 0 && (
                <div className="field">
                  <span>Mit eigenem Heizplan</span>
                  <div className="chips">
                    {special.map((x) => {
                      const [climate, mode] = x.split("|");
                      return <button key={climate} type="button" className="chip" onClick={() => openRoom(climate)}>{rooms.find((r) => r.climate === climate)?.name}{mode === OWN ? "" : " (von Hand)"}</button>;
                    })}
                  </div>
                </div>
              )}
            </Card>
          </Guard>
        )}
        <Guard name="Warmwasser"><AcThorCard /></Guard>
        <Guard name="Pelletkessel"><PelletCard /></Guard>
      </div>
    </div>
  );
}
