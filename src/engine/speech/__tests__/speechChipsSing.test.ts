// @vitest-environment node
/**
 * Every speech chip sings the notes a tracker sends: in tune, the words carried on by the next note, ended by the
 * key up, silent after Stop. Real worklet and wasm, real note calls, pitch measured from the sound.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const clock = globalThis as unknown as { __workletClock: number };
vi.mock('@/utils/audio-context', () => ({
  getDevilboxAudioContext: () => ({
    get currentTime() { return (globalThis as unknown as { __workletClock: number }).__workletClock; },
    createGain: () => ({ connect: () => {}, gain: { value: 1 } }),
  }),
}));
import { startWorklet, stereoOutputs } from '@/engine/__tests__/workletHarness';
import { MAMEBaseSynth } from '@engine/mame/MAMEBaseSynth';
import { applyChipParameters } from '@engine/registry/sdk/mame';
import { HC55516Synth } from '@engine/hc55516/HC55516Synth';
import { MEA8000Synth } from '@engine/mea8000/MEA8000Synth';
import { S14001ASynth } from '@engine/s14001a/S14001ASynth';
import { SP0250Synth } from '@engine/sp0250/SP0250Synth';
import { TMS5220Synth } from '@engine/tms5220/TMS5220Synth';
import { VLM5030Synth } from '@engine/vlm5030/VLM5030Synth';
import { VotraxSynth } from '@engine/votrax/VotraxSynth';
import type { InstrumentConfig } from '@typedefs/instrument';
vi.spyOn(MAMEBaseSynth.prototype as unknown as { initSynth(): void }, 'initSynth').mockImplementation(() => {});
const RATE = 48000;
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });
const rms = (s: Float32Array) => Math.sqrt(s.reduce((sum, v) => sum + v * v, 0) / s.length);
const WINDOW = 5000, LONGEST = 800;
/**
 * Hz by autocorrelation in the most periodic tenth of a second (consonants have no pitch), 0 for silence. Looks within
 * nine semitones of the wanted note, so formants do not count; a sound a whole octave up is told by its half period.
 */
function pitch(sound: Float32Array, wanted: number): number {
  let clearest = 0, hz = 0;
  const from0 = Math.floor(RATE / wanted / 1.68), to = Math.min(LONGEST, Math.ceil(RATE / wanted * 1.68));
  for (let from = 0; from + WINDOW <= sound.length; from += 1200) {
    const raw = sound.subarray(from, from + WINDOW);
    const mean = raw.reduce((sum, v) => sum + v, 0) / WINDOW;
    const s = raw.map((v) => v - mean); // some chips rest off zero
    if (rms(s) < 1e-4) continue;
    const match = (lag: number) => {
      let both = 0, a = 0, b = 0;
      for (let i = 0; i < WINDOW - LONGEST; i++) { both += s[i] * s[i + lag]; a += s[i] ** 2; b += s[i + lag] ** 2; }
      return both / Math.sqrt(a * b || 1);
    };
    let best = 0, at = 0;
    for (let lag = from0; lag <= to; lag++) { const m = match(lag); if (m > best) { best = m; at = lag; } }
    if (best <= clearest) continue;
    clearest = best;
    hz = RATE / at * (match(Math.round(at / 2)) > best * 0.98 ? 2 : 1);
  }
  return hz;
}
const CHIPS = [
  ['HC55516', HC55516Synth], ['MEA8000', MEA8000Synth], ['S14001A', S14001ASynth], ['SP0250', SP0250Synth],
  ['TMS5220', TMS5220Synth], ['VLM5030', VLM5030Synth], ['Votrax', VotraxSynth],
] as Array<[string, new () => MAMEBaseSynth]>;
async function start(chip: string, Synth: new () => MAMEBaseSynth, parameters: Record<string, unknown>) {
  clock.__workletClock = 0;
  const { proc, send } = await startWorklet('mame', chip, (js) => js.replaceAll('import.meta.url', '"file:///chip.js"'), chip, true);
  const synth = Object.assign(new Synth(), { _isReady: true, workletNode: { port: { postMessage: (m: unknown) => { void send(m); } } } });
  applyChipParameters(synth as unknown as Parameters<typeof applyChipParameters>[0],
    { id: 1, name: 'x', type: 'synth', synthType: 'MAME' + chip, volume: 0, pan: 0, effects: [], parameters } as unknown as InstrumentConfig);
  const render = async (seconds: number) => {
    const sound = new Float32Array(Math.round(seconds * RATE / 128) * 128);
    for (let i = 0; i < sound.length; i += 128) {
      vi.advanceTimersByTime(128 / 48);
      await null; await null;
      const out = stereoOutputs(1);
      proc.process([], out);
      sound.set(out[0][0], i);
      clock.__workletClock += 128 / RATE;
    }
    return sound;
  };
  const on = (n: number) => synth.triggerAttack(n, clock.__workletClock, 1);
  const off = (n: number) => synth.releaseNote(n, clock.__workletClock);
  return { synth, render, on, off };
}
/** What a key should sound like in Hz. The Speak & Spell chip stops at 195 Hz and sings higher notes an octave down. */
const wantedHz = (chip: string, note: number) => 440 * 2 ** (((chip === 'TMS5220' && note > 55 ? note - 12 : note) - 69) / 12);
const VOWELS = { vowelSequence: 'IY,AA' };
const WORDS = { speechText: 'are you a robot '.repeat(4).trim() };

