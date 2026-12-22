/**
 * The TD-3 songs and sound files made from the acidmachine.de sheets (tools/build-acidmachine-303.ts) against the
 * sheets themselves: each file goes through the file browser's companion search and the real song load, then through
 * both saves (.dbx, native .seq + .dbi) and back.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

vi.mock('@/engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: () => () => Promise.resolve() });
  return { getToneEngine: () => engine };
});
vi.mock('@/stores/useNotificationStore', () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock('@stores/useInstrumentTypeStore', () => ({
  useInstrumentTypeStore: { getState: () => ({ resetClassified: () => {}, classifyInstruments: () => {} }) },
}));
vi.mock('@/lib/songdb', () => ({ computeSongDBHash: () => '', lookupSongDB: async () => null }));

import { loadSongFile } from '@/lib/song/songBranches';
import { liveMetadataWithAutoDetails } from '@/lib/song/songAutoInfo';
import { exportNativeSong } from '@/lib/export/nativeExportRouter';
import { dbiSongInfo, instrumentToDbiJson, songDbxBytes, type InstrumentExport } from '@/lib/export/exporters';
import { gatherCompanions, resetCompanionIndexCache } from '@/lib/import/companionFetch';
import { createDefaultTB303Instrument } from '@/lib/instrumentFactory';
import { TB303_PRESETS, matchTB303Preset } from '@/constants/tb303Presets';
import { xmNoteToString } from '@/lib/xmConversions';
import { cellHasTd3Flag } from '@engine/td3Step';
import { useTrackerStore } from '@/stores/useTrackerStore';
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import { useTransportStore } from '@/stores/useTransportStore';
import { useProjectStore } from '@/stores/useProjectStore';

interface Entry {
  url: string; use: 'song' | 'sound' | 'info' | 'keep' | 'open'; preset?: string; file: string | null; author: string; title: string; bpm: number;
  knobs: { waveform: number; cutoff: number; resonance: number; envMod: number; decay: number; accent: number };
  parts: { slot: string; date: string; note: string; steps: string }[];
}
const PUBLIC = resolve(__dirname, '../../../../public');
const DIR = resolve(PUBLIC, 'data/songs/behringer-td-3');
const SHEETS = JSON.parse(readFileSync(resolve(__dirname, '../../../../tools/acidmachine-303-patterns.json'), 'utf8')) as Entry[];
const WRITTEN = SHEETS.filter((e) => ['song', 'sound', 'info'].includes(e.use));
const tick = () => new Promise((res) => setTimeout(res, 0)); // loadInstruments writes in a microtask

async function openFromBrowser(base: string): Promise<void> {
  const bytes = new Uint8Array(readFileSync(resolve(DIR, `${base}.seq`)));
  const companionFiles = await gatherCompanions(`${base}.seq`, 'songs/behringer-td-3/', bytes.slice().buffer);
  expect([...companionFiles.keys()]).toEqual([`${base}.dbi`]);
  expect((await loadSongFile(new File([bytes], `${base}.seq`), { replacePatterns: true, companionFiles })).success).toBe(true);
  await tick();
}

/** What the person sees and hears of the loaded song. */
function live() {
  const { name, author, description } = liveMetadataWithAutoDetails();
  const [inst] = useInstrumentStore.getState().instruments;
  return {
    name, author, description, bpm: useTransportStore.getState().bpm, tb303: inst.tb303, effects: inst.effects,
    patterns: useTrackerStore.getState().patterns.map((p) => p.channels[0].rows.slice(0, p.length).map((c) =>
      (c.note ? xmNoteToString(c.note) + (cellHasTd3Flag(c, 1) ? 'A' : '') + (cellHasTd3Flag(c, 2) ? 'S' : '') : '')).join(' ')),
  };
}

