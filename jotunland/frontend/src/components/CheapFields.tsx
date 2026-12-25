import { useMemo, useState } from "react";
import { complete, minutes, type Trigger } from "../automation";
import { cheapIn, periodAt, PRICES, SHORTEST, spanOf, wholeDay } from "../cheap";
import { fmtCent, fmtNum, nb } from "../format";
import { useStates } from "../ha/store";
import { addDays, startOfDay, useToday } from "../history";
import { nextStart } from "../live";
import { meanPrice, ownPrice, priceOf, sunny, tariffAt, totals, useOutlook, usePrices, useTariffs } from "../price";
import { SUNLESS, USUAL_W, useSpare, useSunStatus } from "../sun";
import { Band } from "./Band";
import { useMinute } from "./feedback";
import { Duration, Field, NumberInput, Time } from "./fields";
import { needText, PriceChart, shareText, spanText } from "./PriceChart";
import { haptic, Segments, Toggle } from "./ui";

type Cheapest = Extract<Trigger, { k: "cheap" }>;
const LENGTHS = [60, 120, 180, 240, 300, 360];
const ALL = { from: "00:00", to: "00:00" };
/** Was Geräte im Mittel brauchen, W */
const DEVICES: [string, number][] = [["Spülmaschine", 300], ["Trockner", USUAL_W], ["Heizgerät", 2000], ["Auto", 11000]];

/** Günstigste Zeit: wie lange, in welchem Zeitraum – und oben gleich, wann das heute und morgen wäre */
export function CheapFields({ x, set }: { x: Cheapest; set: (t: Trigger) => void }) {
  useMinute();
  const now = Date.now(), today = useToday(), tomorrow = addDays(today, 1);
  const { tariffs } = useTariffs();
  const spots = usePrices(), outlook = useOutlook();
  const list = useMemo(() => totals(spots, tariffs), [spots, tariffs]);
  const installed = useStates((s) => !!s[PRICES]), next = useStates((s) => (complete(x) ? nextStart(x, s, now) : undefined));
  // Beim Umschalten bleibt der eigene Zeitraum erhalten
  const [between, setBetween] = useState(!wholeDay(x)), [own, setOwn] = useState(wholeDay(x) ? { from: "20:00", to: "06:00" } : { from: x.from, to: x.to });
  const move = (z: Partial<typeof own>) => (setOwn({ from: x.from, to: x.to, ...z }), set({ ...x, ...z }));

  // Der laufende Zeitraum und der nächste; das Bild zeigt auch den davor, denn die Nacht von gestern reicht bis heute früh
  const all = !complete(x) ? [] : [-1, 0, 1, 2].map((id) => {
    const z = cheapIn(x, outlook, periodAt(x, now, id));
    return { id, ...z, ct: z.ct === undefined ? undefined : priceOf(tariffAt(tariffs, z.start), z.ct) ?? z.ct };
  });
  const rows = all.slice(1, 3), best = rows.find((z) => z.ct !== undefined && z.end > now);
  // Jeder Zeitraum rechnet mit der Vorhersage von seinem Beginn. Ohne Tarif gibt es nur den Börsenpreis, dazu passt der eigene nicht
  const lit = x.sun && x.sun.watt > 0 && tariffs.length ? totals(sunny(spots, x.sun, (t) => all.find((z) => t >= z.from && t < z.to)?.plan), tariffs) : undefined;
  const day = (t: number) => (t < today ? "Gestern" : t < tomorrow ? "Heute" : "Morgen");
  const row = (z: (typeof all)[number], i: number) => {
    const share = shareText(z.sun);
    if (z.ct !== undefined) return { when: day(z.start), text: spanText(z), part: tariffs.length ? share : "", end: z.end <= now ? "vorbei" : (!tariffs.length && share) || fmtCent(z.ct) };
    // Die Preise für einen Tag kommen am Tag davor gegen 13 Uhr
    const due = new Date(addDays(startOfDay(z.to - 1), -1)).setHours(13), night = startOfDay(z.from) !== startOfDay(z.to - 1);
    return { when: i && night ? "Danach" : day(Math.max(z.from, now)), text: due > now ? `ab ${due > tomorrow ? "morgen " : ""}13 Uhr bekannt` : "Preise fehlen noch", part: "", end: "" };
  };
  const mean = best && (tariffs.length || !best.sun) ? meanPrice(list, startOfDay(best.start), addDays(startOfDay(best.start), 1)) : undefined, gain = mean === undefined ? undefined : mean - best!.ct!;
  const short = x.len > spanOf(x);
  return (
    <>
      <div className="cheap ahead" data-chart={list.length > 0 || undefined} data-sun={!!lit || undefined}>
        {list.length > 0 && <PriceChart height={150} list={list} sunny={lit} bands={all.filter((z) => z.ct !== undefined)} fade={all.slice(1).map((z, i) => ({ start: all[i].to, end: z.from }))} />}
        {!list.length ? <p className="hint">Gerade sind keine Preise da. Kommen keine, startet der Ablauf so spät wie möglich.</p>
          : !x.len ? <p className="hint">Wähle, wie lange das Gerät läuft. Dann siehst du hier, wann es am wenigsten kostet.</p>
          : rows.length > 0 && (
            <ul className="cheap-rows">
              {rows.map((z, i) => {
                const { when, text, part, end } = row(z, i);
                return <li key={i} data-best={z === best || undefined} data-off={(z.ct === undefined || z.end <= now) || undefined}><span>{when}</span><b>{text}{part && <small>{part}</small>}</b><span>{end}</span></li>;
              })}
            </ul>
          )}
        {gain !== undefined && <p className="hint" role="status">{Math.abs(gain) < 1 ? "Das ist fast so viel wie im Tagesschnitt." : nb(`Das sind ${fmtNum(Math.abs(gain), 1)} ct ${gain > 0 ? "weniger" : "mehr"} als im Tagesschnitt.`)}</p>}
        {!installed && (
          <div className="note">
            <p>Home Assistant kennt die Preise noch nicht. Aktualisiere einmal die Automationen, dann startet der Ablauf zur richtigen Zeit.</p>
            <a className="btn small primary" href="#/einrichtung">Zur Einrichtung</a>
          </div>
        )}
      </div>
      <Duration
        label="Wie lange?" value={x.len} options={LENGTHS} onChange={(m) => set({ ...x, len: Math.round(m) })}
        hint={x.len > 0 && x.len < SHORTEST ? `Mindestens ${SHORTEST} Minuten, so lange gilt ein Strompreis.` : x.len > 1440 ? "Höchstens 24 Stunden." : "So lange, wie das Gerät ungefähr braucht."}
      />
      <SunFields x={x} set={set} />
      <Field
        label="Wann?"
        hint={!between ? "Einmal am Tag, egal ob tagsüber oder nachts."
          : short ? <span className="bad" role="alert">Das sind nur {minutes(spanOf(x))}, gesucht werden aber {minutes(x.len)} am Stück.</span>
          : `Fängt frühestens um ${x.from} Uhr an und ist bis ${x.to} Uhr${x.from >= x.to ? " am nächsten Tag" : ""} fertig.`}
      >
        <Segments
          label="Wann?" value={between ? "own" : "all"} options={[{ value: "all", label: "Egal wann" }, { value: "own", label: "Nur zwischen …" }]}
          onChange={(v) => (setBetween(v === "own"), set({ ...x, ...(v === "own" ? own : ALL) }))}
        />
        {between && (
          <>
            <div className="dayplan window"><Band start={x.from} ende={x.to} now labels={{ start: "Frühestens", ende: "Fertig bis" }} onChange={(edge, t) => move(edge === "start" ? { from: t } : { to: t })} /></div>
            <div className="btn-row even"><Time label="Frühestens" value={x.from} onChange={(from) => move({ from })} /><Time label="Fertig bis" value={x.to} onChange={(to) => move({ to })} /></div>
          </>
        )}
      </Field>
      <Field label="Der Ablauf startet" hint={installed && next ? `Das nächste Mal ${next}.` : undefined}>
        <Segments label="Der Ablauf startet" value={x.end ? "end" : "start"} onChange={(v) => set({ ...x, end: v === "end" || undefined })} options={[{ value: "start", label: "Zu Beginn" }, { value: "end", label: "Am Ende" }]} />
      </Field>
    </>
  );
}

