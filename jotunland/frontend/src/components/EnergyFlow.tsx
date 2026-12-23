import { useMemo, useState } from "react";
import { Car, Droplets, Home, Sun, UtilityPole, type LucideIcon } from "lucide-react";
import { useHass } from "../ha/HassContext";
import { fmtNum, fmtPower, QUIET_W } from "../format";
import { flows, mix, useEnergy, type Flows, type Source } from "../energy";
import { BATTERY, R, type Current } from "../stage/flow";
import type { Flow } from "../stage/streams";
import { MotionHint } from "./Motion";
import { useCount } from "./motion";
import { Stage } from "./Stage";
import type { Tone } from "./ui";
import { openEntity, openSystem } from "./sheets";

/* Die Punkte wandern von der Quelle zum Ziel und tragen die Farbe der Quelle: Man sieht nicht nur, wie viel fließt,
   sondern woher es kommt. */

/** Reihen: Dach und Boiler, Netz und Haus, Batterie und Auto */
const TOP = 49, MID = 174, LOW = BATTERY.y, X = { left: 50, mid: BATTERY.x, right: 310 };
/** Leitung um die Ecke zwischen einem Kreis in der Mitte (oben oder unten) und einem an der Seite */
function bend(y: number, side: "left" | "right", toMiddle?: boolean): string {
  const up = y < MID, dir = side === "right" ? 1 : -1;
  // Neben den geraden Leitungen her, damit sich nichts überdeckt
  const x = X.mid + 9 * dir, line = MID + (up ? -8 : 8), edge = up ? y + 45 : y - 45, end = side === "right" ? X.right - 45 : X.left + 45;
  const turnX = x + 34 * dir, turnY = line + (up ? -34 : 34);
  return toMiddle ? `M${end} ${line}H${turnX}Q${x} ${line} ${x} ${turnY}V${edge}` : `M${x} ${edge}V${turnY}Q${x} ${line} ${turnX} ${line}H${end}`;
}

const ROUTES: { key: keyof Flows; d: string; tone: Tone }[] = [
  { key: "pvBattery", d: `M${X.mid} ${TOP + R}V${LOW - R}`, tone: "sun" },
  { key: "gridHouse", d: `M${X.left + R} ${MID}H${X.right - R}`, tone: "grid" },
  { key: "pvGrid", d: bend(TOP, "left"), tone: "sun" },
  { key: "pvHouse", d: bend(TOP, "right"), tone: "sun" },
  { key: "batteryHouse", d: bend(LOW, "right"), tone: "battery" },
  { key: "batteryGrid", d: bend(LOW, "left"), tone: "battery" },
  // Nachts lädt der Heartbeat die Batterie aus dem Netz
  { key: "gridBattery", d: bend(LOW, "left", true), tone: "grid" },
];
const SOURCE: Record<Source, { tone: Tone; text: string }> = {
  pv: { tone: "sun", text: "Dach" },
  battery: { tone: "battery", text: "Batterie" },
  grid: { tone: "grid", text: "Netz" },
};

interface Node {
  key: string;
  x: number;
  y: number;
  icon?: LucideIcon;
  tone: Tone;
  value?: number;
  label: string;
  /** Ladestand 0–100 */
  level?: number;
  onClick?: () => void;
}

/** Batteriezeichen mit echtem Füllstand */
const Cell = ({ level }: { level: number }) => (
  <g className="fl-cell" transform="translate(-10 -31)">
    <rect x={0.75} y={0.75} width={17.5} height={11.5} rx={3} />
    <path d="M21 5v3" />
    <rect className="fl-charge" x={3} y={3} width={13} height={7} rx={1.4} style={{ transform: `scaleX(${Math.max(0.06, level / 100)})` }} />
  </g>
);

function Circle({ n, i, parts, onPoint }: { n: Node; i: number; parts?: { from: Source; share: number }[]; onPoint: (tone?: Tone) => void }) {
  const Icon = n.icon;
  const active = (n.value ?? 0) >= QUIET_W;
  const value = useCount<SVGTextElement>(n.value, fmtPower);
  let start = 0;
  return (
    <g
      className={`fl-node ${active ? "on" : ""} ${n.onClick ? "tap" : ""}`}
      data-tone={n.tone}
      data-key={n.key}
      transform={`translate(${n.x} ${n.y})`}
      role={n.onClick ? "button" : undefined}
      tabIndex={n.onClick ? 0 : undefined}
      aria-label={`${n.label}: ${fmtPower(n.value)}`}
      onClick={n.onClick}
      onPointerEnter={(e) => e.pointerType === "mouse" && onPoint(n.tone)}
      onPointerLeave={() => onPoint()}
      onKeyDown={(e) => {
        if (n.onClick && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          n.onClick();
        }
      }}
    >
      <g className="fl-pop" style={{ animationDelay: `${i * 55}ms` }}>
        <circle className="fl-disc" r={R} />
        {parts?.map((p) => {
          const at = start;
          start += p.share;
          // Lücke zwischen den Anteilen, damit sie nicht nur an der Farbe zu trennen sind
          return <circle key={p.from} className="fl-share" data-tone={SOURCE[p.from].tone} r={R} pathLength={100} transform="rotate(-90)" strokeDasharray={`${p.share - (parts.length > 1 ? 1.4 : 0)} 100`} strokeDashoffset={-at} />;
        })}
        {n.level !== undefined ? <Cell level={n.level} /> : Icon && <Icon x={-9} y={-33} width={18} height={18} />}
        <text ref={value} className="fl-value" y={6} />
        <text className="fl-label" y={23}>{n.label}</text>
      </g>
    </g>
  );
}

