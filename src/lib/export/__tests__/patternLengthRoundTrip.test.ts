/**
 * A pattern the user shortens in the editor comes back shortened after export + reload, in formats whose replayer
 * supports shorter patterns: AMOS Music Bank (each voice stream ends on its end marker after its delays) and
 * InStereo! 1.0 (effect A sets the track length; the player keeps it for later positions), CDFM Composer 670 (each
 * pattern stream ends on its end command after its delays), and the 64-row formats that end a short pattern on a
 * pattern break (src/lib/formats/patternBreakLength.ts).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { parseInStereo1File } from '@/lib/import/formats/InStereo1Parser';
import { exportInStereo1 } from '@/lib/export/InStereo1Exporter';
import { parseAMOSMusicBankFile } from '@/lib/import/formats/AMOSMusicBankParser';
import { exportAMOSMusicBank } from '@/lib/export/AMOSMusicBankExporter';
import { parseCDFM67File } from '@/lib/import/formats/CDFM67Parser';
import { exportCDFM67 } from '@/lib/export/CDFM67Exporter';
import { parseMODFile } from '@/lib/import/formats/MODParser';
import { exportSongToMOD } from '@/lib/export/modExport';
import { parseSTXFile } from '@/lib/import/formats/STXParser';
import { exportSTX } from '@/lib/export/STXExporter';
import { parseULTFile } from '@/lib/import/formats/ULTParser';
import { exportULT } from '@/lib/export/ULTExporter';
import { parseTCBTrackerFile } from '@/lib/import/formats/TCBTrackerParser';
import { exportTCBTracker } from '@/lib/export/TCBTrackerExporter';
import { parseDSMFile } from '@/lib/import/formats/DSMParser';
import { exportDSMDyn } from '@/lib/export/DSMDynExporter';
import { parsePTMFile } from '@/lib/import/formats/PTMParser';
import { exportPTM } from '@/lib/export/PTMExporter';
import { parseXMFFile } from '@/lib/import/formats/XMFParser';
import { exportXMF } from '@/lib/export/XMFExporter';
import { parseIMSFile } from '@/lib/import/formats/IMSParser';
import { exportIMS } from '@/lib/export/IMSExporter';
import { parseSidMon2File } from '@/lib/import/formats/SidMon2Parser';
import { exportSidMon2File } from '@/lib/export/SidMon2Exporter';
import { baselineOf, setGridBaseline } from '@/lib/song/gridBaseline';

const bytesOf = (p: string) => new Uint8Array(readFileSync(p));
const abOf = (b: Uint8Array) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
const lengths = (s: TrackerSong) => s.songPositions.map((p) => s.patterns[p].length);

function shorten(song: TrackerSong, patIdx: number, rows: number): void {
  const pat = song.patterns[patIdx];
  pat.length = rows;
  for (const c of pat.channels) c.rows = c.rows.slice(0, rows);
}

describe('shortened pattern survives export + reload', () => {
  it('InStereo! 1.0 fantasi8.is (loaded bytes kept, then from scratch)', async () => {
    for (const fromScratch of [false, true]) {
      const song = parseInStereo1File(bytesOf('public/data/songs/instereo!/fantasi8.is'), 'fantasi8.is')!;
      expect(song.songPositions.length).toBeGreaterThan(2);
      const want = lengths(song);
      shorten(song, song.songPositions[1], 10);
      want[1] = 10;
      if (fromScratch) { delete song.inStereo1FileData; delete song.uadeEditableFileData; delete song.nuadeFileData; }
      const out = await exportInStereo1(song);
      const again = parseInStereo1File(new Uint8Array(await out.data.arrayBuffer()), 'x.is')!;
      expect(lengths(again)).toEqual(want);
    }
  });

  it('AMOS Music Bank templates/amosMusicBank.abk', async () => {
    const song = await parseAMOSMusicBankFile(abOf(bytesOf('public/templates/amosMusicBank.abk')), 'amosMusicBank.abk');
    const want = song.patterns.map((p) => p.length);
    shorten(song, 0, 24);
    want[0] = 24;
    const again = await parseAMOSMusicBankFile(exportAMOSMusicBank(song), 'x.abk');
    expect(again.patterns.map((p) => p.length)).toEqual(want);
  });

  it('CDFM Composer 670 amnesia_credits.c67', async () => {
    const song = parseCDFM67File(bytesOf('public/data/songs/composer-670-cdfm/amnesia_credits.c67'), 'amnesia_credits.c67')!;
    const p = song.songPositions[0];
    const want = song.patterns.map((pat) => pat.length);
    shorten(song, p, 20);
    want[p] = 20;
    const out = await exportCDFM67(song);
    const again = parseCDFM67File(new Uint8Array(await out.data.arrayBuffer()), 'x.c67')!;
    expect(again.patterns.map((pat) => pat.length)).toEqual(want);
  });

  it('ProTracker MOD break the box.mod (pattern break on the last row)', async () => {
    const song = await parseMODFile(abOf(bytesOf('public/data/songs/mod/break the box.mod')), 'break the box.mod');
    const p = song.songPositions[0];
    const want = song.patterns.map((pat) => pat.length);
    shorten(song, p, 24);
    want[p] = 24;
    const out = await exportSongToMOD(song);
    const again = await parseMODFile(await out.blob.arrayBuffer(), 'x.mod');
    expect(again.patterns.map((pat) => pat.length)).toEqual(want);
  });

  it('SidMon II bruno_time.sid2 (a resized pattern is built from the song, its length on row 0)', async () => {
    const song = await parseSidMon2File(abOf(bytesOf('public/data/songs/sidmon-2/bruno_time.sid2')), 'bruno_time.sid2');
    setGridBaseline(baselineOf(song.patterns));
    const p = song.songPositions[0];
    const want = song.patterns.map((pat) => pat.length);
    shorten(song, p, 32);
    want[p] = 32;
    const again = await parseSidMon2File(await exportSidMon2File(song), 'x.sid2');
    expect(again.patterns.map((pat) => pat.length)).toEqual(want);
  });

  // 64-row formats ending a short pattern on a pattern break; the grid baseline is set as applySong does at load.
  const breakCases: [string, string, (b: ArrayBuffer, n: string) => Promise<TrackerSong> | TrackerSong, (s: TrackerSong) => Promise<ArrayBuffer>][] = [
    ['Scream Tracker Music Interface Kit futurebrain.stx', 'public/data/songs/screamtracker-stmik/futurebrain.stx', parseSTXFile, async (s) => abOf((await exportSTX(s)).data)],
    ['UltraTracker seasons.ult', 'public/data/songs/ultra-tracker/seasons.ult', parseULTFile, async (s) => abOf((await exportULT(s)).data)],
    ['TCB Tracker cannonfodder.tcb', 'public/data/songs/tcb-tracker/cannonfodder.tcb', parseTCBTrackerFile, async (s) => (await exportTCBTracker(s)).data.arrayBuffer()],
    ['Dynamic Studio DSm templates/dsm_dyn.dsm (no real song in public/data/songs)', 'public/templates/dsm_dyn.dsm', parseDSMFile, async (s) => (await exportDSMDyn(s)).data.arrayBuffer()],
    ['PolyTracker rew_vibr.ptm', 'public/data/songs/protracker-iff/rew_vibr.ptm', parsePTMFile, async (s) => abOf((await exportPTM(s)).data)],
    ['XMF templates/xmf.xmf (no real song in public/data/songs)', 'public/templates/xmf.xmf', (b, n) => { const s = parseXMFFile(new Uint8Array(b), n); if (!s) throw new Error('XMF parse failed'); return s; }, async (s) => (await exportXMF(s)).data.arrayBuffer()],
    ['Images Music System chip5.ims', 'public/data/songs/images-music-system/chip5.ims', parseIMSFile, async (s) => (await exportIMS(s)).data.arrayBuffer()],
  ];
  for (const [label, path, parse, write] of breakCases) {
    it(`${label} (pattern break on the last row)`, async () => {
      const name = path.split('/').pop()!;
      const song = await parse(abOf(bytesOf(path)), name);
      setGridBaseline(baselineOf(song.patterns));
      const p = song.songPositions[0];
      const want = song.patterns.map((pat) => pat.length);
      // 12 rows: rew_vibr.ptm already breaks on row 15 of its first pattern.
      shorten(song, p, 12);
      want[p] = 12;
      const again = await parse(await write(song), name);
      expect(again.patterns.map((pat) => pat.length)).toEqual(want);
    });
  }
});
