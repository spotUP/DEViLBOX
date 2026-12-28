// @vitest-environment node
/**
 * Owner on the voices of "Duty Cycle": Vera (Votrax SC-01) is "too dark to be a girl", Mia (MEA8000) is "clean but hard
 * to understand". The SC-01 had no way to a smaller mouth or a higher voice, and hissed through every m, n, l, r, w and
 * y. Mia spoke with a man's vowels, had no closed mouth before p, t and k, and stopped between all words.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('@/utils/audio-context', () => ({
  getDevilboxAudioContext: () => ({ currentTime: 0, createGain: () => ({ connect: () => {}, gain: { value: 1 } }) }),
}));
import { startWorklet, stereoOutputs } from '@/engine/__tests__/workletHarness';
import { getChipSynthDef } from '@constants/chipParameters';
import { MAMEBaseSynth } from '@engine/mame/MAMEBaseSynth';
import { textToPhonemes, parsePhonemeString } from '@engine/speech/Reciter';
import { FM1_TABLE, FM2_TABLE, phonemesToMEA8000Frames, samToMEA8000 } from '@engine/speech/mea8000PhonemeMap';
import { VotraxPhoneme, phonemesToVotraxFrames } from '@engine/speech/votraxPhonemeMap';
import { VotraxSynth } from '@engine/votrax/VotraxSynth';

vi.spyOn(MAMEBaseSynth.prototype as unknown as { initSynth(): void }, 'initSynth').mockImplementation(() => {});
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

const RATE = 48000;
type Message = Record<string, unknown>;
const start = (chip: string) => startWorklet('mame', chip, (js) => js.replaceAll('import.meta.url', '"file:///chip.js"'), chip, true);
type Started = Awaited<ReturnType<typeof start>>;

function render(proc: Started['proc'], blocks: number): Float32Array {
  const heard = new Float32Array(blocks * 128);
  for (let b = 0; b < blocks; b++) {
    const out = stereoOutputs(1);
    proc.process([], out);
    heard.set(out[0][0], b * 128);
  }
  return heard;
}

/** Half a second of one SC-01 phone, set up through the synth's own controls */
async function phone(code: number, controls: Record<string, number>, note: number | null = null): Promise<Float32Array> {
  const { proc, send } = await start('Votrax');
  const sent: Message[] = [];
  const synth = Object.assign(new VotraxSynth(), { _isReady: true, workletNode: { port: { postMessage: (m: Message) => { sent.push(m); } } } });
  for (const [key, value] of Object.entries(controls)) synth.setParam(key, value);
  sent.push({ type: 'writePhone', value: code }, { type: 'setParameter', paramId: 7, value: note === null ? 1 : 0 },
    { type: 'noteOn', note: note ?? 60, velocity: 127 });
  for (const m of sent) await send(m as never);
  return render(proc, 188).subarray(6000);
}

/** Power between two frequencies, in dB */
function band(s: Float32Array, low: number, high: number): number {
  let sum = 0;
  for (let hz = low; hz < high; hz += 5) {
    let re = 0, im = 0;
    for (let i = 0; i < 9600; i++) {
      const w = s[i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / 9600)), angle = 2 * Math.PI * hz * i / RATE;
      re += w * Math.cos(angle); im += w * Math.sin(angle);
    }
    sum += re * re + im * im;
  }
  return 10 * Math.log10(sum + 1e-12);
}

/** Hz by autocorrelation, 70 to 400 Hz; the shortest period that fits as well as the best one */
function pitch(s: Float32Array): number {
  const match = (lag: number) => {
    let both = 0, a = 0, b = 0;
    for (let i = 0; i < 6000; i++) { both += s[i] * s[i + lag]; a += s[i] ** 2; b += s[i + lag] ** 2; }
    return both / Math.sqrt(a * b || 1);
  };
  const lags = Array.from({ length: RATE / 70 - 120 | 0 }, (_, i) => 120 + i);
  const matches = lags.map(match), best = Math.max(...matches);
  const at = matches.findIndex((m, i) => m > best - 0.03 && m >= (matches[i + 1] ?? 0) && m >= (matches[i - 1] ?? 0));
  return RATE / lags[at];
}

const GIRL = { master_clock: 850, voice_pitch: 13 };

