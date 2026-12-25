/** Owner 2026-12-25: "download on demand list all" for the SoundTracker sample disks. No network: fetch and caches are fakes. */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SAMPLE_PACKS, ST01_PACK, ST02_PACK } from '@constants/samplePacks';
import { ST_DISK_BASE_URL, buildStDiskPacks, type StDiskIndex } from '@constants/stDiskPacks';
import { runPrefetchIfNeeded } from '@/lib/SamplePackPrefetcher';
import { parseIFF8SVX } from '../IFF8SVXParser';
import { ST_DISK_RATE, amigaSampleToWav, fetchPackSample, packSampleInstrumentUrl } from '../stDiskSamples';

const publicDir = resolve(import.meta.dirname, '../../../../public');
const index = JSON.parse(readFileSync(resolve(publicDir, 'data/samples/packs/st-disks.json'), 'utf8')) as StDiskIndex;
const URL_A = `${ST_DISK_BASE_URL}ST-03%2Fa`;
const RAW = Int8Array.from([0, 127, -128, 5]);

const wavRate = (wav: ArrayBuffer): number => new DataView(wav).getUint32(24, true);
const wavPcm = (wav: ArrayBuffer): number[] => Array.from(new Int16Array(wav.slice(44)));

/** An 8SVX file: VHDR with the given rate, octaves and compression, then BODY. */
function svx(rate: number, octaves: number, compression: number, body: number[]): ArrayBuffer {
  const out = new DataView(new ArrayBuffer(48 + body.length));
  const tag = (at: number, text: string): void => { for (let i = 0; i < 4; i++) out.setUint8(at + i, text.charCodeAt(i)); };
  tag(0, 'FORM'); out.setUint32(4, 40 + body.length); tag(8, '8SVX');
  tag(12, 'VHDR'); out.setUint32(16, 20);
  out.setUint16(32, rate); out.setUint8(34, octaves); out.setUint8(35, compression); out.setUint32(36, 0x10000);
  tag(40, 'BODY'); out.setUint32(44, body.length);
  body.forEach((v, i) => out.setInt8(48 + i, v));
  return out.buffer as ArrayBuffer;
}

const fetchMock = vi.fn<(url: string) => Promise<Response>>();
let stored: Map<string, Response>;

beforeEach(() => {
  stored = new Map();
  localStorage.clear();
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => new Response(RAW.slice().buffer));
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('caches', {
    open: async () => ({
      match: async (url: string) => stored.get(url)?.clone(),
      put: async (url: string, response: Response) => { stored.set(url, response); },
    }),
  });
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('the list of sample disks', () => {
  it('holds all 115 disks and every file with sound', () => {
    const packs = buildStDiskPacks(index);
    expect(packs).toHaveLength(115);
    expect(packs[0].name).toBe('ST-01');
    expect(packs.at(-1)!.name).toBe('ST-B6');
    expect(Object.values(index).flat()).toHaveLength(10555);
    // Without the empty ST-75/snare.ambient and the icon ST-76/phil-clock.info.
    expect(packs.reduce((sum, p) => sum + p.sampleCount, 0)).toBe(10553);
    const urls = packs.flatMap((p) => p.samples.other.map((s) => s.url));
    expect(new Set(urls).size).toBe(urls.length);
    expect(urls).toContain(`${ST_DISK_BASE_URL}ST-42%2Fbasdrum%2Bvoice`);
  });

  it('has every sample of ST-01 and ST-02 among the shipped files, at a url that exists', () => {
    for (const [disk, pack] of [['ST-01', ST01_PACK], ['ST-02', ST02_PACK]] as const) {
      const samples = Object.values(pack.samples).flat();
      expect(samples.map((s) => s.name).sort()).toEqual(index[disk].map(([name]) => name).sort());
      expect(samples).toHaveLength(pack.sampleCount);
      for (const s of samples) expect(existsSync(resolve(publicDir, decodeURIComponent(s.url).replace(/^\//, ''))), s.url).toBe(true);
    }
  });

  it('is skipped by the prefetcher', async () => {
    await runPrefetchIfNeeded(() => {});
    const urls = fetchMock.mock.calls.map(([url]) => url);
    expect(urls.length).toBeGreaterThan(0);
    expect(urls.filter((url) => url.includes('archive.org') || url.includes('/st-0'))).toEqual([]);
    expect(SAMPLE_PACKS.filter((p) => p.onDemand).map((p) => p.id)).toEqual(['st-01', 'st-02']);
  });
});

describe('decoding an Amiga sample', () => {
  it('reads a headerless file as signed 8-bit at the rate of the shipped disks', () => {
    const wav = amigaSampleToWav(RAW.slice().buffer);
    expect(wavPcm(wav)).toEqual([0, 32512, -32768, 1280]);
    const shipped = readFileSync(resolve(publicDir, 'data/samples/packs/st-01/BassDrum1.wav'));
    expect(shipped.readUInt32LE(24)).toBe(ST_DISK_RATE);
    expect(wavRate(wav)).toBe(ST_DISK_RATE);
  });

  it('plays 8SVX at the same rate as a headerless file, as a tracker does, and keeps the first octave only', () => {
    const wav = amigaSampleToWav(svx(8363, 2, 0, [1, 2, 3, 4, 5, 6]));
    expect(wavRate(wav)).toBe(ST_DISK_RATE);
    expect(wavPcm(wav)).toEqual([256, 512]);
  });

  it('unpacks Fibonacci-delta as the 8SVX standard says: pad byte, start value, then the delta codes', () => {
    // Codes 9, 15, 0, 8 from 10: +1, +21, -34, 0.
    expect(Array.from(parseIFF8SVX(svx(8000, 1, 1, [0, 10, 0x9f - 256, 0x08])).pcm)).toEqual([11, 32, -2, -2]);
  });
});

describe('fetching a disk sample', () => {
  it('downloads once, then plays from the browser cache without internet', async () => {
    const [first, second] = await Promise.all([fetchPackSample(URL_A), fetchPackSample(URL_A)]);
    expect(first).not.toBe(second);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fetchMock.mockRejectedValue(new TypeError('offline'));
    expect(wavPcm(await fetchPackSample(URL_A))).toEqual(wavPcm(first));
  });

  it('rejects and stores nothing when the download fails, and works on the next try', async () => {
    fetchMock.mockResolvedValueOnce(new Response('gone', { status: 503 }));
    await expect(fetchPackSample(URL_A)).rejects.toThrow('503');
    expect(stored.size).toBe(0);
    await expect(fetchPackSample(URL_A)).resolves.toBeInstanceOf(ArrayBuffer);
  });

  it('gives an instrument the sound itself, and a shipped sample its own url', async () => {
    expect(await packSampleInstrumentUrl(URL_A)).toMatch(/^data:audio\/wav;base64,UklGR/);
    expect(await packSampleInstrumentUrl('data/samples/packs/st-01/Alien.wav')).toBe('data/samples/packs/st-01/Alien.wav');
  });
});
