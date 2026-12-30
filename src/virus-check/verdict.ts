/**
 * From the counts of a run to go, stop or unsure.
 *
 * The speed table is what was measured for translated code in thoughts/shared/plans/2026-12-29-retromulator-retry.md
 * (section 7.3, WebAssembly with one function per block, 2.1 GHz Xeon; a Chromium AudioWorklet ran the same speed):
 * how fast translated code runs depends on how many different instructions it walks before it comes back to the
 * same ones. That number is what this page counts in real firmware.
 */

/** The numbers of vc_stat in virus-check-wasm/src/bridge.cpp, by name */
export interface Counts {
  /** samples of sound in the measured stretch */
  samples: number;
  /** instructions the firmware ran in it (upstream skips the wait for the next sample, as here) */
  instructions: number;
  /** instructions the audio clock counted in it, the wait included */
  clockInstructions: number;
  perSample: { median: number; high: number; most: number };
  /** different program addresses that ran within one sample */
  distinctPerSample: { median: number; high: number; most: number };
  /** different program addresses that ran within 64 samples */
  distinctPer64: { median: number; most: number };
  /** different program addresses that ran in the whole stretch */
  distinctInAll: number;
  /** writes that changed a word of program memory */
  programWrites: number;
  programWordsWritten: number;
  /** of those words, how many also ran as code */
  writtenWordsThatRan: number;
  /** instructions that ran from such words */
  instructionsFromWrittenWords: number;
  samplesWithWrite: number;
  /** highest output value, of 8,388,608 */
  peak: number;
  programWritesBeforeMeasuring: number;
  firmwareWords: number;
  bootReported: boolean;
  bootInstructions: number;
  rate: number;
  notes: number;
  clockHz: number;
}

export const countsOf = (s: readonly number[]): Counts => ({
  samples: s[2],
  instructions: s[3],
  clockInstructions: s[4],
  perSample: { median: s[5], high: s[6], most: s[7] },
  distinctPerSample: { median: s[8], high: s[9], most: s[10] },
  distinctPer64: { median: s[11], most: s[12] },
  distinctInAll: s[13],
  programWrites: s[14],
  programWordsWritten: s[15],
  writtenWordsThatRan: s[16],
  samplesWithWrite: s[17],
  peak: s[18],
  programWritesBeforeMeasuring: s[19],
  firmwareWords: s[20],
  bootReported: s[22] === 1,
  bootInstructions: s[23],
  rate: s[24],
  notes: s[25],
  clockHz: s[26],
  instructionsFromWrittenWords: s[27],
});

/** Measured: different instructions walked per pass, and million instructions per second of translated code */
const SPEED: ReadonlyArray<readonly [number, number]> = [
  [1000, 365], [2000, 341], [4000, 289], [6000, 234], [8000, 133], [12000, 60], [20000, 42],
];
/** Measured: the interpreter, which runs every word the firmware keeps changing */
const INTERPRETER_MIPS = 25;
/** What the measurements leave out (ports, interrupts, resampling, a slower machine): the speed has to be this much above the need */
export const MARGIN = 1.5;

/** Speed of translated code that walks `distinct` different instructions before it repeats */
export function translatedMips(distinct: number): number {
  if (distinct <= SPEED[0][0]) return SPEED[0][1];
  for (let i = 1; i < SPEED.length; i++) {
    const [d1, v1] = SPEED[i];
    if (distinct <= d1) {
      const [d0, v0] = SPEED[i - 1];
      return v0 + ((v1 - v0) * (distinct - d0)) / (d1 - d0);
    }
  }
  return SPEED[SPEED.length - 1][1];
}

export type Verdict = 'go' | 'stop' | 'unsure';

export interface Result {
  verdict: Verdict;
  /** One sentence: the answer */
  headline: string;
  /** million instructions per second of sound the firmware needs */
  needMips: number;
  /** speed estimate if only the code of one sample has to stay in the cache, and if the code of 64 samples has to */
  bestMips: number;
  worstMips: number;
  /** share of the instructions that ran from words the firmware changes */
  changedShare: number;
  reasons: string[];
}

const round = (n: number): string => (n >= 100 ? Math.round(n).toString() : n.toFixed(1));

