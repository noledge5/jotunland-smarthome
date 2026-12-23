import { useMemo, useState } from "react";
import { store } from "../ha/store";
import { Car, Droplets, History as HistoryIcon, ListOrdered, RefreshCw } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useHass } from "../ha/HassContext";
import { Badge, Card, Empty, Segments, Skeleton, type Tone } from "../components/ui";
import { DayStrip, StripScale, runSummary } from "../components/Timeline";
import { fmtNum, fmtPower, fmtState, name } from "../format";
import {
  CATEGORY_LABEL,
  addDays,
  fmtClock,
  fmtDay,
  fmtDuration,
  stateText,
  toRows,
  useLogbook,
  useRuns,
  useToday,
  type Category,
  type EventRow,
  type Run,
} from "../history";

const RANGES = [
  { value: "heute", label: "Heute" },
  { value: "gestern", label: "2 Tage" },
  { value: "woche", label: "7 Tage" },
];

function rangeStart(range: string, today: number): number {
  return range === "heute" ? today : range === "gestern" ? addDays(today, -1) : addDays(today, -6);
}

const DEVICES: { slot: string; label: string; icon: LucideIcon; tone: Tone; category: Category }[] = [
  { slot: "acthor.power", label: "Warmwasser · AC THOR", icon: Droplets, tone: "water", category: "warmwasser" },
  { slot: "wallbox.power", label: "Wallbox", icon: Car, tone: "car", category: "wallbox" },
];

const TONE: Record<Category, string> = { warmwasser: "water", wallbox: "car", batterie: "battery", heizung: "heat", automation: "accent", sonstiges: "muted" };

function RunList({ runs }: { runs: Run[] }) {
  const [all, setAll] = useState(false);
  const shown = [...runs].reverse().slice(0, all ? undefined : 6);
  return (
    <>
      <ul className="rows compact runs">
        {shown.map((r) => (
          <li key={r.start}>
            <div className="row-text">
              <strong>
                {fmtDay(r.start)}, {fmtClock(r.start)}–{r.ongoing ? "jetzt" : fmtClock(r.end)}
                {r.ongoing && <Badge tone="ok">läuft</Badge>}
              </strong>
              <small>
                {fmtDuration(r.end - r.start)} · {fmtNum(r.kwh)} kWh · Ø {fmtPower(r.avgW)} · max {fmtPower(r.maxW)}
              </small>
            </div>
          </li>
        ))}
      </ul>
      {runs.length > 6 && (
        <button type="button" className="link" onClick={() => setAll(!all)}>
          {all ? "weniger" : `alle ${runs.length} Läufe`}
        </button>
      )}
    </>
  );
}

