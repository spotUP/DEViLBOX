/**
 * ProTracker 4.1: the grid is the file's, an unedited song exports byte for byte, and one edited cell changes only that
 * cell's 4 bytes. Fixtures are libpt4's own feature-test modules (zlib licence): one with PT4X samples 32+, one with a
 * dynamic-loop envelope.
 */
import { beforeAll, describe, it, expect, vi } from 'vitest';
import { existsSync, readFileSync } from 'fs';
import { resolve } from 'path';
import { isProTracker4Format, parseProTracker4File, scanProTracker4 } from '@lib/import/formats/ProTracker4Parser';
import { exportProTracker4 } from '@lib/export/ProTracker4Exporter';
import { baselineOf, setGridBaseline } from '@/lib/song/gridBaseline';
import type { TrackerSong } from '@engine/TrackerReplayer';
import { tryPCTrackerParse } from '@lib/import/parsers/PCTrackerParsers';
import { exportNativeSong } from '@/lib/export/nativeExportRouter';
import { extractPCM8 } from '@/lib/export/modExport';
import { shimOpenMptScriptTag } from '@/lib/export/__tests__/openMptShim';
import { notify } from '@/stores/useNotificationStore';
import { proTracker4DescribeCell } from '@/lib/song/protracker4EffectDescription';
import { startWorklet, stereoOutputs, loadSharedWorkletScripts } from './workletHarness';

vi.mock('@engine/ToneEngine', () => ({ getToneEngine: () => ({}) }));

const load = (name: string): ArrayBuffer => {
  const f = readFileSync(resolve(process.cwd(), 'public/data/songs/mod', name));
  return f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength) as ArrayBuffer;
};

describe.each(['libpt4-pt4x_40.mod', 'libpt4-dyn_loop.mod'])('ProTracker 4: %s', (name) => {
  it('loads its real grid, exports byte-exact, and an edit changes one cell', async () => {
    const bytes = load(name);
    expect(isProTracker4Format(bytes)).toBe(true);
    const song = await parseProTracker4File(bytes, name);
    expect(song.protracker4FileData?.byteLength).toBe(bytes.byteLength);
    expect(song.libopenmptFileData).toBeUndefined();
    expect(song.instruments.length).toBe(scanProTracker4(bytes)!.samples.length);

    const notes: Array<{ p: number; ch: number; row: number }> = [];
    song.patterns.forEach((pat, p) => pat.channels.forEach((c, ch) => c.rows.forEach((cell, row) => { if (cell.note > 0 && cell.note < 97) notes.push({ p, ch, row }); })));
    expect(notes.length, 'the grid has notes').toBeGreaterThan(0);

    setGridBaseline(baselineOf(song.patterns));
    const original = new Uint8Array(bytes);
    expect(Buffer.from(exportProTracker4(song).data).equals(Buffer.from(original)), 'unedited export is the file').toBe(true);

    const at = notes[0];
    const cell = song.patterns[at.p].channels[at.ch].rows[at.row];
    song.patterns[at.p].channels[at.ch].rows[at.row] = { ...cell, note: cell.note + 2, period: undefined };
    const edited = exportProTracker4(song).data;
    expect(edited.length).toBe(original.length);
    const changed: number[] = [];
    edited.forEach((v, i) => { if (v !== original[i]) changed.push(i); });
    const cellOffset = 1084 + (at.p * 64 + at.row) * song.numChannels * 4 + at.ch * 4;
    expect(changed.length).toBeGreaterThan(0);
    expect(changed.every((i) => i >= cellOffset && i < cellOffset + 4), `only the cell at ${cellOffset} changed, got ${changed}`).toBe(true);

    // The edited file is still a PT4 module and reads back with the new note.
    const again = await parseProTracker4File(edited.buffer.slice(edited.byteOffset, edited.byteOffset + edited.byteLength) as ArrayBuffer, name);
    expect(again.patterns[at.p].channels[at.ch].rows[at.row].note).toBe(cell.note + 2);
    setGridBaseline(null);
  });
});

