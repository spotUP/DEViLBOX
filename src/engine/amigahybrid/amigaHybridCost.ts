/**
 * amigaHybridCost.ts - what an Amiga Hybrid song costs a 68060 at 50 MHz, in percent of its time.
 *
 * The core counts how often each mix loop ran; amiga-hybrid/cost-table.json holds the calculated cycles of each loop. The
 * sum is plan section 11.4 (thoughts/shared/plans/2026-12-23-amiga-hybrid-synth-format.md): calculated, never measured.
 */
import { create } from 'zustand';
import { getAmigaHybridWasm } from '@/lib/import/formats/amigaHybridWasm';
import costTable from '../../../amiga-hybrid/cost-table.json';

const CPU = '68060', CLOCK = 50_000_000, PAULA_HZ = 3_546_895;

/** Clearing the stereo bus, cycles per sample: the 2 of plan section 11.3, which the cost table does not name. */
const CLEAR_STEREO = 2;

/** The core's loop counters in their order (hy_core.s, ran_*). */
const LOOPS = [
  'directPlain', 'directInterpolated', 'sourcePlain', 'sourceInterpolated', 'sourceOneOscillator', 'sourceTwoOscillators', 'sourcePulse',
  'postGain', 'postDrive', 'postFilter', 'postFilterBand', 'postFilterHigh', 'postFilterDrive', 'postFilterBandDrive', 'postFilterHighDrive', 'acid',
] as const;
/** The core's counters of unison (hy_core.s, ran_unison); the last three hold every sample of a unison voice once. */
const UNISON = ['unisonOne', 'unisonTwo', 'unisonThree', 'unisonWidthOne', 'unisonWidthTwo', 'unisonWidthThree', 'unisonMono', 'unisonStereo', 'unisonDirect'] as const;
/** The core's counters of wavetables and phase modulation (hy_waves.s, ran_waveModulator). */
const WAVES = ['waveModulator', 'wavePhase', 'wavePhasePulse', 'waveMorph', 'waveMorphPhase', 'waveSecond'] as const;
/** Behind the waves in the counts: ran_vowel, then what the host adds for the mix section (hy_mix.s). */
const VOWEL = 47;
/** Behind the mix section: the core's counters of frozen instruments (hy_freeze.s, ran_frozenDirect). With sends their gains are the postGain loop, which has its own counter. */
const FROZEN = ['frozenDirect', 'frozenMono', 'frozenStereo', 'frozenScratch', 'frozenSides'] as const;
/** Last in the counts: samples whose loop multiplies once for both sides (centre voices, and a gain loop with one silent side). The loop counters hold them too; each form saves the same cycles. */
const ONE_PRODUCT = VOWEL + 5 + FROZEN.length;
const EFFECTS = ['Delay 1', 'Delay 2', 'Reverb, half rate', 'Chorus'] as const;
const CONTROL = ['control', 'controlFilter', 'controlMoving', 'controlFilterMoving'] as const;

const loops = costTable.loops as unknown as Record<string, { total: Record<string, number> } | undefined>;
const sums = costTable.sums as unknown as Record<string, { cycles: Record<string, number> }>;
const guesses = costTable.guesses as unknown as Record<string, { cycles: number }>;
const loop = (name: string): number => loops[name]!.total[CPU];
const sum = (name: string): number => sums[name].cycles[CPU];

/** With four channels a voice goes to one bus: its own loop where the table has one, else the same loop with one add less. */
function voiceLoop(name: string, four: boolean): number {
  if (!four || name.startsWith('source')) return loop(name);
  return loops[`${name}Mono`]?.total[CPU] ?? loop(name) - loop('monoSaving');
}