/** Eigenen Strom mitrechnen: ja oder nein, und wie viel das Gerät davon braucht */
function SunFields({ x, set }: { x: Cheapest; set: (t: Trigger) => void }) {
  const status = useSunStatus(), spare = useSpare(), { tariffs } = useTariffs(), mine = ownPrice(tariffs, Date.now());
  const watt = x.sun?.watt ?? USUAL_W, [own, setOwn] = useState(!DEVICES.some(([, w]) => w === watt)), [last, setLast] = useState(watt);
  // Der Preis kommt aus dem Tarif von heute, auch wenn der Ablauf schon älter ist
  const put = (w: number) => (setLast(w), set({ ...x, sun: { watt: w, ct: mine.spot } }));
  if (!status && !x.sun) return null;
  return (
    <>
      <Field
        label="Sonne"
        hint={!x.sun ? "Sonst zählt nur der Preis an der Strombörse."
          : status !== "da" ? <>{SUNLESS[status ?? "wetter"]}{status === "paket" && <> <a href="#/einrichtung">Zur Einrichtung</a></>}</>
          : `Strom, den Haus und Batterie nicht brauchen, kostet nur ${nb(fmtCent(mine.ct))} je kWh. So viel ${mine.known ? "bekommst du" : "gibt es ungefähr"} fürs Einspeisen.${spare ? "" : " Bis morgen Abend ist voraussichtlich keiner übrig, dann zählt nur der Preis."}`}
      >
        <div className="helper"><span>Eigenen Strom einrechnen</span><Toggle label="Eigenen Strom einrechnen" on={!!x.sun} onChange={(on) => (on ? put(last) : set({ ...x, sun: undefined }))} /></div>
      </Field>
      {x.sun && (
        <Field label="Wie viel Strom braucht das Gerät?" hint={x.sun.watt > 0 ? "Im Mittel über die ganze Laufzeit: Eine Spülmaschine heizt nur kurz." : undefined}>
          <div className="chips" role="radiogroup" aria-label="Wie viel Strom braucht das Gerät?">
            {DEVICES.map(([name, w]) => <button key={w} type="button" role="radio" aria-checked={!own && w === watt} className="chip" onClick={() => (haptic(), setOwn(false), put(w))}>{name} <small>{needText(w)}</small></button>)}
            <button type="button" role="radio" aria-checked={own} className="chip ghost" onClick={() => setOwn(true)}>Andere …</button>
          </div>
          {own && <div className="own-duration"><NumberInput label="Verbrauch des Geräts" unit="Watt" value={watt || NaN} onChange={(w) => put(w > 0 ? Math.round(w) : 0)} /></div>}
        </Field>
      )}
    </>
  );
}