// The 32-channel showcase (git-ignored under test-data/): an edit on a channel past 15 reaches the exported bytes and the re-parse.
const showcase = resolve(process.cwd(), 'test-data/pt4/hyperbased-pt4-showcase.mod');
describe.skipIf(!existsSync(showcase))('ProTracker 4: 32-channel showcase', () => {
  it('a note edited on a high channel exports into that cell only and re-parses', async () => {
    const f = readFileSync(showcase);
    const bytes = f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength) as ArrayBuffer;
    const song = await parseProTracker4File(bytes, 'hyperbased-pt4-showcase.mod');
    expect(song.numChannels).toBeGreaterThan(16);
    let at: { p: number; ch: number; row: number } | null = null;
    song.patterns.forEach((pat, p) => pat.channels.forEach((c, ch) => c.rows.forEach((cell, row) => { if (!at && ch >= 16 && cell.note > 0 && cell.note < 95) at = { p, ch, row }; })));
    expect(at, 'a note on a channel past 15').not.toBeNull();
    const { p, ch, row } = at!;
    setGridBaseline(baselineOf(song.patterns));
    const original = new Uint8Array(bytes);
    expect(Buffer.from(exportProTracker4(song).data).equals(Buffer.from(original)), 'unedited export is the file').toBe(true);
    const cell = song.patterns[p].channels[ch].rows[row];
    song.patterns[p].channels[ch].rows[row] = { ...cell, note: cell.note + 2, period: undefined };
    const edited = exportProTracker4(song).data;
    const changed: number[] = [];
    edited.forEach((v, i) => { if (v !== original[i]) changed.push(i); });
    const off = 1084 + (p * 64 + row) * song.numChannels * 4 + ch * 4;
    expect(changed.length).toBeGreaterThan(0);
    expect(changed.every((i) => i >= off && i < off + 4), `only the cell at ${off} changed, got ${changed}`).toBe(true);
    const again = await parseProTracker4File(edited.buffer.slice(edited.byteOffset, edited.byteOffset + edited.byteLength) as ArrayBuffer, 'x.mod');
    expect(again.patterns[p].channels[ch].rows[row].note).toBe(cell.note + 2);
    setGridBaseline(null);
  });
});

// Effect and volume edits: MOD cells have no volume column, so volume lives in effect C (set volume). Both must reach the bytes.
describe('ProTracker 4: effect and volume cell edits', () => {
  it.each([
    ['effect', { effTyp: 0xF, eff: 0x05 }, 0xF, 0x05],
    ['volume (effect C)', { effTyp: 0xC, eff: 0x20 }, 0xC, 0x20],
  ])('a %s edit exports into that cell only and re-parses', async (_label, patch, effTyp, eff) => {
    const name = 'libpt4-pt4x_40.mod';
    const bytes = load(name);
    const song = await parseProTracker4File(bytes, name);
    const at = { p: 0, ch: 0, row: 0 };
    setGridBaseline(baselineOf(song.patterns));
    const original = new Uint8Array(bytes);
    const cell = song.patterns[at.p].channels[at.ch].rows[at.row];
    song.patterns[at.p].channels[at.ch].rows[at.row] = { ...cell, ...patch };
    const edited = exportProTracker4(song).data;
    const off = 1084 + (at.p * 64 + at.row) * song.numChannels * 4 + at.ch * 4;
    const changed: number[] = [];
    edited.forEach((v, i) => { if (v !== original[i]) changed.push(i); });
    expect(changed.every((i) => i >= off && i < off + 4), `only the cell at ${off} changed, got ${changed}`).toBe(true);
    expect(edited[off + 2] & 0x0f, 'effect nibble in the file').toBe(effTyp);
    expect(edited[off + 3], 'effect parameter in the file').toBe(eff);
    const again = await parseProTracker4File(edited.buffer.slice(edited.byteOffset, edited.byteOffset + edited.byteLength) as ArrayBuffer, name);
    const back = again.patterns[at.p].channels[at.ch].rows[at.row];
    expect([back.effTyp, back.eff]).toEqual([effTyp, eff]);
    setGridBaseline(null);
  });
});

/**
 * libpt4's own test modules (https://github.com/akustikrausch/protracker4, libpt4/testdata). libpt4-loader.json is what
 * libpt4's loader (protracker4-wasm/libpt4/src/load.c, built natively) reads from each file.
 * samples: [slot, bytes, loop start, loop length, finetune, volume, FNV-1a of the data from byte 2 on, envelope segments].
 * cells: [pattern, row, channel, note (1 = C-1), period, sample, effect, parameter].
 */
