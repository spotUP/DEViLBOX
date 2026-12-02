/**
 * Typed grids keep the position note transposes in the layout's playTranspose, so a from-scratch export (no loaded module
 * bytes) must write them back. Real corpus songs: import, drop the loaded bytes, export, re-import, transposes equal.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { parseInStereo1File } from '@/lib/import/formats/InStereo1Parser';
import { parseInStereo2File } from '@/lib/import/formats/InStereo2Parser';
import { parsePumaTrackerFile } from '@/lib/import/formats/PumaTrackerParser';
import { exportInStereo1 } from '@/lib/export/InStereo1Exporter';
import { exportInStereo2 } from '@/lib/export/InStereo2Exporter';
import { exportPumaTrackerFile } from '@/lib/export/PumaTrackerExporter';
import { parseSynthesisFile } from '@/lib/import/formats/SynthesisParser';
import { exportSynthesis } from '@/lib/export/SynthesisExporter';
import { parseSoundMonFile } from '@/lib/import/formats/SoundMonParser';
import { exportSongToSoundMon } from '@/lib/export/soundMonExport';
import { parseDeltaMusic1File } from '@/lib/import/formats/DeltaMusic1Parser';
import { exportDeltaMusic1 } from '@/lib/export/DeltaMusic1Exporter';
import { parseDeltaMusic2File } from '@/lib/import/formats/DeltaMusic2Parser';
import { exportDeltaMusic2 } from '@/lib/export/DeltaMusic2Exporter';
import { parseFCFile } from '@/lib/import/formats/FCParser';
import { exportFC } from '@/lib/export/FCExporter';
import { parseSonicArrangerFile } from '@/lib/import/formats/SonicArrangerParser';
import { exportSonicArranger } from '@/lib/export/SonicArrangerExporter';
import { parseSidMon2File } from '@/lib/import/formats/SidMon2Parser';
import { buildSidMon2File } from '@/lib/export/SidMon2Writer';
import { parseDigitalMugicianFile } from '@/lib/import/formats/DigitalMugicianParser';
import { exportDigitalMugician } from '@/lib/export/DigitalMugicianExporter';

const bytesOf = (p: string) => new Uint8Array(readFileSync(p));
const abOf = (p: string) => { const b = bytesOf(p); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };
const abOf2 = (b: Uint8Array) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
const fromBlob = async (b: Blob) => new Uint8Array(await b.arrayBuffer());

/** Transposes in song order: one per (position, channel) as the player applies them. */
function transposes(song: TrackerSong): number[] {
  const fn = song.uadePatternLayout?.playTranspose ?? song.uadeVariableLayout?.playTranspose;
  return song.songPositions.flatMap((p) => [0, 1, 2, 3].map((ch) => fn?.(p, 0, ch) ?? 0));
}

const nonZero = { is2: false, puma: false };