/** Sheet step in tracker words: no mark = octave 2, D = 1, U = 3; the C2 key is the C above. */
function sheetStep(cell: string): string {
  const [, key, second, mark, flags = ''] = /^(.#?)(2?)([UD]?)(?:\/(A?S?))?:1$/.exec(cell)!;
  const octave = (mark === 'U' ? 3 : mark === 'D' ? 1 : 2) + (second ? 1 : 0);
  return `${key.length === 1 ? `${key}-` : key}${octave}${flags}`;
}

beforeAll(() => {
  // Serve public/ from disk at its web path; the server API is down.
  vi.stubGlobal('fetch', async (input: string | URL) => {
    const url = decodeURIComponent(String(input));
    const local = resolve(PUBLIC, url.replace(/^\/+/, ''));
    return url.startsWith('/data/') && existsSync(local) ? new Response(readFileSync(local)) : new Response('not found', { status: 404 });
  });
  resetCompanionIndexCache();
});
afterAll(() => { vi.unstubAllGlobals(); resetCompanionIndexCache(); });

describe('acidmachine.de TD-3 songs', () => {
  it('covers every sheet and writes no file for an unproven one', () => {
    expect(Object.fromEntries(['song', 'sound', 'info', 'keep', 'open'].map((u) => [u, SHEETS.filter((e) => e.use === u).length])))
      .toEqual({ song: 5, sound: 3, info: 4, keep: 1, open: 2 });
    const names = readdirSync(DIR);
    for (const e of SHEETS.filter((s) => s.use === 'open')) expect(names.filter((n) => n.includes(e.title)), e.title).toEqual([]);
  });

  it.each(WRITTEN.map((e) => [e.file!, e] as const))('%s', async (base, e) => {
    await openFromBrowser(base);
    const first = live();

    expect([first.name, first.author, first.bpm]).toEqual([e.title, e.author, e.bpm]);
    expect(first.description).toContain(e.url);
    for (const p of e.parts) for (const text of [p.note, p.date, p.slot]) expect(first.description).toContain(text);

    const fallback = createDefaultTB303Instrument().tb303!;
    const tb = first.tb303!;
    if (e.preset) {
      // The owner's tuned knobs win over the sheet and the default sound.
      const preset = TB303_PRESETS.find((p) => p.name === e.preset)!;
      expect(tb).toMatchObject(preset.tb303!);
      expect(matchTB303Preset(tb)).toBe(e.preset);
      expect(first.effects).toEqual(preset.effects);
    } else if (e.use === 'info') {
      expect(first.tb303).toEqual(fallback);
      const dbi = JSON.parse(readFileSync(resolve(DIR, `${base}.dbi`), 'utf8')) as InstrumentExport;
      expect(dbi.instrument).toEqual({ ...createDefaultTB303Instrument(), id: 1 });
    } else {
      expect(tb.oscillator.type).toBe(e.knobs.waveform === 1 ? 'square' : 'sawtooth');
      expect(tb.oscillator.waveformBlend).toBe(e.knobs.waveform === 1 ? 1 : 0);
      const drawn = [tb.filter.cutoff, tb.filter.resonance, tb.filterEnvelope.envMod, tb.filterEnvelope.decay, tb.accent.amount].map((v) => v * 10 + 1);
      expect(drawn).toEqual([e.knobs.cutoff, e.knobs.resonance, e.knobs.envMod, e.knobs.decay, e.knobs.accent]);
      expect(tb.devilFish!.normalDecay).toBe(tb.filterEnvelope.decay);
      // Everything the sheet does not give stays the default instrument's.
      expect({ ...tb, oscillator: fallback.oscillator, filter: fallback.filter, filterEnvelope: fallback.filterEnvelope, accent: fallback.accent,
        devilFish: { ...tb.devilFish, normalDecay: fallback.devilFish!.normalDecay } }).toEqual(fallback);
    }
    if (e.use === 'song') expect(first.patterns).toEqual(e.parts.map((p) => p.steps.split(' ').map(sheetStep).join(' ')));

    // Native save: the .seq bytes are the file's, the new .dbi carries sound and info.
    const out = (await exportNativeSong(null))!;
    expect(Buffer.from(out.data).equals(readFileSync(resolve(DIR, `${base}.seq`)))).toBe(true);
    const seqName = out.filename;
    const dbi = out.companions!.find((c) => c.name === seqName.replace(/\.seq$/, '.dbi'))!;
    const dbx = songDbxBytes();
    const blank = () => { useProjectStore.getState().setMetadata({ name: 'Other', author: 'Other', description: 'Other' }); useTransportStore.getState().setBPM(77); };

    blank();
    await loadSongFile(new File([out.data as BlobPart], seqName), { replacePatterns: true, companionFiles: new Map([[dbi.name, dbi.data.slice().buffer as ArrayBuffer]]) });
    await tick();
    expect(live()).toEqual(first);

    blank();
    expect((await loadSongFile(new File([dbx.bytes as BlobPart], dbx.filename), {})).success).toBe(true);
    await tick();
    expect(live()).toEqual(first);
  }, 60000);

  it('a .dbi without the song block, or with a broken one, loads as before', async () => {
    const base = 'Acid Pattern 8';
    const bytes = readFileSync(resolve(DIR, `${base}.seq`));
    const load = async (dbi: string) => {
      await loadSongFile(new File([bytes], `${base}.seq`), { replacePatterns: true, companionFiles: new Map([[`${base}.dbi`, new TextEncoder().encode(dbi).buffer as ArrayBuffer]]) });
      await tick();
      return { ...useProjectStore.getState().metadata, bpm: useTransportStore.getState().bpm };
    };
    const plain = instrumentToDbiJson(createDefaultTB303Instrument());
    expect(JSON.parse(plain)).not.toHaveProperty('song');
    const before = { name: base, author: 'TD-3 Import', description: 'Imported from TD-3 v1.3.7', bpm: 120 };
    expect(await load(plain)).toMatchObject(before);
    expect(await load(JSON.stringify({ ...JSON.parse(plain), song: { bpm: '134', title: 5, author: ' ', description: null } }))).toMatchObject(before);
    expect(dbiSongInfo(null)).toEqual({});
  });

  it('plays Higher State with the knobs the owner tuned', () => {
    const { instrument } = JSON.parse(readFileSync(resolve(DIR, 'Josh Wink - Higher State Of Consciousness.dbi'), 'utf8')) as InstrumentExport;
    const { filter, filterEnvelope, accent, oscillator } = instrument.tb303!;
    expect([oscillator.type, filter.cutoff, filter.resonance, filterEnvelope.envMod, filterEnvelope.decay, accent.amount])
      .toEqual(['sawtooth', 0.68, 0.85, 0.37, 0.74, 0.9]);
  });

  it('keeps the owner\'s Turkish Bazar sound file as it was', () => {
    const dbi = JSON.parse(readFileSync(resolve(DIR, 'Emmanuel Top - Turkish Bazar.dbi'), 'utf8')) as InstrumentExport;
    expect(dbi.song).toBeUndefined();
    expect(dbi.instrument.tb303!.filter.cutoff).toBe(0.14);
  });
});