interface LoaderDump { detect: number; channels: number; orders: number[]; patterns: number; samples: number[][]; cells: number[][] }
const FIXTURES = resolve(process.cwd(), 'src/__tests__/fixtures/pt4');
const loader = JSON.parse(readFileSync(resolve(FIXTURES, 'libpt4-loader.json'), 'utf8')) as Record<string, LoaderDump>;
const loadTestdata = (name: string): ArrayBuffer => {
  if (name.startsWith('libpt4-')) return load(name);
  const f = readFileSync(resolve(FIXTURES, name));
  return f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength) as ArrayBuffer;
};
const open = async (bytes: ArrayBuffer, name: string): Promise<TrackerSong> => (await tryPCTrackerParse(bytes, name, name, {} as never, 0))!;
const save = async (song: TrackerSong) => {
  const out = (await exportNativeSong(song))!;
  return { bytes: new Uint8Array(await new Response(out.data as BodyInit).arrayBuffer()), warnings: out.warnings };
};
const fnvFromByte2 = (d: Int8Array) => { let h = 2166136261; for (let i = 2; i < d.length; i++) h = Math.imul(h ^ (d[i] & 0xff), 16777619) >>> 0; return h; };
const gridCells = (song: TrackerSong) => {
  const cells: number[][] = [];
  song.patterns.forEach((pat, p) => { for (let row = 0; row < 64; row++) pat.channels.forEach((c, ch) => {
    const x = c.rows[row];
    if (x && (x.note || x.instrument || x.effTyp || x.eff)) cells.push([p, row, ch, x.note ? x.note - 12 : 0, x.period ?? 0, x.instrument, x.effTyp, x.eff]);
  }); });
  return cells;
};
/** File offset of a cell in the plain 31-sample layouts of the test files (FLT8 halves, 15 samples at 600). */
const cellAt = (name: string, channels: number, p: number, row: number, ch: number) =>
  name === 'flt8.mod' ? 1084 + (2 * p + (ch >> 2)) * 1024 + row * 16 + (ch & 3) * 4
    : (name === '15smp.mod' ? 600 : 1084) + (p * 64 + row) * channels * 4 + ch * 4;

describe('libpt4 test modules', () => {
  beforeAll(() => shimOpenMptScriptTag());

  it('covers all 22 files', () => expect(Object.keys(loader)).toHaveLength(22));

  it.each(Object.keys(loader))('%s: route, song and export are the file as libpt4 reads it', async (name) => {
    const want = loader[name];
    const bytes = loadTestdata(name);
    const original = new Uint8Array(bytes.slice(0));
    const warned = vi.spyOn(notify, 'warning');
    const song = await open(bytes, name);

    // libpt4 plays the files with a ProTracker 4.1 addition (detect 2); the rest open as MOD.
    expect(song.uadePatternLayout?.formatId, 'route').toBe(want.detect === 2 ? 'pt41' : 'mod');
    expect(!!song.protracker4FileData).toBe(want.detect === 2);
    expect(warned.mock.calls.some(([m]) => /cut off/.test(String(m))), 'only the cut-off file warns').toBe(name === 'trunc.mod');
    warned.mockRestore();

    expect(song.numChannels).toBe(want.channels);
    expect(song.patterns.length).toBe(want.patterns);
    expect(song.songPositions).toEqual(want.orders);
    expect(gridCells(song)).toEqual(want.cells);
    const samples: number[][] = [];
    for (const inst of song.instruments) {
      if (!inst.sample) continue;
      const pcm = await extractPCM8(inst);
      const { loopStart = 0, loopEnd = 0 } = inst.sample;
      const mod = inst.metadata?.modPlayback;
      samples.push([inst.id, pcm.length, loopStart, loopEnd - loopStart, (mod?.finetune ?? 0) & 15, mod?.defaultVolume ?? -1, fnvFromByte2(pcm)]);
    }
    expect(samples).toEqual(want.samples.map((x) => x.slice(0, 7)));

    setGridBaseline(baselineOf(song.patterns));
    const plain = await save(song);
    expect(Buffer.from(plain.bytes).equals(Buffer.from(original)), `unedited export is the file (${plain.bytes.length} of ${original.length} bytes)`).toBe(true);
    expect(plain.warnings).toEqual([]);

    // One note edited in the last channel that holds one: only its cell changes, and it reads back.
    const [p, row, ch] = want.cells.filter((c) => c[4]).reduce((a, b) => (b[2] > a[2] ? b : a));
    const rows = song.patterns[p].channels[ch].rows;
    rows[row] = { ...rows[row], note: rows[row].note + 2, period: undefined };
    const edited = await save(song);
    const at = cellAt(name, want.channels, p, row, ch);
    expect(edited.bytes.length).toBe(original.length);
    const changed = [...edited.bytes.keys()].filter((i) => edited.bytes[i] !== original[i]);
    expect(changed.length).toBeGreaterThan(0);
    expect(changed.every((i) => i >= at && i < at + 4), `only the cell at ${at} changed, got ${changed}`).toBe(true);
    const again = await open(edited.bytes.slice().buffer as ArrayBuffer, name);
    expect(again.patterns[p].channels[ch].rows[row].note).toBe(rows[row].note);
    setGridBaseline(null);
  }, 30000);

  it('a ProTracker 4 file cut off inside its last extra sample stays ProTracker 4 and warns', async () => {
    const whole = loadTestdata('pt4x_8ch.mod');
    const scan = scanProTracker4(whole)!;
    const last = scan.samples[scan.samples.length - 1];
    const cut = whole.slice(0, last.data + last.length - 20);
    const warned = vi.spyOn(notify, 'warning');
    const song = await open(cut, 'cut.mod');
    expect(song.uadePatternLayout?.formatId).toBe('pt41');
    expect(song.instruments).toHaveLength(40);
    expect(warned).toHaveBeenCalledWith(expect.stringMatching(/cut off.*20 bytes/), expect.anything());
    warned.mockRestore();
    setGridBaseline(baselineOf(song.patterns));
    expect(Buffer.from((await save(song)).bytes).equals(Buffer.from(cut))).toBe(true);
    setGridBaseline(null);
  });

  it('samples start after every stored pattern, also one only the unused orders name', async () => {
    const b = new Uint8Array(loadTestdata('plain_mk.mod'));
    const more = new Uint8Array(b.length + 1024);
    more.set(b.subarray(0, 2108)); more.set(b.subarray(2108), 3132);
    more[952 + 127] = 1;
    const song = await open(more.buffer, 'tail.mod');
    expect(song.patterns.length).toBe(2);
    expect(fnvFromByte2(await extractPCM8(song.instruments[0]))).toBe(loader['plain_mk.mod'].samples[0][6]);
  });
});

