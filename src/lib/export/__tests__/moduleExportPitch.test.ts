/**
 * An Amiga song converted to MOD, XM, IT or S3M sounds at the pitch it has in the editor. The slot writer read only the sample's
 * rate, so an instrument with its own note offset (an MCMD wave named by its heard pitch), tuning or fixed period
 * (an MCMD drum) came out octaves off.
 */
import { beforeAll, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { shimOpenMptScriptTag } from './openMptShim';
import { parseMcmdFile } from '@/lib/import/formats/MCMDParser';
import { parseMODFile } from '@/lib/import/formats/MODParser';
import { samplePlaybackRate } from '@/engine/samplePlaybackRate';
import type { TrackerSong } from '@/engine/TrackerReplayer';

vi.mock('@engine/ToneEngine', () => ({ getToneEngine: () => ({}) }));
beforeAll(() => shimOpenMptScriptTag());

const read = (path: string): ArrayBuffer => { const b = readFileSync(path); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };
const ENDLESS = 'public/data/songs/mcmd/- unknown/endless piracy crack intro.mcmd';
const MOD = 'src/__tests__/fixtures/micro15-goto80.mod';

/** Per instrument, the largest distance in cents between a note's sample rate in the editor and in the exported file. */
async function centsOff(song: TrackerSong, format: 'mod' | 'xm' | 'it' | 's3m', writer: 'openmpt' | 'protracker' = 'openmpt'): Promise<Record<number, number>> {
  const { exportWithOpenMPT } = await import('../OpenMPTExporter');
  const osl = await import('@lib/import/wasm/OpenMPTSoundlib');
  const { exportSongToMOD } = await import('../modExport');
  const out = writer === 'protracker' ? { data: (await exportSongToMOD(song)).blob } : await exportWithOpenMPT(song.patterns, song.instruments, song.songPositions, { format, moduleName: 'x', songFormat: song.format });
  expect(await osl.loadModule(await out.data.arrayBuffer())).toBeTruthy();
  const off: Record<number, number> = {};
  for (let p = 0; p < song.patterns.length; p++) {
    const data = await osl.getPatternData(p);
    for (let c = 0; c < song.patterns[p].channels.length; c++) for (let r = 0; r < Math.min(64, song.patterns[p].length); r++) {
      const cell = song.patterns[p].channels[c].rows[r];
      const inst = song.instruments.find((i) => i.id === cell.instrument);
      if (!cell.note || cell.note > 96 || !inst?.sample?.audioBuffer) continue;
      const written = data[r][c];
      const info = await osl.getSampleInfo(inst.id);
      const heard = info.c5Speed * 2 ** ((written.note - 61) / 12);
      const wanted = samplePlaybackRate(inst, cell.note, cell.period, song.format) * (inst.sample.sampleRate ?? 8363);
      const cents = 1200 * Math.log2(heard / wanted);
      if (Math.abs(cents) > Math.abs(off[inst.id] ?? 0)) off[inst.id] = Math.round(cents);
    }
  }
  return off;
}

const SONGS: Array<[string, () => Promise<TrackerSong>]> = [
  ['MCMD', async () => parseMcmdFile(read(ENDLESS), 'endless.mcmd')],
  ['MOD', async () => parseMODFile(read(MOD), 'micro.mod')],
];
for (const [name, load] of SONGS) it.each(['mod', 'xm', 'it', 's3m'] as const)(`${name} song keeps its pitch as %s`, async (format) => {
  const off = await centsOff(await load(), format);
  expect(Object.keys(off).length).toBeGreaterThan(2);
  for (const cents of Object.values(off)) expect(Math.abs(cents)).toBeLessThan(25);
});

// The ProTracker writer (nativeExportRouter 'mod': a layout-less Amiga song kept as format MOD).
for (const [name, load] of SONGS) it(`${name} song keeps its pitch through the ProTracker writer`, async () => {
  const off = await centsOff({ ...await load(), format: 'MOD' }, 'mod', 'protracker');
  expect(Object.keys(off).length).toBeGreaterThan(2);
  for (const cents of Object.values(off)) expect(Math.abs(cents)).toBeLessThan(25);
});

it('a note offset and a fixed period reach the ProTracker file, on cells without an instrument number too', async () => {
  const { exportSongToMOD } = await import('../modExport');
  const song = await parseMODFile(read(MOD), 'micro.mod');
  const [offset, drum] = song.instruments.filter((i) => i.sample?.audioBuffer && i.id <= 31);
  offset.metadata!.modPlayback = { ...offset.metadata!.modPlayback!, finetune: 0, relativeNote: 12, fixedPeriod: undefined };
  drum.metadata!.modPlayback = { ...drum.metadata!.modPlayback!, finetune: 0, relativeNote: 0, fixedPeriod: 214 };
  const rows = song.patterns[0].channels[0].rows;
  const blank = { instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0, period: undefined };
  rows[0] = { ...rows[0], ...blank, note: 13, instrument: offset.id };
  rows[1] = { ...rows[1], ...blank, note: 15 };
  rows[2] = { ...rows[2], ...blank, note: 13, instrument: drum.id };
  rows[3] = { ...rows[3], ...blank, note: 30 };
  const mod = new Uint8Array(await (await exportSongToMOD(song)).blob.arrayBuffer());
  const again = (await parseMODFile(mod.buffer as ArrayBuffer, 'again.mod')).patterns[0].channels[0].rows;
  expect([0, 1, 2, 3].map((r) => again[r].period)).toEqual([428, 381, 214, 214]);
});
