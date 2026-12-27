/**
 * Samples written by an exporter and read back were not the same samples: turned from signed to unsigned (669, C67),
 * shifted behind an instrument without audio or an odd length (Face The Music, IMS), without their loop start
 * (Sound Factory), or gone (MED, an empty STX slot). Real songs, all instruments, sample bytes, loop and volume.
 */
import { describe, it, expect } from 'vitest';
import type { TrackerSong } from '@engine/TrackerReplayer';
import { readFixture, parseAs, invokeLayoutExport, normalizeExport } from '@lib/export/__tests__/exporterHarness.shared';
import { LAYOUT_FIXTURES, NAMED_EXPORTERS } from '@lib/export/__tests__/exporterFixtures.map';
import { dbToVolume64 } from '@lib/import/formats/AmigaUtils';
import { parseMEDFile } from '@lib/import/formats/MEDParser';
import { parseXMFile } from '@lib/import/formats/XMParser';

const exact = (b: Uint8Array): ArrayBuffer => Uint8Array.from(b).buffer;
const DIGI = NAMED_EXPORTERS.find((e) => e.id === 'digiBooster')!.fixture!;
/** Sampled song: odd lengths (2, 3, 8, 10), loops that start inside the sample (6, 7, 9, 10), names on 18 of 20. */
const sampled = () => parseAs(DIGI, readFixture(DIGI));

/** High bytes of the 16-bit WAV = the 8-bit sample. */
const pcm = (song: TrackerSong, i: number): Uint8Array => {
  const wav = song.instruments[i]?.sample?.audioBuffer;
  return wav ? new Uint8Array(wav.slice(44)).filter((_, k) => k & 1) : new Uint8Array(0);
};

/** What differs, one line per instrument. Lengths and loops may lose an odd last byte; past the loop end nothing plays. */
function wrongSamples(was: TrackerSong, now: TrackerSong, which: number[]): string[] {
  const wrong: string[] = [];
  for (const i of which) {
    const [a, b] = [was.instruments[i].sample!, now.instruments[i]?.sample];
    const [x, y] = [pcm(was, i), pcm(now, i)];
    const end = (a.loop ? a.loopEnd! : x.length) & ~1;
    if (y.length < end || !Buffer.from(y.subarray(0, end)).equals(Buffer.from(x.subarray(0, end)))) wrong.push(`${i + 1}: bytes`);
    if (!!a.loop !== !!b?.loop) wrong.push(`${i + 1}: loop ${a.loop} became ${b?.loop}`);
    else if (a.loop && (Math.abs(a.loopStart! - b!.loopStart!) > 1 || Math.abs(a.loopEnd! - b!.loopEnd!) > 1)) {
      wrong.push(`${i + 1}: loop ${a.loopStart}-${a.loopEnd} became ${b!.loopStart}-${b!.loopEnd}`);
    }
  }
  return wrong;
}
const range = (n: number) => Array.from({ length: n }, (_, i) => i);

const rebuilt: Record<string, (song: TrackerSong) => Promise<TrackerSong>> = {
  soundFactory: async (song) => parseAs(LAYOUT_FIXTURES.soundFactory, await invokeLayoutExport('soundFactory', song)),
  faceTheMusic: async (song) => parseAs(LAYOUT_FIXTURES.faceTheMusic, await invokeLayoutExport('faceTheMusic', song)),
  med: async (song) => parseMEDFile(exact(await normalizeExport((await import('@lib/export/MEDExporter')).exportMED(song))), 'a.med'),
  octaMED: async (song) => parseMEDFile(exact(await normalizeExport(await (await import('@lib/export/OctaMEDExporter')).exportOctaMED(song))), 'a.med'),
};

describe('samples come back from an exported file as they were', () => {
  it.each(Object.keys(rebuilt))('%s, all 18 named instruments of a sampled song', async (id) => {
    const song = await sampled();
    expect(pcm(song, 1).length % 2).toBe(1);
    expect(wrongSamples(song, await rebuilt[id](song), range(18))).toEqual([]);
  }, 60_000);

  it.each(['faceTheMusic', 'med', 'octaMED'])('%s, behind a named instrument without audio', async (id) => {
    const song = await sampled();
    delete song.instruments[2].sample;
    expect(wrongSamples(song, await rebuilt[id](song), range(18).filter((i) => i !== 2))).toEqual([]);
  }, 60_000);

  it('Face The Music says so when it leaves out a sample without a name', async () => {
    const { exportFaceTheMusic } = await import('@lib/export/FaceTheMusicExporter');
    expect((await exportFaceTheMusic(await sampled())).warnings.filter((w) => w.includes('left out')).map((w) => w.split(':')[0])).toEqual(['Instrument 19', 'Instrument 20']);
  });

  // These writers need a song of their own format around the samples: put samples of the sampled song into it.
  it.each(['ims', 'stx', 'ult', 'c67', 'composer667'])('%s, also behind an odd length', async (id) => {
    const fixture = LAYOUT_FIXTURES[id];
    const song = await parseAs(fixture, readFixture(fixture));
    if (id !== 'stx' && id !== 'ult') {
      for (const key of Object.keys(song)) if (/FileData$/.test(key)) delete (song as unknown as Record<string, unknown>)[key];
    }
    const from = await sampled();
    for (const i of range(4)) song.instruments[i] = { ...song.instruments[i], sample: from.instruments[i + 1].sample, metadata: from.instruments[i + 1].metadata };
    const back = await parseAs(fixture, await invokeLayoutExport(id, song));
    expect(wrongSamples(song, back, range(4))).toEqual([]);
  }, 60_000);

  it('669 samples are unsigned in the file: read as signed, written back byte for byte', async () => {
    const fixture = LAYOUT_FIXTURES.composer667;
    const file = readFixture(fixture);
    const song = await parseAs(fixture, file);
    const start = 497 + file[110] * 25 + file[111] * 0x600; // Load_669.cpp: header, sample headers, patterns
    expect(Buffer.from(pcm(song, 0).subarray(0, 5346))).toEqual(Buffer.from(file.subarray(start, start + 5346).map((b) => b ^ 0x80)));
    for (const key of Object.keys(song)) if (/FileData$/.test(key)) delete (song as unknown as Record<string, unknown>)[key];
    const out = await invokeLayoutExport('composer667', song);
    const samples = file.length - start;
    expect(Buffer.from(out.subarray(out.length - samples)).equals(Buffer.from(file.subarray(start)))).toBe(true);
  });
});

describe('instrument volume', () => {
  it('goes from file volume to dB and back without a change', () => {
    for (let v = 1; v <= 64; v++) expect(dbToVolume64(20 * Math.log10(v / 64))).toBe(v);
    expect(dbToVolume64(-Infinity)).toBe(0);
    expect(dbToVolume64(6)).toBe(64);
  });

  it('XM keeps the volume of quiet instruments', async () => {
    const song = await sampled();
    const { exportAsXM } = await import('@lib/export/XMExporter');
    const back = await parseXMFile(exact(await normalizeExport(await exportAsXM(song.patterns, song.instruments))), 'a.xm');
    expect(range(18).map((i) => back.instruments[i].metadata?.modPlayback?.defaultVolume)).toEqual(range(18).map((i) => dbToVolume64(song.instruments[i].volume)));
  });
});
