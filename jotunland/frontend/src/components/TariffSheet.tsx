import { useState } from "react";
import { Euro, Plus } from "lucide-react";
import { cents, fmtNum } from "../format";
import { useEntity } from "../ha/HassContext";
import { addDays } from "../history";
import { dayOf, tariffAt, useTariffs, VAT, type Tariff } from "../price";
import { dayKey } from "../roomPlan";
import { Field, NumberInput } from "./fields";
import { ask, haptic, Segments, Sheet } from "./ui";

const round = (v: number) => Math.round(v * 100) / 100;
/** Zeile, deren Zahl nur zum Lesen ist – steht genau über den Eingaben */
const Line = ({ label, ct }: { label: string; ct: number }) => <p><span>{label}</span><span className="number-input"><b>{fmtNum(ct, 2)}</b><span>ct</span></span></p>;
const Cent = (p: { label: string; value: number | undefined; onChange: (v: number) => void }) => <NumberInput {...p} unit="ct" digits={2} />;
const dayText = (t: number) => new Date(t).toLocaleDateString("de-DE", { day: "numeric", month: "short", year: "numeric" });

/** Der nächste Monatserste, für den es noch keinen Preis gibt */
function nextFirst(list: Tariff[]): string {
  const d = new Date();
  for (let m = 1; ; m++) {
    const key = dayKey(new Date(d.getFullYear(), d.getMonth() + m, 1));
    if (!list.some((t) => t.ab === key)) return key;
  }
}