export function EnergyFlow() {
  const { mapping } = useHass();
  const n = useEnergy();
  const [only, setOnly] = useState<Tone>();
  const f = flows(n), parts = mix(n);
  const abs = (v?: number) => (v === undefined ? undefined : Math.abs(v));
  const bat = n.battery ?? 0, grid = n.grid ?? 0, soc = n.batterySoc;
  const open = (slot: string) => (mapping[slot] ? () => openEntity(mapping[slot]!) : undefined);
  const withBattery = !!(mapping["energy.battery_power"] || mapping["energy.battery_soc"]);
  const water = !!mapping["acthor.power"], car = !!mapping["wallbox.power"];

  const nodes: Node[] = [
    { key: "pv", x: X.mid, y: TOP, icon: Sun, tone: "sun", value: n.pv, label: "Solar", onClick: open("energy.pv_power") },
    { key: "grid", x: X.left, y: MID, icon: UtilityPole, tone: "grid", value: abs(n.grid), label: Math.abs(grid) < QUIET_W ? "Netz" : grid > 0 ? "Netzbezug" : "Einspeisung", onClick: open("energy.grid") },
    { key: "house", x: X.right, y: MID, icon: Home, tone: "house", value: n.house, label: "Haus" },
  ];
  if (withBattery)
    nodes.push({
      key: "battery", x: X.mid, y: LOW, tone: "battery", value: abs(n.battery), level: soc ?? 0, onClick: () => openSystem("battery"),
      label: [Math.abs(bat) < QUIET_W ? (soc === undefined ? "Batterie" : "") : bat > 0 ? "entlädt" : "lädt", soc !== undefined && `${fmtNum(soc, 0)} %`].filter(Boolean).join(" · "),
    });
  if (water) nodes.push({ key: "water", x: X.right, y: TOP, icon: Droplets, tone: "water", value: n.acthor, label: "Warmwasser", onClick: () => openSystem("acthor") });
  if (car) nodes.push({ key: "car", x: X.right, y: LOW, icon: Car, tone: "car", value: n.wallbox, label: "Wallbox", onClick: () => openSystem("wallbox") });

  const routes = ROUTES.filter((r) => withBattery || !/battery/i.test(r.key));
  const side = [water && { key: "water", d: `M${X.right} ${MID - R}V${TOP + R}`, w: n.acthor ?? 0, tone: "water" as Tone }, car && { key: "car", d: `M${X.right} ${MID + R}V${LOW - R}`, w: n.wallbox ?? 0, tone: "car" as Tone }].filter((x) => !!x);
  const list: Flow[] = [...routes.map((r) => ({ ...r, w: f[r.key] })), ...side];
  const alive: Current = { flows: list, level: withBattery ? (soc ?? 0) / 100 : undefined, work: bat > QUIET_W ? -1 : bat < -QUIET_W ? 1 : 0, only: only && list.some((r) => r.tone === only && r.w >= QUIET_W) ? only : undefined };
  const known = JSON.stringify(alive), data = useMemo(() => alive, [known]); // eslint-disable-line react-hooks/exhaustive-deps
  const viewBox = withBattery || car ? "0 0 360 348" : "0 0 360 223";
  return (
    <div className="flow-box">
      {/* Von unten nach oben: Leitungen, Strom und Pegel der Batterie, Kreise */}
      <div className="flow-stage">
        <svg className="flow" viewBox={viewBox} aria-hidden="true">
          {[...routes.filter((r) => r.key !== "gridBattery"), ...side].map((r) => <path key={r.d} className="fl-wire" d={r.d} pathLength={1} />)}
        </svg>
        <Stage kind="flow" data={data} width={360} />
        <svg className="flow" viewBox={viewBox} role="group" aria-label="Energiefluss">
          {nodes.map((x, i) => <Circle key={x.key} n={x} i={i} parts={x.key === "house" ? parts : undefined} onPoint={setOnly} />)}
        </svg>
      </div>
      <MotionHint />
      {parts.length > 0 && (
        <p className="fl-mix">
          <span>Woher der Strom gerade kommt</span>
          {parts.map((p) => <span key={p.from} data-tone={SOURCE[p.from].tone}><i aria-hidden="true" />{p.share} % {SOURCE[p.from].text}</span>)}
        </p>
      )}
    </div>
  );
}
