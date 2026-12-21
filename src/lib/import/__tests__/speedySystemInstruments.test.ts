/**
 * "All instruments are empty" (Speedy System): the parser made nameless volume-0 placeholders and never read the samples.
 * The expected table is the output of the real player's ss_sample_pcm (third-party/nuade/players/speedysystem, compiled
 * natively) for the song, not of the parser: sample, bytes, loop start, loop bytes, md5 of the PCM; then the file's IFF NAME.
 * The song folder holds one Speedy System song under two names, so its 16 samples are the cases.
 */
import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { samplePcm8 } from '@/lib/export/chipRamSamplePatch';
import { noteToPeriod } from '@/lib/amiga/periodNotes';
import { exportSpeedySystem } from '@/lib/export/SpeedySystemExporter';
import { AMIGA_RATE_AT_C2, createSamplerInstrument } from '../formats/AmigaUtils';
import { parseSpeedySystemFile } from '../formats/SpeedySystemParser';

const PLAYER: [sample: number, bytes: number, loopStart: number, loopBytes: number, md5: string, name: string][] = [
  [0, 54740, 0, 0, '3fdd4d4ed2398bc2d14e91eb36002cbe', ''],
  [1, 25212, 0, 0, '56469fea9ace73970bccc2fa76137455', ''],
  [2, 3828, 0, 0, '64b514bfc3a9fae18254460a2def228d', ''],
  [3, 15256, 0, 0, 'dd1391675853bd6745051d0ee6ca6102', ''],
  [4, 3952, 0, 0, 'd354bec731efface808073bdc85ae8cb', ''],
  [5, 6488, 0, 0, '9a2d37054f15c1ca80c0f7e23c6c4667', ''],
  [6, 16380, 4604, 11776, 'f4b050f9fc2b40cc8728a5862b86e724', 'Strings1'],
  [7, 41988, 0, 0, '0ea98cb68ab936020a3e53dd6b710b7b', ''],
  [8, 6640, 0, 0, '2a67d7dc6185e85216ee667d60c526f1', ''],
  [9, 3568, 0, 0, 'e9a599ae24ab97baaaade50735327f25', ''],
  [10, 31124, 0, 0, 'e8f3591711604577846be9ef1a275ee1', ''],
  [11, 9548, 0, 0, 'b990f4cf52b491a021fbc2b98708274f', ''],
  [12, 7676, 7548, 128, 'cc328685f69cd75548dc8bb648c5c146', 'vibes1'],
  [13, 7134, 0, 0, 'a8887abb9b715161c3620917d3ddd697', 'swing'],
  [14, 16380, 4604, 11776, '5f10176c6b84a48141262ffb3f07247c', 'qstrings1'],
  [15, 6796, 0, 0, '6267de691b0dd66c42309a426e0c3472', ''],
];

const FILE = new Uint8Array(readFileSync(resolve(process.cwd(), 'public/data/songs/speedy-system/pauker_rap_2.ss')));
const load = (b: Uint8Array = FILE) => parseSpeedySystemFile(b.slice().buffer, 'pauker_rap_2.ss');

describe('Speedy System instruments hold the samples the player plays', () => {
  it('has exactly the samples of the file, numbered as the grid numbers them', async () => {
    const song = await load();
    expect(song.instruments.map((i) => i.id)).toEqual(PLAYER.map(([s]) => s + 1));
    const used = new Set(song.patterns.flatMap((p) => p.channels.flatMap((c) => c.rows.filter((r) => r.note > 0).map((r) => r.instrument))));
    used.delete(0);
    expect(used.size).toBeGreaterThan(3);
    expect([...used].filter((id) => !song.instruments.some((i) => i.id === id))).toEqual([]);
  });

  it.each(PLAYER)('sample %i: %i bytes, loop %i + %i', async (sample, bytes, loopStart, loopBytes, md5, name) => {
    const inst = (await load()).instruments.find((i) => i.id === sample + 1)!;
    expect(inst.synthType).toBe('Sampler');
    expect(inst.name).toBe(name);
    expect(inst.volume).toBe(0); // dB: full level
    const pcm = samplePcm8(inst.sample)!;
    expect(pcm.length).toBe(bytes);
    expect(createHash('md5').update(new Uint8Array(pcm.buffer)).digest('hex')).toBe(md5);
    expect(inst.sample!.loop).toBe(loopBytes > 0);
    if (loopBytes > 0) expect([inst.sample!.loopStart, inst.sample!.loopEnd]).toEqual([loopStart, loopStart + loopBytes]);
  });

  it('plays at the song pitch: C-2 (period 428) is the sample at its own rate', async () => {
    const { sample, metadata } = (await load()).instruments[0];
    expect(sample!.baseNote).toBe('C3'); // the app's name for grid note 25
    expect(Math.round(metadata!.modPlayback!.periodMultiplier! / noteToPeriod(25))).toBe(sample!.sampleRate);
  });

  it('an unedited song still saves the same bytes', async () => {
    expect(Buffer.compare(Buffer.from((await exportSpeedySystem(await load())).data), Buffer.from(FILE))).toBe(0);
  });

  it('invents no instrument for a sample that is missing or a file without tables', async () => {
    const cut = FILE.slice();
    const base = 0x14;
    cut.fill(0xff, base + 0x1000 + 3 * 4, base + 0x1000 + 3 * 4 + 1); // pointer of sample 3: far outside the file
    expect((await load(cut)).instruments.map((i) => i.id)).not.toContain(4);
    expect((await load(FILE.slice(0, 13))).instruments).toEqual([]);
  });
});