it('VLM5030 speaks a phrase to its end: a loud frame is not the chip\'s stop code', async () => {
  const v = await start('VLM5030', VLM5030Synth, { speechText: 'are you a robot are you a robot', sing_mode: 0 });
  v.on(60);
  await v.render(1.5);
  expect(rms(await v.render(0.5))).toBeGreaterThan(0.001);
}, 60000);

describe.each(CHIPS)('%s sings', (chip, Synth) => {
  const inTune = (sound: Float32Array, note: number, what: string) => {
    const wanted = wantedHz(chip, note), hz = pitch(sound, wanted);
    expect.soft(Math.abs(1200 * Math.log2(hz / wanted)), `${what}: ${hz.toFixed(1)} Hz at note ${note}`).toBeLessThan(40);
  };

  it('a vowel and the words at the note', async () => {
    for (const [what, stored] of [['vowel', VOWELS], ['words', WORDS]] as const) {
      for (const note of [48, 55, 60]) {
        const v = await start(chip, Synth, stored);
        v.on(note);
        await v.render(0.15);
        inTune(await v.render(0.4), note, what);
      }
    }
  }, 60000);

  it('a held vowel for as long as the key is down, then silence', async () => {
    const v = await start(chip, Synth, VOWELS);
    v.on(48);
    await v.render(0.25);
    const first = rms(await v.render(0.25));
    for (let i = 0; i < 9; i++) expect.soft(rms(await v.render(0.25)), `${i / 4 + 0.5} s`).toBeGreaterThan(first * 0.5);
    v.off(48);
    await v.render(0.6);
    expect.soft(rms(await v.render(0.5)), 'after the key up').toBeLessThan(first * 0.02);
  }, 60000);

  it('the words on at the pitch of the next note, and ends with the newest key', async () => {
    const v = await start(chip, Synth, WORDS);
    v.on(48);
    await v.render(0.27);
    v.on(55);
    await v.render(0.25); // the Speak & Spell chip glides to a new pitch in about 0.2 s
    inTune(await v.render(0.4), 55, 'second key');
    v.off(48);
    await v.render(0.1);
    expect.soft(rms(await v.render(0.12)), 'older key up').toBeGreaterThan(0.001);
    v.off(55);
    v.on(52);
    await v.render(0.25);
    inTune(await v.render(0.4), 52, 'key up and next key on one row');
    v.off(52);
    await v.render(0.6);
    expect.soft(rms(await v.render(0.5)), 'after the last key').toBeLessThan(0.001);
    v.on(48);
    await v.render(0.15);
    inTune(await v.render(0.4), 48, 'after a gap');
  }, 60000);

  it('one syllable a note: held as long as its key, closed after it, then the next one', async () => {
    const v = await start(chip, Synth, { speechText: 'GOT SEA', sing_mode: 1, syllable_mode: 1 });
    /** Middle of a held note: its brightness tells the vowels apart. */
    const sing = async (note: number) => {
      v.on(note);
      await v.render(0.35);
      const held = await v.render(0.4);
      inTune(held, note, 'syllable');
      const level = rms(held);
      expect.soft(level, 'sounds').toBeGreaterThan(1e-3);
      for (let i = 0; i < 6; i++) expect.soft(rms(await v.render(0.25)), `${i / 4 + 1} s`).toBeGreaterThan(level * 0.5);
      v.off(note);
      await v.render(0.4);
      expect.soft(rms(await v.render(0.3)), 'after the key up').toBeLessThan(level * 0.05);
      return rms(held.map((s, i) => s - (held[i - 1] ?? s))) / level;
    };
    const got = await sing(48), sea = await sing(52), again = await sing(48);
    expect.soft(Math.abs(Math.log2(got / sea)), 'another vowel on the next note').toBeGreaterThan(0.2);
    expect.soft(Math.abs(Math.log2(got / again)), 'the first syllable after the last').toBeLessThan(0.1);
  }, 60000);

  it('nothing after Stop, and again on the next key', async () => {
    for (const stored of [VOWELS, WORDS]) {
      const v = await start(chip, Synth, stored);
      v.on(48);
      await v.render(0.3);
      v.synth.releaseAll();
      await v.render(0.3);
      expect.soft(rms(await v.render(1.5)), 'after Stop').toBeLessThan(0.001);
      v.on(55);
      await v.render(0.15);
      inTune(await v.render(0.4), 55, 'next key');
    }
  }, 60000);
});
