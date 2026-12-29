/**
 * The parts the 303 demo songs get beside the 303 and the drums. They are ours, not the record's. Each song's spec
 * names its own sounds, figures and sections. The notes come from the 303 line itself: its strongest note is the
 * root, and a chord is used only when it does not rub against the notes the line plays.
 */
import { FACTORY_PRESETS } from '../src/constants/factoryPresets';
import type { TrackerCell } from '../src/types';
import type { InstrumentConfig } from '../src/types/instrument';

export interface PartSpec {
  kind: 'bass' | 'chord' | 'melody' | 'riser';
  /** A factory preset as "synthType/name". No two songs share a figure. */
  sound: string;
  /** Laid over the preset one level deep, for example { "raffo": { "attack": 0 } }. */
  settings?: Record<string, Record<string, number | Record<string, number>>>;
  /** Instrument volume in dB, set from the measured level against the 303 (howto: "Levels"). */
  volume: number;
  /** 16, 32 or 64 steps. A digit is a chord tone (0 root, 1 third, 2 fifth, 3 root an octave up ...), x the chord, = holds, - rests. */
  steps?: string;
  effect?: 'echo' | 'room';
  /** Names of the sections it plays in; a riser strikes in the last bar of each. */
  sections?: string[];
  /**
   * The composed notes, in place of steps and sections: per section one string per voice. Steps are split by spaces:
   * a note ("A-2", "F#3", with ":40" its volume 0 to 64), "=" holds, "." rests, "|" is only for the eye. A voice of 16,
   * 32 or 64 steps repeats; a longer one runs on through the section's patterns.
   */
  play?: Record<string, string[]>;
}
export const sectionsOf = (part: PartSpec): string[] => (part.play ? Object.keys(part.play) : part.sections ?? []);
export const voicesOf = (part: PartSpec): number => (part.play ? Math.max(...Object.values(part.play).map((v) => v.length)) : part.kind === 'chord' ? 3 : 1);

const OFF = 97;
const EMPTY: TrackerCell = { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };

export interface Harmony { root: number; bars: number[][] }

/** Root and four one-bar chords (semitones from the root, the chord's own root first) that fit the line. */
export function harmonyOf(cells: TrackerCell[]): Harmony {
  const weight = new Array<number>(12).fill(0);
  cells.forEach((cell, i) => { if (cell.note && cell.note < OFF) weight[(cell.note - 1) % 12] += (i === 0 ? 2 : 1) + (i % 4 === 0 ? 0.5 : 0); });
  const root = weight.indexOf(Math.max(...weight));
  const total = weight.reduce((a, b) => a + b, 0) || 1;
  const at = (semitone: number) => weight[(root + semitone + 24) % 12] / total;
  // The share of the line that lies a semitone from a chord tone without being one itself.
  const rub = (chord: number[]) => [...Array(12).keys()]
    .filter((s) => !chord.some((c) => (c - s) % 12 === 0) && chord.some((c) => [1, 11].includes((c - s + 24) % 12)))
    .reduce((sum, s) => sum + at(s), 0);
  const third = at(4) > at(3) ? 4 : 3;
  const chord = (base: number, t: number) => [base, base + t, base + 7];
  const home = [chord(0, third), [0, 7, 12], [0, 12, 24]].reduce((best, c) => (rub(c) < rub(best) - 0.05 ? c : best));
  const moves = third === 3
    ? [[home, home, chord(-4, 4), chord(-2, 4)], [home, home, chord(-7, 3), chord(-2, 4)], [home, chord(-4, 4), home, chord(-5, 3)]]
    : [[home, home, chord(-7, 4), chord(-5, 4)], [home, home, chord(-2, 4), chord(-7, 4)]];
  const fits = moves.find((bars) => bars.every((c) => rub(c) <= 0.2));
  return { root, bars: fits ?? [home, home, home, home] };
}

