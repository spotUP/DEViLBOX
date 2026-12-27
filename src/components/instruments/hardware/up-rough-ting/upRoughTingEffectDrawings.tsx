/**
 * The small drawing of a main effect of the Up Rough Ting desktop view: what its two knobs do, drawn from their two values.
 * A picture of the idea, not a measurement: the ranges and curves of the core are in up-rough-ting/core/ur_fx.c.
 */
import React from 'react';
import { TING_INK } from './tingParts';

const N = 40;
/** A path through `f` over 0..1, both in 0..1, in a box; 1 is the top. */
const curve = (x: number, y: number, w: number, h: number, f: (t: number) => number): string =>
  Array.from({ length: N + 1 }, (_, i) => `${i ? 'L' : 'M'}${(x + (i / N) * w).toFixed(1)} ${(y + h - Math.min(1, Math.max(0, f(i / N))) * h).toFixed(1)}`).join('');
const sweep = (cycles: number) => (t: number): number => 0.5 + 0.4 * Math.sin(t * cycles * 2 * Math.PI);
const bump = (t: number, at: number, wide: number): number => Math.exp(-(((t - at) / wide) ** 2));

/** The paths of one effect: `main` in full ink, `second` fainter. `a` and `b` are the two knobs, 0..1. Kinds as the core's `UR_FX_*`. */
const paths = (kind: number, a: number, b: number, x: number, y: number, w: number, h: number): { main: string; second?: string } => {
  const half = w / 2 - 3, right = x + w / 2 + 3;
  switch (kind) {
    case 1: { // Delay: the repeats, apart by Time, each lower by Feedback
      const gap = w * (0.07 + 0.3 * a), keep = 0.15 + 0.8 * b;
      let main = '';
      for (let i = 0, top = 1; x + i * gap < x + w - 1 && top * h >= 1; i++, top *= keep) main += `M${(x + 1 + i * gap).toFixed(1)} ${y + h}v${(-top * h).toFixed(1)}`;
      return { main };
    }
    case 2: { // Reverb: the tail, long by Size; the highs (fainter) die sooner with a dark Colour
      const long = 0.12 + 0.9 * a;
      return { main: curve(x, y, w, h, (t) => Math.exp(-3 * t / long)), second: curve(x, y, w, h, (t) => Math.exp(-3 * t / (long * (0.15 + 0.85 * b)))) };
    }
    case 3: { // Distortion: left the bend of the level by Drive, right the highs that Colour lets through
      const gain = 1 + 14 * a, at = 0.15 + 0.8 * b;
      return { main: curve(x, y, half, h, (t) => Math.tanh(gain * t) / Math.tanh(gain)), second: curve(right, y, half, h, (t) => 0.75 / (1 + (t / at) ** 6) + 0.25 * bump(t, at, 0.08)) };
    }
    case 4: // Chorus: the sweep, fast by Rate; Feedback adds its echoes (fainter)
      return { main: curve(x, y, w, h, sweep(1 + 5 * a)), ...(b > 0.05 && { second: [1, 2, 3].filter((i) => b > i / 4).map((i) => curve(x, y, w, h, (t) => sweep(1 + 5 * a)(t - i * 0.04) - i * 0.04)).join('') || curve(x, y, w, h, (t) => sweep(1 + 5 * a)(t - 0.04) - 0.04) }) };
    case 5: { // Filter: left of the middle cuts highs, right of it cuts lows, the middle is open; Resonance lifts the corner
      const low = a < 0.48, open = !low && a <= 0.52;
      const at = low ? 0.1 + (a / 0.48) * 0.85 : 0.05 + ((a - 0.52) / 0.48) * 0.8;
      return { main: curve(x, y, w, h, (t) => (open ? 0.6 : 0.6 / (1 + (low ? t / at : at / Math.max(t, 0.001)) ** 8) + 0.4 * b * bump(t, at, 0.06))) };
    }
    case 6: { // Compressor: left level in to level out, flatter from lower down with Drive; right how fast the level comes back by Speed
      const knee = 1 - 0.75 * a, slow = 0.05 + 0.6 * (1 - b);
      return { main: curve(x, y, half, h, (t) => (t < knee ? t : knee + (t - knee) * 0.2)), second: curve(right, y, half, h, (t) => (t < 0.2 ? 0.9 : 0.9 - 0.6 * a * (t < 0.3 ? 1 : Math.exp(-(t - 0.3) / slow)))) };
    }
    default: { // Phaser: two notches, sharper with Feedback; under them the sweep, fast by Rate
      const wide = 0.14 - 0.1 * b;
      return { main: curve(x, y, w, h * 0.6, (t) => 0.9 - 0.85 * bump(t, 0.3, wide) - 0.85 * bump(t, 0.7, wide)), second: curve(x, y + h * 0.68, w, h * 0.32, sweep(1 + 5 * a)) };
    }
  }
};

export const TingEffectDrawing: React.FC<{ kind: number; a: number; b: number; x: number; y: number; width: number; height: number; on: boolean }> = ({ kind, a, b, x, y, width, height, on }) => {
  const { main, second } = paths(kind, a, b, x + 5, y + 5, width - 10, height - 10);
  return (
    <g data-effect-drawing={kind} fill="none" stroke={TING_INK} strokeLinecap="round" strokeLinejoin="round" opacity={on ? 1 : 0.45} style={{ pointerEvents: 'none' }}>
      <path data-main d={main} strokeWidth={1.6} />
      {second && <path data-second d={second} strokeWidth={1.1} opacity={0.55} />}
    </g>
  );
};
