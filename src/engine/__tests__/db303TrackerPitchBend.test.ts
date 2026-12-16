/**
 * "this.synth.pitchBend is not a function" (owner console, DB303.worklet.js): DB303Synth.setFrequency posts
 * pitchBend for tracker portamento / vibrato / arpeggio, but the site-rip DB303.wasm exports no pitchBend, so every
 * pitch effect threw and the note never moved. Runs the real worklet + WASM headless: setFrequency must move the
 * measured pitch (to the nearest semitone), never throw, and the next note must sound at the user's tuning.
 */
import { describe, it, expect } from 'vitest';
import { startWorklet, stereoOutputs } from './workletHarness';
import { DB303Synth } from '../db303/DB303Synth';

const cents = (hz: number, ref: number) => 1200 * Math.log2(hz / ref);

describe('DB303 tracker pitch effects', () => {
  it('setFrequency bends the held note and the next note keeps the user tuning', async () => {
    const { proc, send } = await startWorklet('db303', 'DB303', (DB303Synth as unknown as { transformDB303Glue(c: string): string }).transformDB303Glue);
    const synth = Object.create(DB303Synth.prototype) as DB303Synth;
    const priv = synth as unknown as Record<string, unknown>;
    const pending: Promise<void>[] = [];
    priv.workletNode = { port: { postMessage: (m: unknown) => { pending.push(send(m)); } } };
    priv._disposed = false; priv._pendingParams = []; priv._sentParams = new Map();
    const post = async (fn: () => void) => { fn(); await Promise.all(pending.splice(0)); };
    // Cents off `want`, from the median spacing of rising zero crossings (this saw has one per period at these pitches, two below 150 Hz).
    // The shared autocorrelation estimator reads it octaves off: integer lags, and subharmonics once the note fades.
    const miss = (want: number) => {
      const L = new Float32Array(8192);
      for (let p = 0; p < 2048 + L.length; p += 128) {
        const o = stereoOutputs(1, 128); proc.process([], o);
        if (p >= 2048) L.set(o[0][0], p - 2048);
      }
      const mean = L.reduce((a, v) => a + v, 0) / L.length;
      const rises: number[] = [];
      for (let i = 1; i < L.length; i++) { const a = L[i - 1] - mean, b = L[i] - mean; if (a < 0 && b >= 0) rises.push(i - 1 + a / (a - b)); }
      const periods = rises.slice(1).map((t, k) => t - rises[k]).sort((a, b) => a - b);
      return Math.abs(cents(48000 / periods[periods.length >> 1], want));
    };
    // Open filter, no envelope sweep: a plain saw.
    // The binary boots with its delay effect mixed in: the echo of the attack would be measured as a wrong pitch.
    for (const [paramId, value] of [['cutoff', 1], ['resonance', 0], ['envMod', 0], ['decay', 1], ['delayMix', 0]] as const) await send({ type: 'setParameter', paramId, value });
    const note = async (midi: number) => { priv._currentMidiNote = midi; await send({ type: 'noteOn', note: midi, velocity: 100, slide: false }); };
    const bend = (semitones: number) => post(() => synth.setFrequency(440 * 2 ** (semitones / 12)));
    const at = (semitones: number) => miss(440 * 2 ** (semitones / 12));

    await note(69);
    expect(at(0)).toBeLessThan(15);
    await bend(5);                                   // portamento / arpeggio step
    expect(at(5)).toBeLessThan(15);
    await bend(-6.6);                                // fractional tick: nearest semitone (stated limit)
    expect(at(-7)).toBeLessThan(15);
    await bend(0);                                   // effect ends: back on the note
    expect(at(0)).toBeLessThan(15);
    await bend(12);
    expect(at(12)).toBeLessThan(15);
    // The sequencer releases the note it played, which must release the bent key.
    await send({ type: 'noteOff', note: 69 });
    expect((proc as unknown as { currentNote: number }).currentNote).toBe(-1);
    await note(69);
    expect(at(0)).toBeLessThan(15);

    // Messages the binary has no export for are ignored, not thrown.
    await expect(send({ type: 'controlChange', cc: 1, value: 64 })).resolves.toBeUndefined();
    await expect(send({ type: 'programChange', program: 1 })).resolves.toBeUndefined();
  }, 60000);
});
