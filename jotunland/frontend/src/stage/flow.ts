import { disc, REST, SLOW, Soft, wave, type Painter } from "./brush";
import { Streams, type Flow, type Tone } from "./streams";

/* Bewegung im Energiefluss, in den Maßen seiner Zeichnung (`components/EnergyFlow`) */

/** Halbmesser der Kreise und Mitte der Batterie */
export const R = 46, BATTERY = { x: 180, y: 299 };

export interface Current {
  flows: Flow[];
  /** Ladestand 0–1, falls es eine Batterie gibt */
  level?: number;
  /** lädt (1), gibt ab (-1) oder ruht (0) */
  work: number;
  /** Zeigen auf eine Quelle lässt nur ihren Strom stehen */
  only?: Tone;
}

/** Strom auf den Leitungen und der Pegel der Batterie, der schwappt, solange sie arbeitet */
export function flowPainter(): Painter<Current> {
  let d: Current;
  const soft = new Soft(), streams = new Streams({ gap: 40, speed: 44, dot: [2.3, 2.3] });
  return {
    set(next) {
      d = next;
      streams.set(next.flows);
    },
    paint(f) {
      const { g, t, ink, rich, still } = f, { x, y } = BATTERY;
      soft.busy = false;
      const flowing = streams.paint(f, d.only);
      if (d.level === undefined) return flowing;
      const top = y + R - soft.to(f, "level", d.level, 0.5, 0) * 2 * R, swell = soft.fade(f, "swell", d.work !== 0 && !still, 0.8);
      const surface = (color: string, high: number, phase: number) => {
        g.fillStyle = ink(color);
        g.beginPath();
        g.moveTo(x - R, y + R);
        for (let dx = -R; dx <= R; dx += 4) g.lineTo(x + dx, top + high * Math.sin(dx / 11 + phase));
        g.lineTo(x + R, y + R);
        g.fill();
      };
      g.save();
      g.globalAlpha = 1;
      g.beginPath();
      disc(g, x, y, R - 0.5);
      g.clip();
      g.fillStyle = ink("--battery-soft");
      g.fillRect(x - R, y - R, 2 * R, 2 * R);
      if (swell) {
        g.globalAlpha = 0.45;
        surface("--battery-fill", 3.6 * swell, 1.1 * t + 2);
        g.globalAlpha = 1;
      }
      surface("--battery-fill", 2.6 * swell, -1.7 * t);
      // Beim Laden steigen Bläschen auf
      const rise = soft.fade(f, "rise", rich && !still && d.work > 0);
      if (rise) {
        g.fillStyle = ink("--battery");
        [-26, -9, 8, 24].forEach((dx, i) => {
          const q = (t / 2.6 + 0.37 * i) % 1, deep = y + R - top;
          g.globalAlpha = 0.5 * rise * wave(q);
          g.beginPath();
          disc(g, x + dx + 2 * Math.sin(5 * q + i), y + R - q * deep, 1.6 + 0.5 * (i % 2));
          g.fill();
        });
      }
      g.restore();
      return Math.min(flowing, swell || soft.busy ? SLOW : REST);
    },
  };
}
