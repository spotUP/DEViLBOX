/**
 * DB-303 accent contrast ("scream and squelch").
 *
 * Owner report: with the settings of a real TB-303 playing Turkish Bazar, the
 * DB-303 screamed and squelched far less than the real unit.
 *
 * Measured with the saved settings (Emmanuel Top - Turkish Bazar.dbi), note 36,
 * engine output before any Web Audio node:
 *   plain note (velocity 80)     peak 0.727
 *   accented note (velocity 127) peak 2.786  (+11.7 dB over the plain note)
 * The engine was never the problem. DB303Synth put a DynamicsCompressorNode
 * (threshold -3 dB, ratio 12:1) between the engine and its output, which
 * reduced that 11.7 dB to about 1.5 dB. The reference player has no dynamics
 * stage at all.
 *
 * Test 1 fails on the old code (the compressor is created) and passes now.
 * Test 2 locks the engine contrast, so a later engine or mapping change that
 * flattens accents is caught too.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { TB303Config } from '@typedefs/instrument';

const fakeNode = () => ({ gain: { value: 1 }, connect: vi.fn(), disconnect: vi.fn() });
const fakeContext = {
  sampleRate: 48000,
  createGain: vi.fn(fakeNode),
  createDynamicsCompressor: vi.fn(() => {
    const param = () => ({ value: 0 });
    return { ...fakeNode(), threshold: param(), knee: param(), ratio: param(), attack: param(), release: param() };
  }),
};

vi.mock('@/utils/audio-context', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/audio-context')>()),
  getDevilboxAudioContext: () => fakeContext,
}));

import { DB303Synth, DB303_HEADROOM_GAIN } from '../db303/DB303Synth';
import { startWorklet, stereoOutputs } from './workletHarness';

const DBI = resolve(__dirname, '../../../public/data/songs/behringer-td-3/Emmanuel Top - Turkish Bazar.dbi');

function findTb303(value: unknown): TB303Config | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const record = value as Record<string, unknown>;
  if (record.tb303 && typeof record.tb303 === 'object') return record.tb303 as TB303Config;
  for (const child of Object.values(record)) {
    const found = findTb303(child);
    if (found) return found;
  }
  return undefined;
}

describe('DB-303 accent contrast', () => {
  it('puts no compressor between the engine and the instrument output', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    new DB303Synth();
    expect(fakeContext.createDynamicsCompressor).not.toHaveBeenCalled();
    // A fixed gain only: every level keeps its distance to every other level.
    expect(DB303_HEADROOM_GAIN).toBe(0.5);
  });

  it('accented notes leave the engine at least 9 dB above plain notes with the Turkish Bazar settings', async () => {
    const tb303 = findTb303(JSON.parse(readFileSync(DBI, 'utf8')));
    expect(tb303).toBeDefined();

    const { proc, send } = await startWorklet('db303', 'DB303', (DB303Synth as unknown as {
      transformDB303Glue: (code: string) => string;
    }).transformDB303Glue);

    const synth = Object.create(DB303Synth.prototype) as DB303Synth;
    const pending: Promise<void>[] = [];
    Object.assign(synth as unknown as Record<string, unknown>, {
      workletNode: { port: { postMessage: (message: unknown) => { pending.push(send(message)); } } },
      _disposed: false,
      _pendingParams: [],
      _sentParams: new Map<string, number>(),
    });
    synth.applyConfig(tb303 as TB303Config);
    await Promise.all(pending);

    const peakOfNote = async (velocity: number): Promise<number> => {
      await send({ type: 'noteOn', note: 36, velocity, slide: false });
      let peak = 0;
      for (let block = 0; block < 150; block++) {   // 150 * 128 frames = 400 ms at 48 kHz
        const outputs = stereoOutputs(1, 128);
        proc.process([], outputs);
        for (const sample of outputs[0][0]) peak = Math.max(peak, Math.abs(sample));
      }
      await send({ type: 'noteOff', note: 36 });
      for (let block = 0; block < 400; block++) proc.process([], stereoOutputs(1, 128));
      return peak;
    };

    const plain = await peakOfNote(80);
    const accented = await peakOfNote(127);
    const contrastDb = 20 * Math.log10(accented / plain);
    // Measured: plain 0.727, accented 2.79 to 3.14 (state of the note before), contrast 11.7 to 12.7 dB.
    expect(plain).toBeGreaterThan(0.4);
    expect(contrastDb).toBeGreaterThan(9);
  });
});
