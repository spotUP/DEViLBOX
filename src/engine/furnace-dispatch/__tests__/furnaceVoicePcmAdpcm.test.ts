/**
 * A stock Neo Geo song keeps its module samples as ADPCM-A / ADPCM-B codec bytes. The slicer's PCM
 * (furnaceVoicePcm) decodes them read-only, so Slice / Drum Kit reach those voices, and an edit from
 * the sample editor never writes PCM over the codec bytes.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { installFurnaceFileOpsWasm, readSong } from '@/lib/import/__tests__/furnaceFileOpsWasmHarness';
import { parseFurnaceFile } from '@lib/import/parsers/FurnaceToSong';
import { furnaceVoicePcm, moduleSampleToUserSample, moduleSampleWithEdit, YM2610_ADPCMA_RATE } from '../userSampleWav';
import type { FurnaceModuleSample } from '@/types/tracker';
import type { TrackerSong } from '@engine/TrackerReplayer';

async function load(): Promise<TrackerSong> {
  // The app's load path: the fileops WASM parse (the TS fallback maps these voices to Sampler).
  return parseFurnaceFile(readSong('furnace/misc/Inner Machinations YM2610B.fur'), 'x.fur');
}

function voice(song: TrackerSong, id: number) {
  const inst = song.instruments.find((i) => i.id === id);
  const samples = song.furnaceSamples as FurnaceModuleSample[];
  const mod = samples[inst?.furnace?.amiga?.initSample ?? -1];
  return { pcm: furnaceVoicePcm(inst?.furnace, samples), mod };
}

const peak = (d: Int16Array) => d.reduce((m, v) => Math.max(m, Math.abs(v)), 0);

beforeAll(installFurnaceFileOpsWasm);

describe('furnaceVoicePcm on a stock Neo Geo song (ADPCM module samples)', () => {
  it('decodes the ADPCM-B voice (id 2) at the sample rate, 2 frames per byte', async () => {
    const { pcm, mod } = voice(await load(), 2);
    expect(mod.depth).toBe(6);
    expect(pcm).toBeDefined();
    expect(pcm!.rate).toBe(mod.rate);
    expect(pcm!.data.length).toBe(mod.samples);
    // 2 frames per byte; Furnace pads the codec bytes to a 256-byte block (sample.cpp lengthA / lengthB).
    expect(mod.data.length).toBe(Math.ceil(pcm!.data.length / 512) * 256);
    expect(peak(pcm!.data)).toBeGreaterThan(1000);
  });

  it('decodes the ADPCM-A voice (id 13) at the fixed chip rate, 2 frames per byte', async () => {
    const { pcm, mod } = voice(await load(), 13);
    expect(mod.depth).toBe(5);
    expect(pcm).toBeDefined();
    expect(pcm!.rate).toBe(Math.round(YM2610_ADPCMA_RATE));
    expect(pcm!.data.length).toBe(mod.samples);
    // 2 frames per byte; Furnace pads the codec bytes to a 256-byte block (sample.cpp lengthA / lengthB).
    expect(mod.data.length).toBe(Math.ceil(pcm!.data.length / 512) * 256);
    expect(peak(pcm!.data)).toBeGreaterThan(1000);
  });

  it('an edit on a codec sample keeps its bytes and depth, saves only the slice marks', async () => {
    const { mod } = voice(await load(), 13);
    const user = moduleSampleToUserSample(mod)!;
    const slice = { id: 'a', startFrame: 0, endFrame: 100, startTime: 0, endTime: 0.01, confidence: 1 };
    const out = moduleSampleWithEdit(mod, { ...user, data: new Int16Array(10), slices: [slice] });
    expect(out.data).toBe(mod.data);
    expect(out.depth).toBe(5);
    expect(out.slices).toEqual([slice]);
  });
});
