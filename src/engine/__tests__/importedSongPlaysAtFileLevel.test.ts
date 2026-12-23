/**
 * "The song plays super distorted" (owner, 2026-12-23, invisibility.dbm). DigiBooster Pro and Digital
 * Symphony songs carried no libopenmptFileData, so the app rebuilt them from the grid at the pre-amp
 * meant for DEViLBOX's own songs: peak 14 where the file peaks at 0.83. The song now plays from the
 * file's bytes, edits and reloads included, and a song read from any other file that is still built
 * (Drum Traker) keeps an imported module's level.
 */
import { describe, it, expect, vi, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TrackerSong } from '@engine/TrackerReplayer';
import { EMPTY_CELL } from '@/types/tracker';
import { noteToMidi, xmNoteToToneJS } from '@/lib/xmConversions';
import { noteToPeriod } from '@/lib/amiga/periodNotes';
import { decodeWavBytes } from '@/bridge/analysis/SampleSpectrum';
import * as bridge from '@engine/libopenmpt/OpenMPTEditBridge';
import { adoptOpenMPTModule } from '@lib/import/wasm/OpenMPTConverter';
import * as osl from '@lib/import/wasm/OpenMPTSoundlib';
import { ROOT, SR, installSoundlib, renderModule, type Rendered } from './importedLevelHarness';

const SONGS = join(ROOT, 'public/data/songs');
const file = (path: string) => new Uint8Array(readFileSync(join(SONGS, path)));

beforeAll(async () => {
  const realFetch = globalThis.fetch;
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const m = /dtl\/(Dtl\.(?:js|wasm))$/.exec(String(url));
    return m ? new Response(readFileSync(join(ROOT, 'public/dtl', m[1])), { status: 200 }) : realFetch(url, init);
  });
  installSoundlib();
  await import('@engine/registry/builtin'); // the Sampler's normalization offset
});

const FILES = {
  'DigiBooster Pro': {
    path: 'digibooster-pro/invisibility.dbm',
    parse: async (b: Uint8Array) => (await import('@lib/import/formats/DigiBoosterProParser')).parseDigiBoosterProFile(b, 'invisibility.dbm')!,
  },
  'Digital Symphony': {
    path: 'digital-symphony/drwho_final4.dsym',
    parse: async (b: Uint8Array) => (await import('@lib/import/formats/DigitalSymphonyParser')).parseDigitalSymphonyFile(b, 'drwho_final4.dsym')!,
  },
} as const;
type Name = keyof typeof FILES;
const NAMES = Object.keys(FILES) as Name[];

/** The bytes TrackerReplayer hands libopenmpt: the song's own, else the module it builds (Phase 5.4). */
const playedBytes = async (song: TrackerSong) => song.libopenmptFileData ?? (await bridge.createModuleForSong(song, () => false))!;

/** Median level difference in dB over 100 ms windows. */
function levelDifference(a: Rendered, b: Rendered): number {
  const w = SR / 10;
  const levels = (r: Rendered) => [r.left, r.right].flatMap((s) => Array.from({ length: Math.floor(s.length / w) }, (_, i) => {
    let sum = 0;
    for (let k = i * w; k < (i + 1) * w; k++) sum += s[k] ** 2;
    return Math.sqrt(sum / w);
  }));
  const [la, lb] = [levels(a), levels(b)];
  const d = la.flatMap((x, i) => (x > 1e-3 && lb[i] !== undefined ? [Math.abs(20 * Math.log10((lb[i] + 1e-6) / x))] : [])).sort((x, y) => x - y);
  return d[d.length >> 1];
}

/** Best normalized correlation of the sample, resampled to play at `rate`, with the render's start. */
function matchesRate(out: Float32Array, pcm: Float32Array, rate: number): number {
  const n = Math.min(4800, Math.floor((pcm.length - 2) * SR / rate));
  let best = 0;
  for (let lag = 0; lag < 200; lag++) {
    let xy = 0, xx = 0, yy = 0;
    for (let i = 0; i < n; i++) {
      const p = i * rate / SR, k = Math.floor(p);
      const y = pcm[k] + (pcm[k + 1] - pcm[k]) * (p - k), x = out[i + lag];
      xy += x * y; xx += x * x; yy += y * y;
    }
    best = Math.max(best, Math.abs(xy) / Math.sqrt(xx * yy + 1e-12));
  }
  return best;
}