/** Was die Kilowattstunde kostet: einmal eintragen, gilt fürs ganze Haus */
export function TariffSheet({ onClose }: { onClose: () => void }) {
  const sensor = useEntity("energy.price"), spot = cents(sensor);
  const { tariffs, change } = useTariffs();
  // Gearbeitet wird auf einer Kopie, erst „Speichern“ gilt
  const [list, setList] = useState<Tariff[]>(() => (tariffs.length ? tariffs : [{ ab: "", art: sensor ? "boerse" : "fest", ct: NaN }]));
  const [at, setAt] = useState(() => Math.max(0, tariffs.indexOf(tariffAt(tariffs, Date.now())!)));
  const [busy, setBusy] = useState(false);
  const t = list[at], set = (x: Partial<Tariff>) => setList(list.map((o, i) => (i === at ? { ...o, ...x } : o)));

  const later = list.slice(1).map((x) => x.ab).filter(Boolean).sort();
  const label = (x: Tariff, i: number) => (i ? (x.ab ? `ab ${dayText(dayOf(x.ab))}` : "ab …") : later[0] ? `bis ${dayText(addDays(dayOf(later[0]), -1))}` : "bisher");
  const twice = at > 0 && list.some((x, i) => i !== at && x.ab === t.ab);
  const cent = (v?: number) => v !== undefined && v > 0 && v < 1;
  const ok = list.every((x, i) => x.ct >= 0 && (!i || x.ab)) && new Set(list.map((x) => x.ab)).size === list.length;

  const save = async (next: Tariff[]) => {
    setBusy(true);
    const done = await change(() => next);
    setBusy(false);
    if (!done) return; // steht schon als Meldung da
    haptic("success");
    onClose();
  };
  const remove = async () => {
    if (list.length > 1) {
      // Der älteste gilt immer von Anfang an
      setList(list.filter((_, i) => i !== at).sort((a, b) => a.ab.localeCompare(b.ab)).map((x, i) => (i ? x : { ...x, ab: "" })));
      setAt(0);
    } else if (await ask({ title: "Stromtarif löschen?", text: "Kosten und Ersparnis stehen dann nicht mehr da, bis du wieder einen einträgst.", action: "Löschen", danger: true })) await save([]);
  };

  return (
    <Sheet
      title="Stromtarif" sub="Gilt für alle im Haus" icon={Euro} tone="grid" onClose={onClose}
      footer={<button type="button" className="btn primary" disabled={!ok || busy} onClick={() => void save(list.map((x) => ({ ...x, ct: round(x.ct) })))}>{busy ? "Speichert …" : "Speichern"}</button>}
    >
      {list.length > 1 && (
        <Field label="Welcher Preis?">
          <div className="chips" role="radiogroup" aria-label="Welcher Preis?">
            {list.map((x, i) => <button key={i} type="button" role="radio" aria-checked={i === at} className="chip" onClick={() => (haptic(), setAt(i))}>{label(x, i)}</button>)}
          </div>
        </Field>
      )}
      {at > 0 && (
        <Field label="Gilt ab" hint={twice ? "Für diesen Tag gibt es schon einen Preis." : undefined}>
          <input type="date" className="input date" aria-label="Gilt ab" value={t.ab} onChange={(e) => set({ ab: e.target.value })} />
        </Field>
      )}
      <Segments label="Art des Tarifs" value={t.art} onChange={(v) => set({ art: v as Tariff["art"] })} options={[{ value: "boerse", label: "Nach Börsenpreis" }, { value: "fest", label: "Fester Preis" }]} />
      <div className="calc" key={`${at}${t.art}`}>
        {t.art === "fest" ? (
          <label><span>Preis je kWh</span><Cent label="Preis je kWh in Cent" value={t.ct} onChange={(ct) => set({ ct })} /></label>
        ) : (
          <>
            {spot !== undefined && (
              <>
                <Line label="Börsenpreis gerade" ct={spot} />
                {/* so gerundet, dass die Rechnung auf den Hundertstelcent aufgeht */}
                <Line label="+ 19 % Mehrwertsteuer" ct={round(spot * VAT) - round(spot)} />
              </>
            )}
            <label><span>{spot === undefined ? "Aufschlag je kWh" : "+ Aufschlag"}</span><Cent label="Aufschlag je kWh in Cent" value={t.ct < 0 ? NaN : round(t.ct)} onChange={(ct) => set({ ct })} /></label>
            {spot !== undefined && <label className="calc-sum"><span>= Gesamtpreis gerade</span><Cent label="Gesamtpreis gerade in Cent" value={round(spot * VAT + t.ct)} onChange={(v) => set({ ct: v - spot * VAT })} /></label>}
          </>
        )}
      </div>
      {t.ct < 0 ? <p className="hint bad" role="alert">Das ist weniger als der Börsenpreis mit Mehrwertsteuer. Stimmt der Gesamtpreis?</p>
        : cent(t.ct) || cent(t.einspeisung) ? <p className="hint bad" role="alert">Bitte in Cent eintragen, zum Beispiel 28,5.</p>
        : t.art === "fest" ? <p className="hint">Der Arbeitspreis mit Mehrwertsteuer, wie er auf der Rechnung steht. Der Grundpreis zählt nicht mit.</p>
        : spot !== undefined ? <p className="hint">Trag ein, was du weißt, das andere rechnet Jotunland aus: den Aufschlag aus dem Vertrag (Netzentgelt, Abgaben und Anbieter, mit Mehrwertsteuer) oder den Gesamtpreis, den die App deines Anbieters gerade zeigt.</p>
        : <p className="hint">Netzentgelt, Abgaben und Anbieter zusammen, mit Mehrwertsteuer. {sensor ? "Der Börsenpreis ist gerade nicht erreichbar." : <>Den Börsenpreis kennt Home Assistant noch nicht: <a href="#/einrichtung/anleitungen/strompreis">so geht’s</a>.</>}</p>}
      <div className="calc">
        <label><span>Vergütung für eingespeisten Strom<small>freiwillig, steht in der Abrechnung des Netzbetreibers</small></span><Cent label="Vergütung je kWh in Cent" value={t.einspeisung} onChange={(v) => set({ einspeisung: v > 0 ? v : undefined })} /></label>
      </div>
      <div className="calc-foot">
        <button type="button" className="btn small" onClick={() => (setList([...list, { ...t, ab: nextFirst(list) }]), setAt(list.length))}><Plus size={16} /> Neuer Preis ab …</button>
        {(list.length > 1 || tariffs.length > 0) && <button type="button" className="link" disabled={busy} onClick={() => void remove()}>{list.length > 1 ? "Diesen Preis löschen" : "Löschen"}</button>}
      </div>
    </Sheet>
  );
}
