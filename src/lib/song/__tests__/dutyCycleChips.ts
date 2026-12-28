/**
 * The chip lines of "Duty Cycle", each played through the real chip worklet and the shipped WASM as its song plays it.
 * The test file that imports this mocks `@/utils/audio-context`: the chip classes ask for the app's context when created.
 */
import { vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { decompressProject } from '@/lib/projectCompression';
import { startWorklet, stereoOutputs } from '@/engine/__tests__/workletHarness';
import { RATE, mockChipStart } from '@engine/mame/__tests__/chipPresetRender';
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
export const saved = JSON.parse(decompressProject(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer)) as { bpm: number; instruments: InstrumentConfig[] };
export const lines = saved.instruments.filter((i) => i.synthType in CHIPS);
mockChipStart();
const clock = globalThis as unknown as { __workletClock: number };
/** A slot is two bars; a line is keyed for 28 sixteenths of it (tools/build-electro-song.ts). */
export const SLOT = 32 * 60 / saved.bpm / 4, KEYED = 28 * 60 / saved.bpm / 4;

type ChipSynth = Parameters<typeof applyChipParameters>[0] & { triggerAttack(note: string, time: number, velocity: number): void; releaseNote(note: string, time: number): void };

export async function said(instrument: InstrumentConfig, seconds: number, textAsTheEditorSendsIt = false): Promise<Float32Array> {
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
