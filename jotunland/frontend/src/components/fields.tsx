import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Check } from "lucide-react";
import { minutes } from "../automation";
import { haptic, Segments } from "./ui";

/* Eingabefelder des Baukastens */

export const Field = ({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) => (
  <div className="field"><span>{label}</span>{children}{hint && <small className="muted">{hint}</small>}</div>
);

const parse = (t: string) => (t.trim() === "" ? NaN : Number(t.trim().replace(",", ".")));
const show = (v?: number, digits?: number) => (v === undefined || v === null || Number.isNaN(v) ? "" : (digits === undefined ? String(v) : v.toFixed(digits)).replace(".", ","));

/** Zahl mit Komma; leer bleibt leer statt 0 */
export function NumberInput({ value, onChange, unit, label, digits }: { value: number | undefined; onChange: (v: number) => void; unit?: string; label: string; /** feste Nachkommastellen, bis jemand tippt */ digits?: number }) {
  const [text, setText] = useState(() => show(value, digits));
  // Von außen geändert (Linie gezogen): übernehmen. Beim Tippen bleibt „21,“ stehen
  useLayoutEffect(() => setText((t) => (Object.is(parse(t), value ?? NaN) ? t : show(value, digits))), [value, digits]);
  return (
    <span className="number-input">
      <input
        className="input" inputMode="decimal" autoComplete="off" aria-label={label} value={text}
        onChange={(e) => {
          setText(e.target.value);
          onChange(parse(e.target.value));
        }}
      />
      {unit && <span>{unit}</span>}
    </span>
  );
}

export const Time = ({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) => (
  <input type="time" className="input time" aria-label={label} value={value} onChange={(e) => onChange(e.target.value.slice(0, 5))} />
);

const UNITS = [{ value: "s", label: "s", min: 1 / 60 }, { value: "min", label: "min", min: 1 }, { value: "h", label: "Std.", min: 60 }];
const unitOf = (m: number) => (m >= 60 && m % 60 === 0 ? "h" : m % 1 ? "s" : "min");

/** Dauer in Minuten: übliche Werte zum Antippen, „Andere …“ nimmt jede Zahl */
export function Duration({ label, value, options, onChange, seconds, hint }: { label: string; value: number; options: number[]; onChange: (m: number) => void; /** auch Sekunden */ seconds?: boolean; hint?: ReactNode }) {
  // 0 heißt: noch nichts gewählt (oder „sofort“)
  const [own, setOwn] = useState(value > 0 && !options.includes(value));
  const [unit, setUnit] = useState(() => unitOf(value));
  const size = UNITS.find((u) => u.value === unit)!.min;
  const amount = Math.round((value / size) * 100) / 100;
  // Ganze Sekunden: feiner misst Home Assistant nicht
  const set = (n: number, per: number) => onChange(n > 0 ? Math.max(1, Math.round(n * per * 60)) / 60 : 0);
  return (
    <Field label={label} hint={hint}>
      <div className="chips" role="radiogroup" aria-label={label}>
        {options.map((m) => (
          <button key={m} type="button" role="radio" aria-checked={!own && m === value} className="chip" onClick={() => (haptic(), setOwn(false), onChange(m))}>{m ? minutes(m) : "sofort"}</button>
        ))}
        <button type="button" role="radio" aria-checked={own} className="chip ghost" onClick={() => (setUnit(unitOf(value)), setOwn(true))}>Andere …</button>
      </div>
      {own && (
        <div className="own-duration">
          <NumberInput label={label} value={value ? amount : NaN} onChange={(n) => set(n, size)} />
          <Segments
            label="Einheit" value={unit} options={UNITS.filter((u) => seconds || u.value !== "s")}
            onChange={(u) => {
              setUnit(u);
              if (value) set(amount, UNITS.find((x) => x.value === u)!.min);
            }}
          />
        </div>
      )}
    </Field>
  );
}

/** Auswahl untereinander – vier kurze Texte passen zu zweit nebeneinander */
export function Choices({ options, value, onChange, label }: { options: { value: string; label: string }[]; value: string; onChange: (v: string) => void; label: string }) {
  return (
    <div className={`choices ${options.length === 4 && options.every((o) => o.label.length <= 12) ? "two" : ""}`} role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={o.value === value} className="choice" onClick={() => (haptic(), onChange(o.value))}>
          <span>{o.label}</span>{o.value === value && <Check size={18} className="pop" />}
        </button>
      ))}
    </div>
  );
}

/**
 * Text einer Meldung. Platzhalter für Messwerte stehen gespeichert als [sensor.aussen], zu lesen als [Außentemperatur].
 * Einfügen landet an der Schreibmarke.
 */
export function MessageInput({ value, onChange, nameOf, inserts, onMore }: {
  value: string;
  onChange: (v: string) => void;
  nameOf: (id: string) => string;
  inserts: string[];
  /** „Messwert …“ – ruft mit einer Funktion zurück, die den gewählten Platzhalter einsetzt */
  onMore: (insert: (holder: string) => string) => void;
}) {
  const box = useRef<HTMLTextAreaElement>(null);
  // Name → ID; doppelte Namen behalten ihre ID, sonst wäre der Platzhalter nicht eindeutig
  const names = useRef(new Map<string, string>());
  const read = (text: string) =>
    text.replace(/\[([a-z_]+\.[a-z0-9_]+)\]/g, (all, id: string) => {
      const n = nameOf(id).replace(/[[\]]/g, "");
      if ((names.current.get(n) ?? id) !== id) return all;
      names.current.set(n, id);
      return `[${n}]`;
    });
  const write = (text: string) => text.replace(/\[([^[\]]+)\]/g, (all, n: string) => (names.current.has(n) ? `[${names.current.get(n)}]` : all));
  const shown = read(value);
  const cursor = useRef<[number, number]>(undefined);
  const place = (holder: string) => {
    const [a, b] = cursor.current ?? [shown.length, shown.length];
    const before = shown.slice(0, a), gap = before && !/[\s„(]$/.test(before) ? " " : "";
    return write(`${before}${gap}${holder}${shown.slice(b)}`);
  };
  return (
    <>
      <textarea
        ref={box} className="input" rows={3} aria-label="Text" value={shown}
        onChange={(e) => onChange(write(e.target.value))}
        onSelect={(e) => (cursor.current = [e.currentTarget.selectionStart, e.currentTarget.selectionEnd])}
      />
      <div className="chips small">
        <span className="muted">Einfügen</span>
        {inserts.map((h) => (
          <button
            key={h} type="button" className="chip"
            onClick={() => {
              onChange(place(h));
              cursor.current = undefined;
              box.current?.focus();
            }}
          >{h.slice(1, -1)}</button>
        ))}
        <button type="button" className="chip" onClick={() => onMore(place)}>Messwert …</button>
      </div>
    </>
  );
}
