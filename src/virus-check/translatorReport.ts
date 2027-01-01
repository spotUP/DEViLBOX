/**
 * The result of the second test of /virus-check.html: the firmware translated to WebAssembly against the same
 * firmware in the interpreter (virus-check-wasm/src/compare.cpp). Numbers only: the report names instruction forms
 * and addresses, never a word of the ROM.
 */

/** The numbers of Duel::finish in virus-check-wasm/src/compare.cpp, by name */
export interface TranslatorCounts {
  samplesCompared: number;
  /** -1: no sample differs */
  firstDifferentSample: number;
  /** 1: the sound, 2: the instruction count it was written at, 3: both, 4: the number of samples */
  difference: number;
  /** registers, flags, counters and all three memories are the same after the last sample */
  sameStateAtEnd: boolean;
  samePeak: boolean;
  /** the stretch that was timed, after the warm-up */
  timed: { samples: number; ms: number; instructions: number; clockInstructions: number };
  /** instructions the dispatcher ran one by one in the interpreter, by reason */
  interpreted: {
    all: number; noCode: number; changedWords: number; peripheralDue: number; blockTooLong: number;
    interrupts: number; modes: number; loops: number; hostTurn: number;
    /** from where translated code came back inside a block, up to the start of the next block */
    insideBlock: number;
  };
  /** instructions that translated code handed to the interpreter because they have no inline translation */
  handedOver: number;
  entries: number;
  blocks: {
    count: number; median: number; high: number; worst: number; over: number; allowedMs: number; leftOut: number; clockStepMs: number;
    /** which block was the worst, from 0 */
    worstAt: number;
    /** late blocks after the first second of the timed stretch: those are not the browser still compiling */
    overAfterFirstSecond: number;
    /** median block time in each quarter of the timed stretch: a browser that compiles late gets faster */
    medianByQuarter: number[];
  };
  translation: { firstMs: number; secondMs: number; again: number; againMs: number; instructions: number; inline: number; functions: number; bytes: number };
  changedWords: number;
  thrownOut: number;
  /** the interpreter, whole measured stretch */
  interpreterMs: number;
  clockInstructionsMeasured: number;
  rate: number;
  peak: number;
  warmSamples: number;
  seconds: number;
  notes: number;
  oddEvents: number;
  /** translations that gave no code: the browser did not take the module */
  refused: number;
}

export const translatorCountsOf = (s: readonly number[]): TranslatorCounts => ({
  samplesCompared: s[0],
  firstDifferentSample: s[1],
  difference: s[2],
  sameStateAtEnd: s[3] === 1,
  timed: { samples: s[4], ms: s[5], instructions: s[6], clockInstructions: s[7] },
  interpreted: {
    all: s[8], noCode: s[10], changedWords: s[11], peripheralDue: s[12], blockTooLong: s[13],
    interrupts: s[14], modes: s[15], loops: s[16], hostTurn: s[17], insideBlock: s[57] ?? 0,
  },
  handedOver: s[9],
  entries: s[18],
  blocks: { count: s[19], median: s[20], high: s[21], worst: s[22], over: s[23], allowedMs: s[24], leftOut: s[25], clockStepMs: s[26], worstAt: s[50], overAfterFirstSecond: s[51], medianByQuarter: [s[52], s[53], s[54], s[55]] },
  translation: { firstMs: s[27], secondMs: s[28], again: s[29], againMs: s[30], instructions: s[31], inline: s[32], functions: s[33], bytes: s[34] },
  changedWords: s[35],
  thrownOut: s[36],
  interpreterMs: s[37],
  clockInstructionsMeasured: s[38],
  rate: s[39],
  peak: s[40],
  oddEvents: s[44],
  warmSamples: s[45],
  seconds: s[46],
  samePeak: s[47] === 1,
  notes: s[48],
  refused: s[56] ?? 0,
});

