import { CalendarClock, Thermometer } from "lucide-react";
import { useHass } from "../ha/HassContext";
import { useStates } from "../ha/store";
import { Card, Empty, Guard } from "../components/ui";
import { HelperControl, RoomCard } from "../components/controls";
import { AcThorCard, PelletCard } from "../components/systems";
import { StatusLine } from "../components/feedback";
import { openRoom } from "../components/sheets";

const HEATING_HELPERS = [
  "input_number.jotunland_komfort_temperatur",
  "input_number.jotunland_eco_temperatur",
  "input_datetime.jotunland_heizen_start",
  "input_datetime.jotunland_heizen_ende",
  "input_number.jotunland_warmwasser_minimum",
];

export function Heating() {
  const { rooms } = useHass();
  const helpers = useStates((s) => HEATING_HELPERS.filter((id) => s[id]));
  const summary = useStates((s) => {
    const n = rooms.filter((r) => s[r.climate]?.attributes.hvac_action === "heating" && s[r.climate].state !== "off").length;
    return !rooms.length ? "" : n === 0 ? "Kein Raum heizt gerade" : `${n} von ${rooms.length} Räumen ${n === 1 ? "heizt" : "heizen"} gerade`;
  });
  return (
    <div className="view">
      <header className="view-head">
        <div>
          <h1>Heizung</h1>
          {summary && <p className="sub">{summary}</p>}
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
              <div className="helpers">{helpers.map((id) => <HelperControl key={id} id={id} tone="heat" />)}</div>
            </Card>
          </Guard>
        )}
        <Guard name="Warmwasser"><AcThorCard /></Guard>
        <Guard name="Pelletkessel"><PelletCard /></Guard>
      </div>
    </div>
  );
}