export function judge(c: Counts): Result {
  const seconds = c.samples / c.rate;
  const needMips = c.instructions / seconds / 1e6;
  const changedShare = c.instructions ? c.instructionsFromWrittenWords / c.instructions : 0;
  // code the firmware keeps changing cannot be translated ahead: it runs in the interpreter
  const withChanged = (fast: number) => 1 / ((1 - changedShare) / fast + changedShare / INTERPRETER_MIPS);
  const bestMips = withChanged(translatedMips(c.distinctPerSample.median));
  const worstMips = withChanged(translatedMips(c.distinctPer64.median));
  const reasons: string[] = [];
  const base = { needMips, bestMips, worstMips, changedShare, reasons };

  if (c.peak === 0) {
    reasons.push('No sound came out, so the chord did not play and the counts are those of an idle machine.');
    return { ...base, verdict: 'unsure', headline: 'Unsure: the firmware ran, but it stayed silent.' };
  }

  reasons.push(`The firmware needs ${round(needMips)} million instructions per second of sound.`);
  reasons.push(`One sample runs ${Math.round(c.distinctPerSample.median).toLocaleString('en-US')} different program addresses, 64 samples run ${Math.round(c.distinctPer64.median).toLocaleString('en-US')}. Translated code of that size ran at ${round(translatedMips(c.distinctPerSample.median))} and ${round(translatedMips(c.distinctPer64.median))} million per second in our measurement.`);
  if (changedShare > 0.001) {
    reasons.push(`${(changedShare * 100).toFixed(1)} % of the instructions ran from program words the firmware changed while it played. Those stay in the interpreter, which brings the estimate to ${round(bestMips)} and ${round(worstMips)}.`);
  } else if (c.programWrites > 0) {
    reasons.push('The firmware changed program memory while it played, but almost nothing ran from the changed words.');
  } else {
    reasons.push('The firmware did not change its program memory while it played.');
  }

  if (worstMips >= needMips * MARGIN) {
    return { ...base, verdict: 'go', headline: `Go: even the careful estimate (${round(worstMips)}) is ${round(worstMips / needMips)} times the need (${round(needMips)}).` };
  }
  if (bestMips < needMips) {
    return { ...base, verdict: 'stop', headline: `Stop: even the hopeful estimate (${round(bestMips)}) is under the need (${round(needMips)}).` };
  }
  reasons.push(`Go needs the careful estimate to be ${MARGIN} times the need, stop needs the hopeful one to be under it. This run is between the two.`);
  return { ...base, verdict: 'unsure', headline: `Unsure: the estimates (${round(worstMips)} to ${round(bestMips)}) are too close to the need (${round(needMips)}).` };
}

export interface RunInfo {
  model: string;
  version: string;
  /** wall time the measured stretch took in this browser */
  measureMs: number;
  totalMs: number;
  browser: string;
}

/** The whole result as plain text, for the chat */
export function reportText(c: Counts, r: Result, info: RunInfo): string {
  const n = (v: number) => Math.round(v).toLocaleString('en-US');
  const words = (v: number) => `${n(v)} ${v === 1 ? 'word' : 'words'}`;
  const seconds = c.samples / c.rate;
  const waiting = c.clockInstructions - c.instructions;
  return [
    'Virus ROM check (DEViLBOX)',
    `Verdict: ${r.headline}`,
    `ROM: Virus ${info.model}, version ${info.version}`,
    `Measured: ${seconds.toFixed(1)} s of sound, ${c.notes} keys held, ${n(c.rate)} samples per second`,
    `1. Instructions per sample: median ${n(c.perSample.median)}, 95 % under ${n(c.perSample.high)}, most ${n(c.perSample.most)}. Need: ${round(r.needMips)} million per second. The firmware sets the clock to ${(c.clockHz / 1e6).toFixed(1)} MHz; the audio clock counts ${n(c.clockInstructions / c.samples)} per sample (${round(c.clockInstructions / seconds / 1e6)} million per second)${waiting > 0 ? `; the difference is waiting for the next sample, which is skipped` : ', and the firmware never waits'}.`,
    `2. Different program addresses: per sample median ${n(c.distinctPerSample.median)}, 95 % under ${n(c.distinctPerSample.high)}, most ${n(c.distinctPerSample.most)}; per 64 samples median ${n(c.distinctPer64.median)}, most ${n(c.distinctPer64.most)}; in the whole run ${n(c.distinctInAll)} of ${n(c.firmwareWords)} firmware words.`,
    `3. Program memory changed while playing: ${n(c.programWrites)} writes to ${words(c.programWordsWritten)}, in ${n(c.samplesWithWrite)} of ${n(c.samples)} samples; ${n(c.writtenWordsThatRan)} of them ran as code, ${(r.changedShare * 100).toFixed(2)} % of all instructions. Before playing, after the firmware was loaded: ${n(c.programWritesBeforeMeasuring)} writes.`,
    `Estimated speed of translated code: ${round(r.worstMips)} to ${round(r.bestMips)} million per second.`,
    `Output peak: ${c.peak === 0 ? 'silent' : `${(20 * Math.log10(c.peak / 8388608)).toFixed(1)} dB`}. Start notice from the firmware: ${c.bootReported ? 'yes' : 'no'}. Start-up: ${n(c.bootInstructions)} instructions.`,
    `Interpreter in this browser: ${(info.measureMs / 1000).toFixed(1)} s for ${seconds.toFixed(1)} s of sound (${round((c.instructions / info.measureMs) / 1000)} million per second, ${Math.round((seconds * 100000) / info.measureMs)} % of real time). Whole run ${(info.totalMs / 1000).toFixed(1)} s.`,
    `Browser: ${info.browser}`,
  ].join('\n');
}
