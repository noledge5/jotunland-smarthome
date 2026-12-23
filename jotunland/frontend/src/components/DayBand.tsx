import { useEffect, useRef, useState } from "react";
import { Moon, Sun } from "lucide-react";
import { useEntityById } from "../ha/store";
import { fmtTemp, num, unavailable } from "../format";
import { HOUSE_IDS, HOUSE_WEEKEND, isWeekend, PLAN_LABEL, type WeekendIds } from "../roomPlan";
import { Band, type Edge } from "./Band";
import { HelperControl } from "./controls";
import { useConfirm, useMinute, WAIT } from "./feedback";
import { Segments, Toggle } from "./ui";

type BandIds = Record<"komfort" | "absenkung" | Edge, string>;

/** Komfortzeit eines Tages auf dem Band. Gesendet wird erst beim Loslassen. */
export function DayBand({ ids, today }: { ids: BandIds; /** Band zeigt den heutigen Tag: Strich für jetzt */ today: boolean }) {
  const start = useEntityById(ids.start), ende = useEntityById(ids.ende);
  const warm = useEntityById(ids.komfort), cool = useEntityById(ids.absenkung);
  const fb = { start: useConfirm<string>(), ende: useConfirm<string>() };
  if (!start || !ende || unavailable(start) || unavailable(ende)) return null;
  const temp = (e?: typeof warm) => (e && num(e) !== undefined ? fmtTemp(num(e)).replace(",0", "") : "");
  return (
    <div className="dayplan">
      <Band
        start={fb.start.sending ? fb.start.value! : start.state}
        ende={fb.ende.sending ? fb.ende.value! : ende.state}
        labels={PLAN_LABEL}
        now={today}
        inside={<><Sun size={14} /> {temp(warm)}</>}
        outside={<><Moon size={14} /> {temp(cool)}</>}
        sending={{ start: fb.start.sending, ende: fb.ende.sending }}
        onChange={(edge, t) => void fb[edge].send(t, (s) => s[ids[edge]]?.state.slice(0, 5) === t, WAIT.schalter, "input_datetime", "set_datetime", { entity_id: ids[edge], time: `${t}:00` })}
      />
      <HelperControl id={ids.start} label={PLAN_LABEL.start} />
      <HelperControl id={ids.ende} label={PLAN_LABEL.ende} />
    </div>
  );
}

/** Heizzeiten für alle Tage, auf Wunsch getrennt nach Woche und Wochenende.
 *  onWeekend: Schalter eines Heizkörpers – seine Helfer entstehen erst beim Einschalten. */
export function HeatingTimes({ ids = HOUSE_IDS, weekend = HOUSE_WEEKEND, onWeekend, busy }: { ids?: BandIds; weekend?: WeekendIds; onWeekend?: (on: boolean) => void; busy?: boolean }) {
  useMinute();
  // Ältere Pakete kennen kein Wochenende
  const supported = !!useEntityById(HOUSE_WEEKEND.an);
  const on = useEntityById(weekend.an)?.state === "on";
  const now = isWeekend(new Date());
  const [tab, setTab] = useState(now ? "we" : "wt");
  const before = useRef(on);
  useEffect(() => {
    // Gerade eingeschaltet: gleich zeigen, was es jetzt einzustellen gibt
    if (on && !before.current) setTab("we");
    before.current = on;
  }, [on]);
  const we = on && tab === "we";
  return (
    <>
      {supported && (onWeekend
        ? <div className="helper"><span>{WEEKEND_LABEL}</span><Toggle on={busy ? !on : on} busy={busy} disabled={busy} label={WEEKEND_LABEL} onChange={onWeekend} /></div>
        : <HelperControl id={weekend.an} label={WEEKEND_LABEL} />)}
      {on && <Segments label="Tage" value={tab} onChange={setTab} options={[{ value: "wt", label: "Mo – Fr" }, { value: "we", label: "Sa + So" }]} />}
      <DayBand key={we ? "we" : "wt"} ids={we ? { ...ids, start: weekend.start, ende: weekend.ende } : ids} today={!on || we === now} />
    </>
  );
}
const WEEKEND_LABEL = "Am Wochenende andere Zeiten";
