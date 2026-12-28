/**
 * The chip voices of "Duty Cycle" (Tutor, Vera, Mia, Abel) say their lines: each line instrument of the song file is
 * played through the real chip worklet and the shipped WASM, with no speech ROM loaded, as in the shipped app. A line
 * must sound and must be over before the next two-bar slot starts. A file of its own: the chip rig installs a
 * worklet clock, and the speech sequencer of the chips runs on timers, which are stepped here with the audio blocks.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
// The chip classes ask for the app's audio context when they are created; the rig's clock stands in for it.
vi.mock('@/utils/audio-context', () => ({
  getDevilboxAudioContext: () => ({
    get currentTime() { return (globalThis as unknown as { __workletClock: number }).__workletClock; },
    createGain: () => ({ connect: () => {}, gain: { value: 1 } }),
  }),
}));
import { decompressProject } from '@/lib/projectCompression';
import { startWorklet, stereoOutputs } from '@/engine/__tests__/workletHarness';
import { RATE, mockChipStart, rms } from '@engine/mame/__tests__/chipPresetRender';
import { applyChipParameters } from '@engine/registry/sdk/mame';
import { VotraxSynth } from '@engine/votrax/VotraxSynth';
import { SP0250Synth } from '@engine/sp0250/SP0250Synth';
import { MEA8000Synth } from '@engine/mea8000/MEA8000Synth';
import { TMS5220Synth } from '@engine/tms5220/TMS5220Synth';
import type { InstrumentConfig } from '@typedefs/instrument';

const CHIPS: Record<string, [string, new () => object]> = {
  MAMEVotrax: ['Votrax', VotraxSynth], MAMESP0250: ['SP0250', SP0250Synth], MAMEMEA8000: ['MEA8000', MEA8000Synth], MAMETMS5220: ['TMS5220', TMS5220Synth],
};
const bytes = readFileSync(join(process.cwd(), 'public/data/songs/devilbox/Duty Cycle.dbx'));
const saved = JSON.parse(decompressProject(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer)) as { bpm: number; instruments: InstrumentConfig[] };
const lines = saved.instruments.filter((i) => i.synthType in CHIPS);
mockChipStart();
const clock = globalThis as unknown as { __workletClock: number };
/** A slot is two bars; a line is keyed for 28 sixteenths of it (tools/build-electro-song.ts). */
const SLOT = 32 * 60 / saved.bpm / 4, KEYED = 28 * 60 / saved.bpm / 4;

type ChipSynth = Parameters<typeof applyChipParameters>[0] & { triggerAttack(note: string, time: number, velocity: number): void; releaseNote(note: string, time: number): void };

async function said(instrument: InstrumentConfig, seconds: number, textAsTheEditorSendsIt = false): Promise<Float32Array> {
  const [stem, Synth] = CHIPS[instrument.synthType];
  clock.__workletClock = 0;
  const { proc, send } = await startWorklet('mame', stem, (js) => js.replaceAll('import.meta.url', '"file:///chip.js"'), stem, true);
  const synth = Object.assign(new Synth(), { _isReady: true, romLoaded: true, workletNode: { port: { postMessage: (m: unknown) => { void send(m); } } } }) as unknown as ChipSynth;
  applyChipParameters(synth, instrument);
  // The loader (applyChipParameters) sends numbers only. The editor sends the text with setTextParam when it is typed.
  const text = instrument.parameters?.speechText;
  if (textAsTheEditorSendsIt && typeof text === 'string') (synth as unknown as { setTextParam(key: string, value: string): void }).setTextParam('speechText', text);
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  const blocks = Math.round(seconds * RATE / 128), off = Math.round(KEYED * RATE / 128);
  const left = new Float32Array(blocks * 128);
  let stepped = 0;
  for (let b = 0; b < blocks; b++) {
    if (b === 0) synth.triggerAttack('C-4', 0, 1);
    if (b === off) synth.releaseNote('C-4', clock.__workletClock);
    const out = stereoOutputs(1);
    proc.process([], out);
    left.set(out[0][0], b * 128);
    clock.__workletClock += 128 / RATE;
    // The speech sequencer steps its phonemes with setTimeout: its time follows the rendered audio.
    // Awaited, so the promises between a timer and the chip (text to phonemes, messages to the worklet) settle too.
    const due = Math.floor(clock.__workletClock * 1000);
    await vi.advanceTimersByTimeAsync(due - stepped);
    stepped = due;
  }
  vi.useRealTimers();
  return left;
}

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
