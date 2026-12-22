/**
 * TD-3 songs and sound files from the pattern sheets of acidmachine.de.
 * Usage: npx tsx --tsconfig tsconfig.app.json tools/build-acidmachine-303.ts
 * Input: tools/acidmachine-303-patterns.json, one entry per page. `use` says what is written to behringer-td-3/:
 *   song  = X.seq + X.dbi (knobs, BPM, info)   sound = X.dbi for a .seq we have   info = X.dbi, default sound + BPM + info
 *   `preset` on an entry = the owner's own tuned knobs from TB303_PRESETS; they win over the sheet and the default sound
 *   keep  = the owner's own .dbi stays         open  = a field on the page is unproven, nothing is written
 * Field meanings and their proof: thoughts/shared/research/acidmachine-303-patterns-2026-12-22.md
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { TD3Note, TD3Step } from '../src/midi/types';
import { APP_VERSION } from '../src/constants/version';
import { encodeTD3Record } from '../src/lib/import/TD3PatternLoader';
import { DEFAULT_TB303 } from '../src/types/instrument/defaults';
import { TB303_PRESETS } from '../src/constants/tb303Presets';
import type { InstrumentConfig } from '../src/types/instrument';
import type { InstrumentExport } from '../src/lib/export/exporters';

// Node cannot load the app's exporters and instrument factory (Vite env, browser download helper);
// acidmachine303Songs.test.ts checks that they give the same bytes and the same default instrument.

interface Part { group: string; slot: string; date: string; note: string; steps: string }
interface Entry {
  url: string; use: 'song' | 'sound' | 'info' | 'keep' | 'open'; preset?: string; file: string | null; author: string; title: string; bpm: number;
  knobs: Record<'waveform' | 'cutoff' | 'resonance' | 'envMod' | 'decay' | 'accent', number>; parts: Part[];
}

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = path.join(ROOT, 'public/data/songs/behringer-td-3');
const SEMITONES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

/** "C2U/AS:1" = key, octave switch, accent and slide, time mode. Only time mode 1 (a played note) is proven enough to write. */
function step(cell: string): TD3Step {
  const m = /^([A-G]#?)(2?)([UD]?)(?:\/(A?)(S?))?:1$/.exec(cell);
  const value = m ? SEMITONES.indexOf(m[1]) : -1;
  if (!m || value < 0) throw new Error(`Unproven step ${cell}`);
  // C2 is the 13th key: the same pitch as C with the switch up. Only the C above that needs the TD-3's upper-C flag.
  const octave = (m[3] === 'U' ? 2 : m[3] === 'D' ? 0 : 1) + (m[2] ? 1 : 0);
  const note: TD3Note = octave > 2 ? { value, octave: 2, upperC: true } : { value, octave, upperC: false };
  return { note, accent: !!m[4], slide: !!m[5], tie: false };
}

/** One 32-byte header, then one 114-byte record per part (4-byte word + steps): the layout the native export writes. */
function seq(parts: Part[]): Uint8Array {
  const head = readFileSync(path.join(OUT, 'Acid Pattern 1.seq')).subarray(0, 36);
  const out = new Uint8Array(32 + parts.length * 114);
  out.set(head.subarray(0, 32));
  parts.forEach((p, i) => {
    const steps = p.steps.split(' ').map(step);
    out.set(head.subarray(32), 32 + i * 114);
    encodeTD3Record({ steps, triplet: false, activeSteps: steps.length }, out, 36 + i * 114);
  });
  return out;
}

function description(e: Entry): string {
  const parts = e.parts.map((p) => [`Pattern Group ${p.group}, Pattern ${p.slot}, entered ${p.date}`, p.note].filter(Boolean).join('\n'));
  return [...parts, `Source: ${e.url}`].join('\n\n');
}

function instrument(e: Entry): InstrumentConfig {
  const inst: InstrumentConfig = { id: 1, name: 'TB-303', type: 'synth', synthType: 'TB303', tb303: DEFAULT_TB303, defaultOctave: 2, effects: [], volume: -6, pan: 0 };
  const tb = DEFAULT_TB303;
  if (e.preset) {
    const preset = TB303_PRESETS.find((p) => p.name === e.preset);
    if (!preset?.tb303) throw new Error(`No 303 preset ${e.preset}`);
    const own = preset.tb303;
    inst.tb303 = {
      ...tb, ...own,
      oscillator: { ...tb.oscillator, ...own.oscillator },
      devilFish: { ...tb.devilFish!, ...own.devilFish },
    };
    return { ...inst, effects: preset.effects ?? [], volume: preset.volume ?? inst.volume, pan: preset.pan ?? inst.pan };
  }
  if (e.use === 'info') return inst;
  const knob = (n: number) => (n - 1) / 10; // 11 drawn positions, end stop to end stop
  const decay = knob(e.knobs.decay);
  const pulse = e.knobs.waveform === 1;
  inst.tb303 = {
    ...tb,
    oscillator: { ...tb.oscillator, type: pulse ? 'square' : 'sawtooth', waveformBlend: pulse ? 1 : 0 },
    filter: { ...tb.filter, cutoff: knob(e.knobs.cutoff), resonance: knob(e.knobs.resonance) },
    filterEnvelope: { ...tb.filterEnvelope, envMod: knob(e.knobs.envMod), decay },
    accent: { ...tb.accent, amount: knob(e.knobs.accent) },
    devilFish: { ...tb.devilFish!, normalDecay: decay }, // the Decay knob writes both
  };
  return inst;
}

for (const e of JSON.parse(readFileSync(path.join(ROOT, 'tools/acidmachine-303-patterns.json'), 'utf8')) as Entry[]) {
  if (e.use === 'keep' || e.use === 'open') { console.log(`${e.use}: ${e.author} - ${e.title}`); continue; }
  if (e.use === 'song') writeFileSync(path.join(OUT, `${e.file}.seq`), seq(e.parts));
  const dbi: InstrumentExport = {
    format: 'devilbox-instrument', version: APP_VERSION, instrument: instrument(e),
    song: { title: e.title, author: e.author, description: description(e), bpm: e.bpm },
  };
  writeFileSync(path.join(OUT, `${e.file}.dbi`), JSON.stringify(dbi, null, 2));
  console.log(`${e.use}: ${e.file}`);
}