describe('Vera, the SC-01', () => {
  it('has a master clock and a voice pitch control that leave the chip as it was by default', () => {
    const defaults = Object.fromEntries((getChipSynthDef('MAMEVotrax')?.parameters ?? []).map((p) => [p.key, p.default]));
    expect(defaults).toMatchObject({ master_clock: 720, voice_pitch: 0 });
  });

  it('sounds the same with the default controls as without them', async () => {
    expect(await phone(VotraxPhoneme.AH, { master_clock: 720, voice_pitch: 0 })).toEqual(await phone(VotraxPhoneme.AH, {}));
  });

  it('speaks at the pitch of a woman', async () => {
    const man = pitch(await phone(VotraxPhoneme.AH, {})), woman = pitch(await phone(VotraxPhoneme.AH, GIRL));
    expect(man).toBeLessThan(130);
    expect(woman).toBeGreaterThan(185);
    expect(woman).toBeLessThan(260);
  });

  it('moves the formants up with the clock', async () => {
    // A sung note keeps its pitch, so only the formants differ: "ee" gets more of its sound above its old F2
    const tilt = (s: Float32Array) => band(s, 2400, 3000) - band(s, 1900, 2300);
    const low = tilt(await phone(VotraxPhoneme.E, {}, 45)), high = tilt(await phone(VotraxPhoneme.E, { master_clock: 850 }, 45));
    expect(high - low).toBeGreaterThan(3);
  }, 60000);

  it.each([720, 900])('sings the note in tune at a clock of %i kHz', async (master_clock) => {
    const hz = pitch(await phone(VotraxPhoneme.AH, { master_clock, voice_pitch: 13 }, 57));
    expect(Math.abs(12 * Math.log2(hz / 220))).toBeLessThan(0.3);
  });

  it.each(['M', 'N', 'NG', 'L', 'R', 'W', 'Y'] as const)('does not hiss through %s', async (name) => {
    // A voiced sound repeats with every period; noise does not
    const s = await phone(VotraxPhoneme[name], {}, 57);
    const period = RATE / pitch(s);
    let rest = 0, all = 0;
    for (let i = 1; i < 9600; i++) {
      const edge = (at: number) => s[Math.round(at)] - s[Math.round(at) - 1]; // the slope: hiss is high
      rest += (edge(i) - edge(i + Math.round(period))) ** 2; all += edge(i) ** 2;
    }
    expect(rest / all).toBeLessThan(0.05);
  });

  it('opens the mouth after a last t, so that HEART ends in one', () => {
    const phones = phonemesToVotraxFrames(parsePhonemeString(textToPhonemes('HEART') as string)).map((f) => f.phone);
    expect(phones.slice(-2)).toEqual([VotraxPhoneme.T, VotraxPhoneme.PA0]);
  });
});

describe('Mia, the MEA8000', () => {
  const say = (text: string) => phonemesToMEA8000Frames(parsePhonemeString(textToPhonemes(text) as string));

  // Peterson and Barney (1952), women
  it.each([['IY', 310, 2790], ['AE', 860, 2050], ['AA', 850, 1220], ['AH', 760, 1400], ['UW', 370, 950]])('says %s as a woman does', (code, f1, f2) => {
    const frame = samToMEA8000(code);
    expect(Math.abs(FM1_TABLE[frame?.f1 ?? 0] / f1 - 1)).toBeLessThan(0.08);
    expect(Math.abs(FM2_TABLE[frame?.f2 ?? 0] / f2 - 1)).toBeLessThan(0.08);
  });

  it('closes the mouth before each k of CLOCK and then lets it burst', () => {
    const frames = say('CLOCK');
    const bursts = frames.flatMap((f, i) => (f.noise && !frames[i - 1]?.noise ? [i] : []));
    expect(bursts).toHaveLength(2);
    for (const i of bursts) {
      expect(frames[i - 1]).toMatchObject({ ampl: 0 });
      expect(frames[i - 1].durationMs).toBeGreaterThanOrEqual(40);
    }
  });

  it('does not stop between words', () => {
    // Only the two k and nothing else is silent
    expect(say('ONLY THE CLOCK').filter((f) => f.ampl === 0)).toHaveLength(2);
    expect(say('I WARM').some((f) => f.ampl === 0)).toBe(false);
  });

  it('takes a bandwidth for each formant, as the chip does', async () => {
    const vowel = async (bandwidths: number) => {
      const { proc, send } = await start('MEA8000');
      for (const m of [{ type: 'setParameter', paramId: 6, value: 9 }, { type: 'setFormants', f1: 10, f2: 24, f3: 5 },
        { type: 'setParameter', paramId: 9, value: bandwidths }, { type: 'noteOn', note: 57, velocity: 127 }]) await send(m as never);
      return render(proc, 188).subarray(6000);
    };
    const narrow = await vowel(0b10101010), wideFirst = await vowel(0b00101010);
    expect(band(narrow, 380, 500) - band(wideFirst, 380, 500)).toBeGreaterThan(5);
  }, 60000);
});