export interface TranslatorResult {
  /** every sample, its instruction count and the state at the end are the same */
  same: boolean;
  /** seconds of sound per second of work, in the timed stretch */
  timesRealTime: number;
  /** million instructions per second the translated run did */
  mips: number;
  /** share of the instructions that still went through the interpreter */
  interpretedShare: number;
  /** worst block of 128 samples against the time it lasts */
  worstBlockShare: number;
  /** go: same output, faster than real time, no block late. unsure: same output, but too slow or blocks late. stop: different output */
  verdict: 'go' | 'stop' | 'unsure';
  headline: string;
}

const round = (n: number): string => (n >= 100 ? Math.round(n).toString() : n.toFixed(1));
const pct = (part: number, all: number): string => (all ? ((part * 100) / all).toFixed(2) : '0.00');

export function judgeTranslator(c: TranslatorCounts): TranslatorResult {
  const same = c.firstDifferentSample < 0 && c.sameStateAtEnd;
  const sound = c.timed.samples / c.rate;
  const timesRealTime = c.timed.ms > 0 ? sound / (c.timed.ms / 1000) : 0;
  const mips = c.timed.ms > 0 ? c.timed.instructions / c.timed.ms / 1000 : 0;
  const interpretedShare = c.timed.instructions ? (c.interpreted.all + c.handedOver) / c.timed.instructions : 0;
  const worstBlockShare = c.blocks.allowedMs ? c.blocks.worst / c.blocks.allowedMs : 0;
  const base = { same, timesRealTime, mips, interpretedShare, worstBlockShare };

  if (!same) {
    const what = c.firstDifferentSample < 0
      ? 'every sample is the same, but the registers or memories differ after the last one'
      : `first difference at sample ${Math.round(c.firstDifferentSample).toLocaleString('en-US')}`;
    return { ...base, verdict: 'stop', headline: `Different: the translated run does not give what the interpreter gives (${what}). The speed below counts for nothing.` };
  }
  if (c.refused > 0 && c.translation.functions === 0) return { ...base, verdict: 'unsure', headline: 'Same output, but nothing was translated: this browser did not take the translated program. The speed below is the interpreter\'s.' };
  const speed = `${timesRealTime.toFixed(2)} times real time`;
  const block = `the worst block of 128 samples took ${c.blocks.worst.toFixed(2)} of the ${c.blocks.allowedMs.toFixed(2)} ms it lasts`;
  if (timesRealTime < 1) return { ...base, verdict: 'unsure', headline: `Same output, too slow: ${speed}.` };
  if (c.blocks.over > 0) return { ...base, verdict: 'unsure', headline: `Same output, ${speed}, but ${Math.round(c.blocks.over)} of ${Math.round(c.blocks.count)} blocks were late: ${block}.` };
  return { ...base, verdict: 'go', headline: `Same output, ${speed}; ${block}.` };
}

export interface TranslatorRunInfo {
  model: string;
  version: string;
  totalMs: number;
  browser: string;
}