describe('a sample edited in the sample editor reaches the exported .ss', () => {
  /** Export the song with instrument `id` holding `edit(its PCM)`, and read the saved file back. */
  const saveEdited = async (id: number, edit: (pcm: Uint8Array) => Uint8Array, loop: [number, number] = [0, 0]) => {
    const song = await load();
    const at = song.instruments.findIndex((i) => i.id === id);
    const pcm = edit(new Uint8Array(samplePcm8(song.instruments[at].sample)!.buffer).slice());
    song.instruments[at] = createSamplerInstrument(id, song.instruments[at].name, pcm, 64, AMIGA_RATE_AT_C2, ...loop);
    const out = await exportSpeedySystem(song);
    const back = await load(out.data);
    const read = (i: number) => new Uint8Array(samplePcm8(back.instruments.find((x) => x.id === i)!.sample)!.buffer);
    const rest = PLAYER.filter(([s]) => s + 1 !== id).every(([s, , , , md5]) => createHash('md5').update(read(s + 1)).digest('hex') === md5);
    return { pcm, saved: read(id), sample: back.instruments.find((x) => x.id === id)!.sample!, warnings: out.warnings, rest, size: out.data.length };
  };
  const invert = (pcm: Uint8Array) => pcm.map((v) => v ^ 0xff);

  // 1: no loop; 7: looped, with a name; 14: a name and no loop
  it.each<[number, [number, number]]>([[1, [0, 0]], [7, [4604, 16380]], [14, [0, 0]]])('new sound in instrument %i, same length', async (id, loop) => {
    const r = await saveEdited(id, invert, loop);
    expect(Buffer.compare(Buffer.from(r.saved), Buffer.from(r.pcm))).toBe(0);
    expect([r.warnings, r.rest, r.size]).toEqual([[], true, FILE.length]);
  });

  it.each<[number, [number, number]]>([[1, [0, 0]], [3, [0, 0]], [7, [1000, 3000]], [14, [0, 0]], [14, [1000, 3000]], [7, [0, 0]]])('instrument %i cut to 3000 bytes, loop %j', async (id, loop) => {
    const r = await saveEdited(id, (pcm) => invert(pcm).slice(0, 3000), loop);
    expect(Buffer.compare(Buffer.from(r.saved), Buffer.from(r.pcm))).toBe(0);
    expect(r.sample.loop).toBe(loop[1] > 0);
    if (loop[1] > 0) expect([r.sample.loopStart, r.sample.loopEnd]).toEqual(loop);
    expect([r.warnings, r.rest]).toEqual([[], true]);
  });

  it('says so when the sample is longer than its place in the file', async () => {
    const r = await saveEdited(3, (pcm) => new Uint8Array([...invert(pcm), ...pcm]));
    expect(r.saved.length).toBe(3828);
    expect(r.warnings).toEqual(['Instrument 3: the edited sample (7656 bytes, no loop) does not fit its place in the song file; saved as 3828 bytes, no loop.']);
    expect(r.rest).toBe(true);
  });

  it('says so when the file has no field for the loop', async () => {
    const r = await saveEdited(14, (pcm) => pcm, [0, 7134]);
    expect(r.warnings).toHaveLength(1);
    expect(r.warnings[0]).toContain('saved as 7134 bytes, no loop');
  });
});