/** libpt4's WASM, offline: the first two seconds of a module. */
async function render(module: Uint8Array): Promise<Float32Array> {
  loadSharedWorkletScripts();
  const { proc, send } = await startWorklet('protracker4', 'ProTracker4', (c) => c
    .replace(/import\.meta\.url/g, "'.'").replace(/export\s+default\s+\w+;?/g, '').replace(/self\.location\.href/g, "'.'")
    .replace(/_scriptName=globalThis\.document\?\.currentScript\?\.src/, '_scriptName="."')
    .replace(/var\s+wasmBinary;/, 'var wasmBinary = Module["wasmBinary"];')
    .replace('HEAPU8=new Uint8Array(b);', 'HEAPU8=Module["HEAPU8"]=new Uint8Array(b);')
    .replace('HEAPF32=new Float32Array(b);', 'HEAPF32=Module["HEAPF32"]=new Float32Array(b);'));
  await send({ type: 'loadModule', moduleData: module.slice().buffer });
  await send({ type: 'play' });
  const out = stereoOutputs(37);
  const pcm = new Float32Array(750 * 128);
  for (let i = 0; i < 750; i++) { proc.process([], out); pcm.set(out[0][0], i * 128); }
  return pcm;
}

describe('ProTracker 4: effects 81y to 87y', () => {
  it.each([
    ['fx81y.mod', 'Play Backwards', true], ['fx82y.mod', 'Volume Slide Up', true], ['fx83y.mod', 'Volume Slide Down', true],
    ['fx84y.mod', 'Channel Pair Blend', true], ['fx85y.mod', null, false], ['fx86y.mod', 'Retrigger And Fade', true],
    ['fx87y.mod', 'Tremor', true], ['footer_8xy.mod', 'Volume Slide Up', true],
  ])('%s: named %s, heard %s', async (name, helpName, heard) => {
    const song = await open(loadTestdata(name), name);
    const [p, row, ch, , , , effTyp, eff] = loader[name].cells.find((c) => c[6] === 8)!;
    const cell = song.patterns[p].channels[ch].rows[row];
    expect([cell.effTyp, cell.eff]).toEqual([effTyp, eff]);
    const help = proTracker4DescribeCell(cell, 0);
    if (helpName) expect(help?.name).toBe(helpName);
    else expect(help?.meaning).toContain('does nothing');

    // The same file with its 8xy cells emptied: a different sound proves the player performs the command.
    const file = new Uint8Array(loadTestdata(name));
    const without = file.slice();
    for (const c of loader[name].cells) if (c[6] === 8) { const at = cellAt(name, loader[name].channels, c[0], c[1], c[2]); without[at + 2] &= 0xf0; without[at + 3] = 0; }
    const [a, b] = [await render(file), await render(without)];
    expect(a.some((v) => Math.abs(v) > 0.01), 'the file sounds').toBe(true);
    expect(a.some((v, i) => Math.abs(v - b[i]) > 0.001)).toBe(heard);
  }, 30000);
});