describe('from-scratch export keeps the note transposes', () => {
  it('InStereo! 1.0 fantasi8.is', async () => {
    const song = parseInStereo1File(bytesOf('public/data/songs/instereo!/fantasi8.is'), 'fantasi8.is')!;
    const before = transposes(song);
    expect(before.some((t) => t !== 0)).toBe(true);
    delete song.inStereo1FileData; delete song.uadeEditableFileData; delete song.nuadeFileData;
    const out = await exportInStereo1(song);
    const again = parseInStereo1File(await fromBlob(out.data), 'x.is')!;
    expect(transposes(again)).toEqual(before);
  });

  for (const f of ['spaceflight.is20', 'stereo_feeling.is20']) {
    it(`InStereo! 2.0 ${f}`, async () => {
      const song = parseInStereo2File(bytesOf(`public/data/songs/instereo!-2.0/${f}`), f)!;
      const before = transposes(song);
      nonZero.is2 ||= before.some((t) => t !== 0);
      delete song.inStereo2FileData;
      const out = await exportInStereo2(song);
      const again = parseInStereo2File(await fromBlob(out.data), 'x.is20')!;
      // Row 0 stands for the whole track: a line with disableNoteTranspose is not stored by the from-scratch writer.
      expect(transposes(again)).toEqual(before);
    });
  }

  for (const f of ['liquid kids - lv1a.puma', 'st-castle.puma']) {
    it(`PumaTracker ${f}`, async () => {
      const song = await parsePumaTrackerFile(abOf(`public/data/songs/pumatracker/${f}`), f);
      const before = transposes(song);
      nonZero.puma ||= before.some((t) => t !== 0);
      // A layout id the byte patcher does not accept forces the rebuild path; playTranspose stays.
      song.uadeVariableLayout = { ...song.uadeVariableLayout!, formatId: 'rebuild' } as never;
      const out = exportPumaTrackerFile(song);
      const again = await parsePumaTrackerFile(out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer, f);
      expect(transposes(again)).toEqual(before);
    });
  }

  // space_sound.syn (the only Synthesis corpus song) plays at note transpose 0, so set varied transposes in the
  // position table first, as the Synthesis editor would (locator as in synthMugicianGridShowsTypedNote.test.ts).
  it('Synthesis space_sound.syn', async () => {
    const bytes = bytesOf('public/data/songs/synthesis/space_sound.syn');
    const plain = parseSynthesisFile(bytes, 'space_sound.syn')!;
    const layout = plain.uadePatternLayout!;
    const nop = plain.patterns.length;
    const startAt = (t: number, p: number, v: number) => { const o = t - nop * 16 + p * 16 + v * 4; return (bytes[o] << 8) | bytes[o + 1]; };
    const lines = Array.from({ length: bytes.length }, (_, t) => t).filter((t) => t >= nop * 16 && plain.patterns.every((_, p) =>
      [0, 1, 2, 3].every((v) => t + startAt(t, p, v) * 4 === layout.getCellFileOffset!(p, 0, v))));
    expect(lines, 'position table located').toHaveLength(1);
    const edited = bytes.slice();
    for (let p = 0; p < nop; p++) for (let v = 0; v < 4; v++) edited[lines[0] - nop * 16 + p * 16 + v * 4 + 3] = (((p + v) % 5) - 2) & 0xFF;
    const song = parseSynthesisFile(edited, 'space_sound.syn')!;
    const before = transposes(song);
    expect(before.some((t) => t < 0) && before.some((t) => t > 0)).toBe(true);
    delete song.synthesisFileData;
    const out = await exportSynthesis(song);
    const again = parseSynthesisFile(await fromBlob(out.data), 'x.syn')!;
    expect(transposes(again)).toEqual(before);
  });

  // The two Digital Mugician corpus songs play at transpose 0: set varied transposes in sub-song 0's sequence table
  // (24-byte id + 52-byte header + 8 x 16-byte sub-song records = 204; per position 4 x {track, transpose}). The reparse
  // goes through the DigMug WASM loader, so this also proves the from-scratch file opens in the replayer.
  it('Digital Mugician believe.dmu with edited transposes', async () => {
    const bytes = bytesOf('public/data/songs/digital-mugician/believe.dmu');
    const seqLen = new DataView(bytes.buffer, bytes.byteOffset).getUint32(28);
    const edited = bytes.slice();
    for (let j = 0; j < seqLen; j++) for (let k = 0; k < 4; k++) edited[204 + (j * 4 + k) * 2 + 1] = (((j + k) % 5) - 2) & 0xFF;
    const song = await parseDigitalMugicianFile(abOf2(edited), 'believe.dmu');
    const before = transposes(song);
    expect(before.some((t) => t < 0) && before.some((t) => t > 0)).toBe(true);
    delete song.digMugFileData;
    const out = new Uint8Array(await (await exportDigitalMugician(song)).data.arrayBuffer());
    const again = await parseDigitalMugicianFile(abOf2(out), 'x.dmu');
    expect(again.songPositions.length).toBe(song.songPositions.length);
    expect(transposes(again)).toEqual(before);
  });

  // digmug.c ends a pattern at the Pattern Length effect (byte 67); without it every pattern reloads as 64 rows.
  it('Digital Mugician believe.dmu with short patterns keeps each row count', async () => {
    const song = await parseDigitalMugicianFile(abOf('public/data/songs/digital-mugician/believe.dmu'), 'believe.dmu');
    song.patterns.forEach((pat, i) => {
      pat.length = [16, 32, 48, 64][i % 4];
      for (const ch of pat.channels) ch.rows = ch.rows.slice(0, pat.length);
    });
    const lengths = (s: TrackerSong) => s.songPositions.map((p) => s.patterns[p].length);
    const before = lengths(song);
    expect(before.some((n) => n < 64)).toBe(true);
    delete song.digMugFileData;
    const out = new Uint8Array(await (await exportDigitalMugician(song)).data.arrayBuffer());
    const again = await parseDigitalMugicianFile(abOf2(out), 'x.dmu');
    expect(again.songPositions.length).toBe(song.songPositions.length);
    expect(lengths(again)).toEqual(before);
  });

  // Formats whose from-scratch writer used to store every position transpose as 0 (shared fix: positionNoteTranspose).
  const parse: Record<string, (b: Uint8Array, name: string) => Promise<TrackerSong>> = {
    soundMon: (b, n) => parseSoundMonFile(abOf2(b), n),
    deltaMusic1: (b, n) => parseDeltaMusic1File(abOf2(b), n),
    deltaMusic2: async (b, n) => parseDeltaMusic2File(b, n)!,
    futureComposer: async (b, n) => parseFCFile(abOf2(b), n),
    sonicArranger: (b, n) => parseSonicArrangerFile(abOf2(b), n),
    sidMon2: (b, n) => parseSidMon2File(abOf2(b), n),
  };
  const fromScratch: Record<string, (s: TrackerSong) => Promise<Uint8Array>> = {
    soundMon: (s) => fromBlob(exportSongToSoundMon(s).data),
    deltaMusic1: async (s) => { delete s.deltaMusic1FileData; return fromBlob((await exportDeltaMusic1(s)).data); },
    deltaMusic2: async (s) => { delete s.deltaMusic2FileData; return fromBlob((await exportDeltaMusic2(s)).data); },
    futureComposer: async (s) => { delete s.futureComposerFileData; return new Uint8Array(exportFC(s)); },
    sonicArranger: async (s) => { delete s.sonicArrangerFileData; return fromBlob((await exportSonicArranger(s)).data); },
    sidMon2: async (s) => new Uint8Array(buildSidMon2File(s).data),
  };
  const corpus: Array<[string, string]> = [
    ['soundMon', 'bp-soundmon-2/aquarivs.bp'], ['soundMon', 'bp-soundmon-3/antidust.bp3'],
    ['deltaMusic1', 'delta-music/crusaders1.dm'], ['deltaMusic1', 'delta-music/triplex1.dm'],
    ['deltaMusic2', 'delta-music-2/anthrox_intro.dm2'], ['deltaMusic2', 'delta-music-2/asperity megademo 3.dm2'],
    ['futureComposer', 'future-composer-1.4/anthrox.fc'], ['futureComposer', 'future-composer-1.4/starglide1.fc'],
    ['sonicArranger', 'sonic-arranger/almighty.sa'], ['sonicArranger', 'sonic-arranger/mega end.sa'],
    ['sidMon2', 'sidmon-2/bruno_time.sid2'], ['sidMon2', 'sidmon-2/ice7-intro.sid2'],
  ];
  const carried: Record<string, boolean> = {};
  for (const [fmt, path] of corpus) {
    it(`${fmt} ${path}`, async () => {
      const name = path.split('/').pop()!;
      const song = await parse[fmt](bytesOf(`public/data/songs/${path}`), name);
      const before = transposes(song);
      carried[fmt] ||= before.some((t) => t !== 0);
      const again = await parse[fmt](await fromScratch[fmt](song), name);
      expect(transposes(again)).toEqual(before);
    });
  }

  it('the corpus songs really carry non-zero transposes (the checks above are not vacuous)', () => {
    expect(nonZero).toEqual({ is2: true, puma: true });
    expect(Object.keys(carried).filter((k) => !carried[k])).toEqual([]);
  });
});