/** One 64-row pattern of one voice of a part; every note that sounds is released by its last row. */
export function partRows(part: PartSpec, voice: number, harmony: Harmony, instrument: number, transpose: number): TrackerCell[] {
  const rows = Array.from({ length: 64 }, () => ({ ...EMPTY }));
  if (part.kind === 'riser') {
    rows[48] = { ...EMPTY, note: 49, instrument };
    rows[63] = { ...EMPTY, note: OFF };
    return rows;
  }
  // The root in the part's octave: bass E-1 to D#2, chords around octave 3 and 4, melody one above.
  const key = (harmony.root + transpose + 24) % 12;
  const root = part.kind === 'bass' ? 13 + key + (key < 4 ? 12 : 0) : 37 + key + (key < 5 ? 12 : 0) + (part.kind === 'melody' ? 12 : 0);
  const steps = part.steps!;
  let sounding = false;
  for (let row = 0; row < 64; row++) {
    const step = steps[row % steps.length];
    if (step === '=') continue;
    if (step === '-') {
      if (sounding) rows[row] = { ...EMPTY, note: OFF };
      sounding = false;
      continue;
    }
    const bar = harmony.bars[row >> 4];
    const tone = step === 'x' ? voice : Number(step);
    // The bass follows the chord below or above, whichever stays in its octave.
    const lift = part.kind === 'bass' && root + bar[0] < 17 ? 12 : 0;
    rows[row] = { ...EMPTY, note: root + bar[tone % 3] + 12 * Math.floor(tone / 3) + lift, instrument };
    sounding = true;
  }
  if (sounding) rows[63] = { ...EMPTY, note: OFF };
  return rows;
}

const EFFECTS = {
  echo: { id: 'part-echo', category: 'tonejs' as const, type: 'FeedbackDelay' as const, enabled: true, wet: 22, parameters: { time: 0.33, feedback: 0.3, bpmSync: 1, syncDivision: '1/8d' } },
  room: { id: 'part-room', category: 'wasm' as const, type: 'MVerb' as const, enabled: true, wet: 100, parameters: { damping: 0.6, density: 0.5, bandwidth: 0.6, decay: 0.3, predelay: 0, size: 0.5, gain: 1, mix: 0.18, earlyMix: 0.5 } },
};

const NOTE = /^([A-G][-#])([0-7])(?::(\d+))?$/;
const NAMES = ['C-', 'C#', 'D-', 'D#', 'E-', 'F-', 'F#', 'G-', 'G#', 'A-', 'A#', 'B-'];

/** Pattern p of a section, one composed voice; a note still held at the pattern's end is released there. */
export function writtenRows(voice: string | undefined, p: number, instrument: number): TrackerCell[] {
  const steps = (voice ?? '.').split(/[\s|]+/).filter(Boolean);
  if (voice && ![16, 32, 64].includes(steps.length) && steps.length % 64) throw new Error(`a voice has ${steps.length} steps: ${voice.slice(0, 40)}`);
  let sounding = false;
  const rows = Array.from({ length: 64 }, (_, row) => {
    const step = steps[(p * 64 + row) % steps.length];
    if (step === '=') return { ...EMPTY };
    if (step === '.') {
      const cell = { ...EMPTY, note: sounding ? OFF : 0 };
      sounding = false;
      return cell;
    }
    const [, name, octave, volume] = NOTE.exec(step) ?? [];
    if (!name || !NAMES.includes(name) || Number(volume ?? 0) > 64) throw new Error(`not a step: "${step}"`);
    sounding = true;
    return { ...EMPTY, note: Number(octave) * 12 + NAMES.indexOf(name) + 1, instrument, volume: volume === undefined ? 0 : 0x10 + Number(volume) };
  });
  if (sounding && !rows[63].note) rows[63] = { ...EMPTY, note: OFF };
  else if (sounding) throw new Error(`a note starts on the last step of a pattern: ${voice!.slice(0, 40)}`);
  return rows;
}

export function partInstrument(part: PartSpec, id: number): InstrumentConfig {
  const preset = FACTORY_PRESETS.find((p) => `${p.synthType}/${p.name}` === part.sound);
  if (!preset) throw new Error(`no factory preset "${part.sound}"`);
  const own = structuredClone(preset) as unknown as Record<string, Record<string, number | Record<string, number>>>;
  for (const [key, values] of Object.entries(part.settings ?? {})) own[key] = { ...own[key], ...values };
  // The preset's own effects stay out: they are set for playing it alone.
  return { ...own, id, volume: part.volume, effects: part.effect ? [{ ...EFFECTS[part.effect], id: `${EFFECTS[part.effect].id}-${id}` }] : [] } as unknown as InstrumentConfig;
}