/** The whole result as plain text, for the chat */
export function translatorText(c: TranslatorCounts, r: TranslatorResult, detail: string, info: TranslatorRunInfo): string {
  const n = (v: number) => Math.round(v).toLocaleString('en-US');
  const sound = c.timed.samples / c.rate;
  const all = c.timed.instructions;
  const i = c.interpreted;
  const difference = ['', 'the sound', 'the instruction count at which it was written', 'the sound and the instruction count at which it was written', 'the number of samples'][c.difference] ?? 'unknown';
  const measured = c.seconds * c.rate;
  const interpreterTimes = c.interpreterMs > 0 ? (measured / c.rate) / (c.interpreterMs / 1000) : 0;
  return [
    'Virus translator check (DEViLBOX)',
    `Result: ${r.headline}`,
    `ROM: Virus ${info.model}, version ${info.version}`,
    c.firstDifferentSample < 0
      ? `1. Same output: all ${n(c.samplesCompared)} samples from the first one after reset, and the instruction count at which each was written, are the same in both runs. Registers, flags, counters and memories after the last sample: ${c.sameStateAtEnd ? 'the same' : 'DIFFERENT'}. Output peak: ${c.peak === 0 ? 'silent' : `${(20 * Math.log10(c.peak / 8388608)).toFixed(1)} dB`}.`
      : `1. DIFFERENT output: first difference at sample ${n(c.firstDifferentSample)} of ${n(c.samplesCompared)} (${n(c.firstDifferentSample - (c.samplesCompared - measured))} samples after the keys went down): ${difference}.`,
    `2. Speed of the translated run: ${sound.toFixed(1)} s of sound (${c.notes} keys held) in ${(c.timed.ms / 1000).toFixed(2)} s, ${r.timesRealTime.toFixed(2)} times real time; ${round(r.mips)} million instructions per second, the firmware needed ${round(all / sound / 1e6)} million per second of sound (the clock counts ${round(c.timed.clockInstructions / sound / 1e6)}). Interpreter in this browser on the same notes: ${interpreterTimes.toFixed(2)} times real time.`,
    `3. Blocks of 128 samples (${c.blocks.allowedMs.toFixed(2)} ms of sound each): worst ${c.blocks.worst.toFixed(2)} ms, 99 % under ${c.blocks.high.toFixed(2)} ms, median ${c.blocks.median.toFixed(2)} ms; ${n(c.blocks.over)} of ${n(c.blocks.count)} took longer than they last, ${n(c.blocks.overAfterFirstSecond)} of those after the first second; the worst was block ${n(c.blocks.worstAt + 1)}. Median by quarter of the run: ${c.blocks.medianByQuarter.map((q) => (q ?? 0).toFixed(2)).join(', ')} ms. Smallest step of this browser's clock: ${c.blocks.clockStepMs.toFixed(3)} ms. Blocks left out because code was translated in them: ${n(c.blocks.leftOut)}.`,
    `4. Still interpreted: ${(r.interpretedShare * 100).toFixed(2)} % of ${n(all)} instructions. Handed over by translated code (no inline translation): ${pct(c.handedOver, all)} %. Run by the dispatcher: ${pct(i.all, all)} % (changed program words ${pct(i.changedWords, all)}, no code ${pct(i.noCode, all)}, a port was due ${pct(i.peripheralDue, all)}, inside a block after coming back from the dispatcher ${pct(i.insideBlock, all)}, interrupts ${pct(i.interrupts, all)}, scaling, 16 bit modes or bit reverse addressing ${pct(i.modes, all)}, loop ends ${pct(i.loops, all)}, host turns ${pct(i.hostTurn, all)}). Entries into translated code: ${n(c.entries)}, ${c.entries ? n(all / c.entries) : 0} instructions each.`,
    `5. Translation: ${n(c.translation.instructions)} instructions in ${n(c.translation.functions)} functions, ${n(c.translation.bytes)} bytes of WebAssembly, ${pct(c.translation.inline, c.translation.instructions)} % with an inline translation. First translation ${n(c.translation.firstMs)} ms, second ${n(c.translation.secondMs)} ms, ${n(c.translation.again)} more while timing (${n(c.translation.againMs)} ms, not in the speed). Warm-up before timing: ${n(c.warmSamples)} samples. Program words changed while playing: ${n(c.changedWords)}; translated code thrown out for it in the timed stretch: ${n(c.thrownOut)} times.${c.oddEvents ? ` Events the runtime does not mirror: ${n(c.oddEvents)}.` : ''}${c.refused ? ` TRANSLATIONS THAT GAVE NO CODE: ${n(c.refused)} (the browser did not take the module).` : ''}`,
    detail.trimEnd(),
    `Whole test ${(info.totalMs / 1000).toFixed(1)} s.`,
    `Browser: ${info.browser}`,
  ].join('\n');
}
