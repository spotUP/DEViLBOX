/**
 * The chip voices of "Duty Cycle" (Tutor, Vera, Mia, Abel) say their lines: each line instrument of the song file is
 * played through the real chip worklet and the shipped WASM, with no speech ROM loaded, as in the shipped app. A line
 * must sound and must be over before the next two-bar slot starts. A file of its own: the chip rig installs a
 * worklet clock, and the speech sequencer of the chips runs on timers, which are stepped here with the audio blocks.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
// The chip classes ask for the app's audio context when they are created; the rig's clock stands in for it.
vi.mock('@/utils/audio-context', () => ({
  getDevilboxAudioContext: () => ({
    get currentTime() { return (globalThis as unknown as { __workletClock: number }).__workletClock; },
    createGain: () => ({ connect: () => {}, gain: { value: 1 } }),
  }),
}));
import { lines, said, SLOT } from './dutyCycleChips';
import { RATE, rms } from '@engine/mame/__tests__/chipPresetRender';
import type { InstrumentConfig } from '@typedefs/instrument';

describe('Duty Cycle.dbx chip voices', () => {
  afterEach(() => vi.useRealTimers());

  it('has the nine chip lines the song plays', () => {
    expect(lines.map((i) => i.synthType).sort()).toEqual(['MAMEMEA8000', 'MAMEMEA8000', 'MAMESP0250', 'MAMESP0250', 'MAMETMS5220', 'MAMETMS5220', 'MAMEVotrax', 'MAMEVotrax', 'MAMEVotrax']);
  });

  it.each(lines.map((i) => [i.name, i] as const))('%s sounds and ends inside its slot', async (_name, instrument) => {
    const heard = await said(instrument, SLOT + 1);
    const window = RATE / 20;
    const levels = Array.from({ length: Math.floor(heard.length / window) }, (_, n) => rms(heard.subarray(n * window, (n + 1) * window)));
    const top = Math.max(...levels);
    const loud = levels.map((v) => v > top / 10);
    const end = (loud.lastIndexOf(true) + 1) / 20;
    console.log(`${instrument.name}: ${(20 * Math.log10(rms(heard.subarray(0, Math.round(end * RATE))) + 1e-12)).toFixed(1)} dBFS RMS while it sounds, ${loud.filter(Boolean).length * 50} ms of sound, ends at ${end.toFixed(2)} s of a ${SLOT.toFixed(2)} s slot`);
    expect(top, 'the line makes sound').toBeGreaterThan(0.003);
    // A held beep has no gaps and no shape: speech of several words is longer than a third of a second.
    expect(loud.filter(Boolean).length, 'more than a blip').toBeGreaterThan(6);
    expect(end, 'over before the next line').toBeLessThan(SLOT);
  }, 120000);

  /** Seconds until the line has ended. */
  const length = async (instrument: InstrumentConfig, withText: boolean): Promise<number> => {
    const heard = await said(instrument, SLOT + 1, withText);
    const window = RATE / 20;
    const levels = Array.from({ length: Math.floor(heard.length / window) }, (_, n) => rms(heard.subarray(n * window, (n + 1) * window)));
    const top = Math.max(...levels);
    return (levels.map((v) => v > top / 10).lastIndexOf(true) + 1) / 20;
  };

  it.each(lines.map((i) => [i.name, i] as const))('%s fits its slot once the chip has its words', async (_name, instrument) => {
    const end = await length(instrument, true);
    console.log(`${instrument.name}: with its text sent, ends at ${end.toFixed(2)} s of a ${SLOT.toFixed(2)} s slot`);
    expect(end).toBeGreaterThan(0.3);
    expect(end, 'over before the next line').toBeLessThan(SLOT);
  }, 120000);

  // A loaded song once handed a chip numbers only, so three different sentences lasted exactly as long as each other.
  it('a loaded chip line says its own words, not the default text', async () => {
    const vera = lines.filter((i) => i.synthType === 'MAMEVotrax');
    const ends: number[] = [];
    for (const line of vera) ends.push(await length(line, false)); // one at a time: they share the clock
    expect(new Set(ends).size).toBeGreaterThan(1);
  }, 120000);
});