/** Cycles per output sample from the numbers of _hy_wasm_load_counts; null before anything was mixed. */
export function hybridCyclesPerSample(counts: readonly number[]): number | null {
  const samples = counts[0];
  if (samples <= 0) return null;
  const ran = counts.slice(1, 17), effects = counts.slice(17, 21), sent = counts[21];
  const control = counts.slice(22, 26), [keepMono, acidSent, acidTwice, fourFlag, correction] = counts.slice(26, 31);
  const four = fourFlag === 1, unison = counts.slice(32, 41);
  // the sends run at half rate: one turn of the loop takes two samples
  let cycles = sent * loop('sendLoop') / 2 + keepMono * loop('keepMono');
  LOOPS.forEach((name, i) => { cycles += ran[i] * voiceLoop(name, four); });
  EFFECTS.forEach((name, i) => { cycles += effects[i] * sum(name); });
  CONTROL.forEach((name, i) => { cycles += control[i] * guesses[name].cycles; });
  UNISON.forEach((name, i) => { cycles += unison[i] * loop(name); });
  WAVES.forEach((name, i) => { cycles += counts[41 + i] * loop(name); });
  FROZEN.forEach((name, i) => { cycles += counts[VOWEL + 5 + i] * loop(name); });
  const [width, compressor, preDelay, motion] = counts.slice(VOWEL + 1, VOWEL + 5);
  cycles += counts[VOWEL] * loop('vowel') + width * sum('Stereo width') + preDelay * sum('Reverb pre-delay')
    + compressor * (sum('Compressor') * (four ? 2 : 1) + guesses.mixControl.cycles) // four channels are four buses, not two
    + motion * (sum('Reverb with motion') - sum('Reverb, half rate'));
  const [oneSide, twoSides, direct] = unison.slice(6);
  cycles += (oneSide + twoSides + direct) * guesses.unison.cycles + twoSides * guesses.unisonSides.cycles;
  // The acid counter holds both ladders: what the oversampled one costs more.
  cycles += acidTwice * (voiceLoop('acidTwice', four) - voiceLoop('acid', four));
  // An acid voice with a send puts its level into one mono result; its gains and adds are the postGain loop, which is
  // counted. That long multiply costs as much as one of the two gains and adds it saves.
  if (!four) cycles -= acidSent * loop('monoSaving');
  cycles -= counts[ONE_PRODUCT] * (loop('postGain') - loop('postGainCentre'));
  const output = four ? sum('Output stage, four channels') + sum('Clear the four buses')
    : sum(correction ? 'Output stage, 14-bit with correction table' : 'Output stage, 14-bit') + CLEAR_STEREO;
  return cycles / samples + output + guesses.chipRam.cycles + guesses.tick.cycles;
}

/** Percent of the 68060 the song used while these samples were made. */
export function hybridLoadPercent(counts: readonly number[]): number | null {
  const cycles = hybridCyclesPerSample(counts), period = counts[31];
  return cycles === null ? null : (100 * cycles * PAULA_HZ) / (CLOCK * period);
}

const RATE = 48000, WINDOW = RATE / 2, COUNTS = ONE_PRODUCT + 1, SETTLED = 20;

/** Does any half second of the song need more than the whole processor, as the meter would show it? It plays the song to the end, silent. */
export async function hybridOverloads(file: Uint8Array): Promise<boolean> {
  const m = await getAmigaHybridWasm();
  const at = m._malloc(Math.max(file.length, WINDOW * 8));
  if (!at) throw new Error('Amiga Hybrid: out of memory');
  try {
    m.HEAPU8.set(file, at);
    if (m._hy_wasm_load(at, file.length, RATE) !== 0) return false;
    const played = new Set<number>();
    // shortcut: ten seconds without a new row end the song, compare the whole player state when a song loops one pattern for longer.
    for (let old = 0; old < SETTLED; old++) {
      const rows = played.size;
      for (let i = 0; i < 10; i++) {
        if (m._hy_wasm_render(at, WINDOW / 10) !== WINDOW / 10) return false;
        played.add(m._hy_wasm_order() * 256 + m._hy_wasm_row());
      }
      if (played.size > rows) old = -1;
      m._hy_wasm_load_counts(at);
      if ((hybridLoadPercent(Array.from(new Int32Array(m.HEAPU8.buffer, at, COUNTS))) ?? 0) > 100) return true;
      await new Promise((resolve) => setTimeout(resolve)); // the page stays alive
    }
    return false;
  } finally {
    m._free(at);
  }
}

/** The cost of the playing song; null while none plays. */
export const useAmigaHybridLoad = create<{ percent: number | null }>(() => ({ percent: null }));

/** The output checksum of the song that plays or played last, as the wasm holds it at every 256th block (hy_wasm_sum); block 0: none yet. */
export interface AmigaHybridSum { block: number; sum: number; comparable: boolean }
export const useAmigaHybridSum = create<{ held: AmigaHybridSum | null }>(() => ({ held: null }));