describe('a song read from a file plays at the file\'s level', () => {
  it.each(NAMES)('%s: the app plays what the file itself renders', async (name) => {
    const raw = file(FILES[name].path);
    const song = await FILES[name].parse(raw);
    const [want, got] = [(await renderModule(raw, 30))!, (await renderModule(await playedBytes(song), 30))!];
    expect(got.peak).toBeCloseTo(want.peak, 3);
    expect(got.rms).toBeCloseTo(want.rms, 4);
  }, 120000);

  it('ProTracker 3.6 with our own parser plays the file, not a rebuild', async () => {
    const mod = file('mod/libpt4-dyn_loop.mod');
    // FORM / MODL, INFO (the first chunk's size counts "MODL"), PTDT: Load_pt36.cpp.
    const pt36 = new Uint8Array(12 + 72 + 8 + mod.length);
    const v = new DataView(pt36.buffer);
    const tag = (at: number, t: string) => pt36.set([...t].map((c) => c.charCodeAt(0)), at);
    tag(0, 'FORM'); v.setUint32(4, pt36.length - 8); tag(8, 'MODL');
    tag(12, 'INFO'); v.setUint32(16, 76); v.setUint16(20 + 40, 125); v.setUint16(20 + 42, 0x100);
    tag(84, 'PTDT'); v.setUint32(88, 8 + mod.length); pt36.set(mod, 92);
    const { tryRouteFormat } = await import('@lib/import/parsers/AmigaFormatParsers');
    const song = (await tryRouteFormat(pt36.buffer, 'song.pt36', 'song.pt36', { pt36: 'native' } as never, 0))!;
    expect(song.patterns[0].importMetadata?.sourceFormat).toBe('PT36');
    const [want, got] = [(await renderModule(pt36, 10))!, (await renderModule(await playedBytes(song), 10))!];
    expect(want.peak).toBeGreaterThan(0.01);
    expect(got.peak).toBeCloseTo(want.peak, 3);
    expect(await adoptOpenMPTModule(song)).toBe(true);
  }, 60000);

  it('Drum Traker, which libopenmpt cannot load, is built without clipping', async () => {
    const { parseDtlFile } = await import('@/lib/import/formats/DtlParser');
    for (const f of ['basic snare beat.dtl', 'bass beat.dtl']) {
      const song = await parseDtlFile(file(`ad-lib/Drum Traker/Larry Tipton/${f}`), f, file('ad-lib/Drum Traker/Larry Tipton/db.lib'));
      const got = (await renderModule(await playedBytes(song as TrackerSong), 30))!;
      expect(got.peak).toBeGreaterThan(0.05);
      expect(got.peak).toBeLessThan(1);
    }
  }, 120000);
});

describe('edits reach the file\'s own module', () => {
  it.each(NAMES)('%s: writing every grid cell back leaves the module and its level alone', async (name) => {
    const raw = file(FILES[name].path);
    const song = await FILES[name].parse(raw);
    expect(await adoptOpenMPTModule(song)).toBe(true);
    const before = [];
    for (let p = 0; p < song.patterns.length; p++) before.push(await osl.getPatternData(p));
    for (let p = 0; p < song.patterns.length; p++) await bridge.syncFullPattern(p, song.patterns[p].channels);
    const saved = (await bridge.serialize())!;
    let notes = 0;
    for (let p = 0; p < before.length; p++) {
      const after = await osl.getPatternData(p);
      before[p].forEach((row, r) => row.forEach((b, c) => {
        if (after[r][c].note !== b.note || after[r][c].instrument !== b.instrument) notes++;
      }));
    }
    const [want, got] = [(await renderModule(raw, 60))!, (await renderModule(saved, 60))!];
    expect(notes).toBe(0);
    expect(levelDifference(want, got)).toBeLessThan(1.5);
  }, 240000);

  it.each(NAMES)('%s: a typed note plays the pitch the grid names', async (name) => {
    const song = await FILES[name].parse(file(FILES[name].path));
    expect(await adoptOpenMPTModule(song)).toBe(true);
    const inst = song.instruments.find((i) => (decodeWavBytes(new Uint8Array(i.sample?.audioBuffer ?? new ArrayBuffer(0)))?.pcm.length ?? 0) > 6000)!;
    const { pcm } = decodeWavBytes(new Uint8Array(inst.sample!.audioBuffer!))!;
    const p = song.songPositions[0];
    const blank = song.patterns[p].channels.map((c) => ({ rows: c.rows.map(() => ({ ...EMPTY_CELL })) }));
    // Digital Symphony: 8287 Hz at period 428. DigiBooster Pro: the sample's rate at its base note, as on a key.
    const rateOf = (note: number) => name === 'Digital Symphony' ? 8287 * 428 / noteToPeriod(note) : inst.sample!.sampleRate! * 2 ** ((noteToMidi(xmNoteToToneJS(note)!) - noteToMidi(inst.sample!.baseNote ?? 'C4')) / 12);
    const base = name === 'Digital Symphony' ? 25 : 49;
    for (const note of [base, base - 5]) {
      blank[0].rows[0] = { ...EMPTY_CELL, note, instrument: inst.id };
      await bridge.syncFullPattern(p, blank);
      const r = (await renderModule((await bridge.serialize())!, 0.3))!;
      const mono = r.left.map((x, i) => x + r.right[i]);
      const [right, ...wrong] = [note, note - 1, note + 1, note - 12, note + 12].map((n) => matchesRate(mono, pcm, rateOf(n)));
      expect(right).toBeGreaterThan(0.9);
      expect(right).toBeGreaterThan(Math.max(...wrong));
    }
  }, 120000);

  it.each(NAMES)('%s: a MOD export does not take its restart position from the other file\'s bytes', async (name) => {
    const { exportSongToMOD } = await import('@lib/export/modExport');
    const song = await FILES[name].parse(file(FILES[name].path));
    const mod = new Uint8Array(await (await exportSongToMOD(song)).blob.arrayBuffer());
    expect(mod[951]).toBe(127);
  });

  it.each([['DBM', 'DigiBooster Pro'], ['DigitalSymphony', 'Digital Symphony']] as const)('%s: a saved song adopts its bytes again after a reload', async (format, name) => {
    const song = await FILES[name].parse(file(FILES[name].path));
    // liveSongFormat names the song by its patterns' sourceFormat.
    expect(await adoptOpenMPTModule({ format, libopenmptFileData: song.libopenmptFileData!.slice(0), patterns: song.patterns } as never)).toBe(true);
  });
});
