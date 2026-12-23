import { BatteryMedium, Car, Droplets, Home, Sun, UtilityPole, type LucideIcon } from "lucide-react";
import { useHass } from "../ha/HassContext";
import { fmtNum, fmtPower } from "../format";
import { QUIET_W, useEnergy } from "../energy";
import type { Tone } from "./ui";
import { openEntity, openSystem } from "./sheets";

const R = 46;
const HUB = { x: 180, y: 160 };

interface Node {
  key: string;
  x: number;
  y: number;
  icon: LucideIcon;
  tone: Tone;
  value?: number;
  label: string;
  /** Ladestand 0–100 als Ring */
  ring?: number;
  onClick?: () => void;
}

const speed = (w: number) => (w < 500 ? 2.2 : w < 2000 ? 1.4 : w < 5000 ? 0.9 : 0.6);

/** Leitung von a nach b; Energie wandert in Pfeilrichtung */
function Line({ d, w, tone, reverse }: { d: string; w: number; tone: Tone; reverse?: boolean }) {
  const active = Math.abs(w) >= QUIET_W;
  return (
    <>
      <path className="fl-wire" d={d} />
      {active && <path className={`fl-dots ${reverse ? "reverse" : ""}`} data-tone={tone} d={d} style={{ animationDuration: `${speed(Math.abs(w))}s` }} />}
    </>
  );
}

function Circle({ n }: { n: Node }) {
  const Icon = n.icon;
  const active = (n.value ?? 0) >= QUIET_W;
  const len = 2 * Math.PI * R;
  return (
    <g
      className={`fl-node ${active ? "on" : ""} ${n.onClick ? "tap" : ""}`}
      data-tone={n.tone}
      transform={`translate(${n.x} ${n.y})`}
      role={n.onClick ? "button" : undefined}
      tabIndex={n.onClick ? 0 : undefined}
      aria-label={`${n.label}: ${fmtPower(n.value)}`}
      onClick={n.onClick}
      onKeyDown={(e) => {
        if (n.onClick && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          n.onClick();
        }
      }}
    >
      <circle className="fl-disc" r={R} />
      {n.ring !== undefined && <circle className="fl-ring" r={R} strokeDasharray={`${(n.ring / 100) * len} ${len}`} transform="rotate(-90)" />}
      <Icon x={-9} y={-33} width={18} height={18} />
      <text className="fl-value" y={6}>{fmtPower(n.value)}</text>
      <text className="fl-label" y={23}>{n.label}</text>
    </g>
  );
}

export function EnergyFlow() {
  const { mapping } = useHass();
  const n = useEnergy();
  const abs = (v?: number) => (v === undefined ? undefined : Math.abs(v));
  const bat = n.battery ?? 0, grid = n.grid ?? 0;
  const open = (slot: string) => (mapping[slot] ? () => openEntity(mapping[slot]!) : undefined);
  const withBattery = !!(mapping["energy.battery_power"] || mapping["energy.battery_soc"]);
  const soc = n.batterySoc;
  const water = !!mapping["acthor.power"], car = !!mapping["wallbox.power"];

  const nodes: Node[] = [
    { key: "pv", x: 180, y: 49, icon: Sun, tone: "sun", value: n.pv, label: "Solar", onClick: open("energy.pv_power") },
    { key: "grid", x: 50, y: 160, icon: UtilityPole, tone: "grid", value: abs(n.grid), label: Math.abs(grid) < QUIET_W ? "Netz" : grid > 0 ? "Netzbezug" : "Einspeisung", onClick: open("energy.grid") },
    { key: "house", x: 310, y: 160, icon: Home, tone: "house", value: n.house, label: "Haus" },
  ];
  if (withBattery)
    nodes.push({
      key: "battery", x: 180, y: 272, icon: BatteryMedium, tone: "battery", value: abs(n.battery), ring: soc, onClick: () => openSystem("battery"),
      label: [Math.abs(bat) < QUIET_W ? (soc === undefined ? "Batterie" : "") : bat > 0 ? "entlädt" : "lädt", soc !== undefined && `${fmtNum(soc, 0)} %`].filter(Boolean).join(" · "),
    });
  if (water) nodes.push({ key: "water", x: 310, y: 49, icon: Droplets, tone: "water", value: n.acthor, label: "Warmwasser", onClick: () => openSystem("acthor") });
  if (car) nodes.push({ key: "car", x: 310, y: 272, icon: Car, tone: "car", value: n.wallbox, label: "Wallbox", onClick: () => openSystem("wallbox") });

  return (
    <svg className="flow" viewBox="0 0 360 324" role="group" aria-label="Energiefluss">
      <Line d={`M180 ${49 + R} V${HUB.y}`} w={n.pv ?? 0} tone="sun" />
      <Line d={`M${50 + R} 160 H${HUB.x}`} w={grid} tone="grid" reverse={grid < 0} />
      {withBattery && <Line d={`M180 ${272 - R} V${HUB.y}`} w={bat} tone="battery" reverse={bat < 0} />}
      <Line d={`M${HUB.x} 160 H${310 - R}`} w={n.consumption ?? 0} tone="house" />
      {water && <Line d={`M310 ${160 - R} V${49 + R}`} w={n.acthor ?? 0} tone="water" />}
      {car && <Line d={`M310 ${160 + R} V${272 - R}`} w={n.wallbox ?? 0} tone="car" />}
      <circle className="fl-hub" cx={HUB.x} cy={HUB.y} r={5} />
      {nodes.map((x) => <Circle key={x.key} n={x} />)}
    </svg>
  );
}