function EventList({ rows }: { rows: EventRow[] }) {
  const [limit, setLimit] = useState(60);
  const days = useMemo(() => {
    const out: { day: string; rows: EventRow[] }[] = [];
    for (const r of rows.slice(0, limit)) {
      const day = fmtDay(r.last);
      if (out[out.length - 1]?.day !== day) out.push({ day, rows: [] });
      out[out.length - 1].rows.push(r);
    }
    return out;
  }, [rows, limit]);
  if (!rows.length) return <Empty>Keine Einträge in diesem Zeitraum.</Empty>;
  return (
    <>
      {days.map((d) => (
        <section key={d.day}>
          <h3 className="events-day">{d.day}</h3>
          <ul className="events">
            {d.rows.map((r) => (
              <li key={`${r.key}-${r.first}`} className={`event ${r.decision ? "decision" : ""}`} data-tone={TONE[r.category]}>
                <time>{fmtClock(r.last)}</time>
                <span className="event-dot" />
                <div className="event-body">
                  <div className="event-title">
                    <strong>{r.title}</strong>
                    {r.manual && <Badge tone="info">von Hand</Badge>}
                    {r.decision && <Badge tone="ok">Entscheidung</Badge>}
                  </div>
                  {r.text && <span className="event-text">{r.text}</span>}
                  {(r.count > 1 || (r.cause && !r.manual)) && (
                    <span className="event-cause">{[r.count > 1 && `${r.count}× seit ${fmtClock(r.first)}`, !r.manual && r.cause].filter(Boolean).join(" · ")}</span>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {rows.length > limit && (
        <button type="button" className="btn wide" onClick={() => setLimit(limit + 100)}>Ältere Einträge zeigen ({rows.length - limit})</button>
      )}
    </>
  );
}

export function History() {
  const { mapping, infos } = useHass();
  const [range, setRange] = useState("heute");
  const [category, setCategory] = useState<"alle" | Category>("alle");
  // "Heute" nach Mitternacht neu berechnen
  const today = useToday();
  const from = useMemo(() => rangeStart(range, today), [range, today]);

  const devices = DEVICES.filter((d) => mapping[d.slot]);
  const { runs, loaded: runsLoaded, loading: runsLoading, error: runsError, reload: reloadRuns } = useRuns(devices.map((d) => mapping[d.slot]), from);
  const { entries, loaded, loading, error, reload } = useLogbook(from);

  // Personen → Namen, damit "von Hand" zeigt, wer es war
  const userNames = useMemo(() => {
    const out: Record<string, string> = {};
    for (const i of infos) if (i.domain === "person" && i.entity.attributes.user_id) out[String(i.entity.attributes.user_id)] = i.name;
    return out;
  }, [infos]);

  // Zugeordnete Geräte sicher der richtigen Kategorie zuweisen
  const extra = useMemo(() => {
    const out: Record<string, Category> = {};
    for (const [slot, id] of Object.entries(mapping)) {
      if (!id) continue;
      if (slot.startsWith("acthor.")) out[id] = "warmwasser";
      else if (slot.startsWith("wallbox.")) out[id] = "wallbox";
      else if (slot.startsWith("energy.battery")) out[id] = "batterie";
      else if (slot.startsWith("pellet.")) out[id] = "heizung";
    }
    return out;
  }, [mapping]);

  const rows = useMemo(
    () =>
      toRows(entries, (id) => name(store.states[id], id), userNames, extra, (id, st) => {
        const e = store.states[id];
        return e ? fmtState({ ...e, state: st }) : stateText(st);
      }),
    [entries, userNames, extra],
  );
  const counts = useMemo(() => {
    const c: Partial<Record<Category, number>> = {};
    for (const r of rows) c[r.category] = (c[r.category] ?? 0) + 1;
    return c;
  }, [rows]);
  const shownRows = rows.filter((r) => (category === "alle" ? r.category !== "sonstiges" : r.category === category));
  const shownDevices = devices.filter((d) => category === "alle" || d.category === category);

  const days: number[] = [];
  for (let d = today; d >= from; d = addDays(d, -1)) days.push(d);

  const categories: ("alle" | Category)[] = ["alle", "warmwasser", "wallbox", "batterie", "heizung", "automation", "sonstiges"];

  return (
    <div className="view">
      <header className="view-head">
        <h1>Verlauf</h1>
        <div className="head-tools">
          <Segments label="Zeitraum" value={range} onChange={setRange} options={RANGES} />
          <button type="button" className="icon-btn" aria-label="Aktualisieren" title="Aktualisieren" onClick={() => (reload(), reloadRuns())}>
            <RefreshCw size={18} className={loading || runsLoading ? "spin" : ""} />
          </button>
        </div>
      </header>

      <Segments
        scroll
        label="Bereich"
        value={category}
        onChange={(v) => setCategory(v as "alle" | Category)}
        options={categories
          .filter((c) => c === "alle" || counts[c] || devices.some((d) => d.category === c))
          .map((c) => ({ value: c, label: c === "alle" ? "Alle" : `${CATEGORY_LABEL[c]}${counts[c] ? ` · ${counts[c]}` : ""}` }))}
      />

      <div className={shownDevices.length ? "history-grid" : ""}>
        {shownDevices.length > 0 && (
          <div className="stack">
            {shownDevices.map((d) => {
              const list = runs[mapping[d.slot]!] ?? [];
              return (
                <Card key={d.slot} title={d.label} sub={runsLoaded ? runSummary(list) : "wird geladen …"} icon={d.icon} tone={d.tone}>
                  <div className="strips">
                    {days.map((day) => <DayStrip key={day} runs={list} day={day} tone={d.tone} label={days.length > 1 ? fmtDay(day) : undefined} />)}
                    <StripScale withLabel={days.length > 1} />
                  </div>
                  {list.length > 0 && <RunList runs={list} />}
                  {runsError && <p className="hint bad">{runsError}</p>}
                </Card>
              );
            })}
          </div>
        )}
        <Card title="Ereignisse" sub="Automationen, Entscheidungen und was von Hand geändert wurde" icon={category === "alle" ? HistoryIcon : ListOrdered}>
          {error && <p className="hint bad">{error}</p>}
          {!loaded && !error ? <><Skeleton h={48} /><Skeleton h={48} /><Skeleton h={48} /></> : <EventList key={`${range}-${category}`} rows={shownRows} />}
          {loaded && !shownRows.length && range === "heute" && <button type="button" className="btn small" onClick={() => setRange("gestern")}>Auch gestern zeigen</button>}
        </Card>
      </div>
    </div>
  );
}
