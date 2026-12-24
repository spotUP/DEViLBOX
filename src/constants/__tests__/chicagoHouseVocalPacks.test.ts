/**
 * The two Chicago House Vocals packs (VOCAL-PACKS-CHICAGO): every listed file
 * is on disk as mono 16-bit 44.1 kHz, is not silent, starts and ends without a
 * jump and peaks at or under -1 dBFS; the packs are reached through the pack
 * registry the store and the sample browser use.
 */
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { SAMPLE_PACKS, getSamplePackById } from '../samplePacks';

const PACKS = [
  { id: 'chicago-house-vocals-male', name: 'Chicago House Vocals - Male' },
  { id: 'chicago-house-vocals-female', name: 'Chicago House Vocals - Female' },
];

function readWav(path: string): { rate: number; channels: number; bits: number; samples: Int16Array } {
  const b = readFileSync(path);
  expect(b.toString('latin1', 0, 4)).toBe('RIFF');
  let at = 12;
  let rate = 0, channels = 0, bits = 0;
  while (at < b.length) {
    const id = b.toString('latin1', at, at + 4);
    const size = b.readUInt32LE(at + 4);
    if (id === 'fmt ') {
      channels = b.readUInt16LE(at + 10);
      rate = b.readUInt32LE(at + 12);
      bits = b.readUInt16LE(at + 22);
    } else if (id === 'data') {
      const samples = new Int16Array(size / 2);
      for (let i = 0; i < samples.length; i++) samples[i] = b.readInt16LE(at + 8 + i * 2);
      return { rate, channels, bits, samples };
    }
    at += 8 + size + (size & 1);
  }
  throw new Error(`no data chunk: ${path}`);
}

describe.each(PACKS)('$name pack', ({ id, name }) => {
  const dir = resolve(process.cwd(), 'public/data/samples/packs', id);
  const pack = getSamplePackById(id);

  it('is in the registry as a vocals pack that states its source', () => {
    expect(pack).toBeDefined();
    expect(SAMPLE_PACKS).toContain(pack);
    expect(pack!.name).toBe(name);
    expect(pack!.categories).toEqual(['vocals']);
    expect(pack!.description).toContain('Made with Suno by the owner, cut for DEViLBOX');
    expect(pack!.sampleCount).toBe(pack!.samples.vocals.length);
    expect(pack!.sampleCount).toBeGreaterThan(40);
  });

  it('lists exactly the WAV files on disk, with phrases and chops', () => {
    const onDisk = readdirSync(dir).filter(f => f.endsWith('.wav')).sort();
    const listed = pack!.samples.vocals.map(s => s.filename).sort();
    expect(listed).toEqual(onDisk);
    expect(listed.filter(f => f.startsWith('Chop - ')).length).toBeGreaterThan(10);
    for (const s of pack!.samples.vocals) {
      expect(decodeURIComponent(s.url).endsWith(`${id}/${s.filename}`), s.url).toBe(true);
    }
  });

  it('every file is mono 16-bit 44.1 kHz, audible, click-free at both ends, peak at or under -1 dBFS', () => {
    const ceiling = Math.round(32767 * 10 ** (-1 / 20));
    for (const s of pack!.samples.vocals) {
      const w = readWav(resolve(dir, s.filename));
      expect([w.rate, w.channels, w.bits], s.filename).toEqual([44100, 1, 16]);
      let peak = 0, sum = 0;
      for (const v of w.samples) { peak = Math.max(peak, Math.abs(v)); sum += v * v; }
      const rms = Math.sqrt(sum / w.samples.length) / 32768;
      expect(peak, `${s.filename} peak`).toBeLessThanOrEqual(ceiling);
      expect(rms, `${s.filename} is silent`).toBeGreaterThan(0.003);
      expect(w.samples.length / 44100, `${s.filename} length`).toBeGreaterThan(0.2);
      // a jump at an edge is a click: both ends sit within 1 % of full scale
      expect(Math.abs(w.samples[0]), `${s.filename} start`).toBeLessThan(328);
      expect(Math.abs(w.samples[w.samples.length - 1]), `${s.filename} end`).toBeLessThan(328);
    }
  });
});
