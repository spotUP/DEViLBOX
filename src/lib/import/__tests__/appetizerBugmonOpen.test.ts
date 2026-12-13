// The owner's BugMon (SidMon 1.0 editor saves) and Appetizer (IFF SMUS
// + extensionless 8SVX instruments) songs open through the existing parsers.
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { isSidMon1Format, parseSidMon1File, bugmonToRip } from '@lib/import/formats/SidMon1Parser';
import { isIffSmusFormat, parseIffSmusFile } from '@lib/import/formats/IffSmusParser';
import { isSupportedByHeader } from '@lib/import/FormatRegistry';
import { resolveCompanions } from '@lib/import/companionResolver';
import { gatherCompanions, type CompanionIO } from '@lib/import/companionFetch';
import { pickCompanionsFromDrop } from '@lib/import/companionDrop';

const SONGS = join(process.cwd(), 'public/data/songs');
const ab = (p: string): ArrayBuffer => { const b = readFileSync(p); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };

describe('BugMon editor saves', () => {
  for (const name of ['BOOM', 'MIN F0RSTE', 'SLETTER', 'SOLDIER']) {
    it(`${name} parses as SidMon 1.0`, () => {
      const buf = ab(join(SONGS, 'bugmon', name));
      expect(isSupportedByHeader(new Uint8Array(buf))).toBe(true);
      expect(isSidMon1Format(buf)).toBe(true);
      const song = parseSidMon1File(buf, name);
      expect(song.patterns.length).toBeGreaterThan(0);
      expect(song.songPositions.length).toBeGreaterThan(0);
      const rip = new Uint8Array((song as unknown as { sidmon1WasmFileData: ArrayBuffer }).sidmon1WasmFileData);
      expect([rip[0], rip[1]]).toEqual([0x41, 0xfa]);
    });
  }
  it('an unedited BugMon save exports as the file that was loaded, and a note edit survives the save', async () => {
    const { exportSidMon1 } = await import('@/lib/export/SidMon1Exporter');
    const bytes = async (s: Awaited<ReturnType<typeof exportSidMon1>>) => new Uint8Array(await s.data.arrayBuffer());
    for (const name of ['BOOM', 'MIN F0RSTE', 'SLETTER', 'SOLDIER']) {
      const buf = ab(join(SONGS, 'bugmon', name));
      expect(Array.from(await bytes(await exportSidMon1(parseSidMon1File(buf, name)))), name).toEqual(Array.from(new Uint8Array(buf)));
    }
    const buf = ab(join(SONGS, 'bugmon', 'BOOM'));
    const song = parseSidMon1File(buf, 'BOOM');
    const rows = song.patterns[0].channels.flatMap((c, ch) => c.rows.map((cell, r) => ({ cell, r, ch })));
    const hit = rows.find((x) => (x.cell.note ?? 0) > 0 && (x.cell.note ?? 0) < 90)!;
    hit.cell.note = (hit.cell.note ?? 0) + 1;
    const out = await bytes(await exportSidMon1(song));
    expect(out.length).toBe(buf.byteLength);
    const back = parseSidMon1File(out.slice().buffer, 'BOOM');
    expect(back.patterns[0].channels[hit.ch].rows[hit.r].note).toBe(hit.cell.note);
  });
  it('leaves a real rip unchanged', () => {
    const buf = ab(join(SONGS, 'sidmon-1/anarchy.sid1'));
    expect(bugmonToRip(buf)).toBe(buf);
  });
});

describe('Appetizer songs', () => {
  it('Klassik_A500!.song parses with its 8SVX instruments', async () => {
    const buf = ab(join(SONGS, 'appetizer/lieder/Klassik_A500!.song'));
    expect(isSupportedByHeader(new Uint8Array(buf))).toBe(true);
    expect(isIffSmusFormat(buf)).toBe(true);
    const dir = join(SONGS, 'appetizer/instrumente');
    const companions = new Map(readdirSync(dir).filter((f) => !f.startsWith('.')).map((f) => [`Instruments/${f}`, ab(join(dir, f))] as [string, ArrayBuffer]));
    const song = await parseIffSmusFile(buf, 'Klassik_A500!.song', companions);
    expect(song.patterns.length).toBeGreaterThan(0);
    const withAudio = song.instruments.filter((i) => (i as { sample?: { audioBuffer?: ArrayBuffer } }).sample?.audioBuffer);
    console.log('APPETIZER', song.instruments.map((i) => i.name).join('|'), 'withAudio', withAudio.length);
    expect(withAudio.length).toBeGreaterThan(0);
  });
});

// The song browser and a folder drop find the instruments in `instrumente/`,
// beside the songs' `lieder/` directory, through the one companion resolver.
describe('Appetizer companions', () => {
  const instrDir = join(SONGS, 'appetizer/instrumente');
  const instrFiles = readdirSync(instrDir).filter((f) => !f.startsWith('.'));

  it('resolver: a lieder song registers the 8SVX files of ../instrumente, no .info litter', () => {
    const r = resolveCompanions('Klassik.song', { siblings: ['Klassik.song', 'Klassik_A500!.song'], parentInstruments: { dir: 'instrumente', files: instrFiles } });
    expect(r.companions).toContain('instrumente/Geigen');
    expect(r.companions.some((c) => c.endsWith('.info'))).toBe(false);
    expect(r.sources['instrumente/Geigen']).toBe('../instrumente/Geigen');
  });

  it('song browser: gatherCompanions reads them and the song plays them', async () => {
    const io: CompanionIO = {
      listing: async () => ({ siblings: readdirSync(join(SONGS, 'appetizer/lieder')), parentInstruments: { dir: 'instrumente', files: instrFiles } }),
      read: async (p) => { try { return ab(join(process.cwd(), 'public/data', p)); } catch { return null; } },
    };
    const found = await gatherCompanions('Klassik_A500!.song', 'songs/appetizer/lieder/', undefined, io);
    expect(found.get('instrumente/Geigen')?.byteLength).toBeGreaterThan(0);
    const song = await parseIffSmusFile(ab(join(SONGS, 'appetizer/lieder/Klassik_A500!.song')), 'Klassik_A500!.song', found);
    const withAudio = song.instruments.filter((i) => (i as { sample?: { audioBuffer?: ArrayBuffer } }).sample?.audioBuffer);
    expect(withAudio.length).toBeGreaterThan(0);
  });

  // `Klassik SPINO.b)` is a SMUS save whose name says nothing: its header claims the instruments (census row 1574).
  it('a SMUS save under any name gets ../instrumente by its header', async () => {
    const name = 'Klassik SPINO.b)';
    const bytes = ab(join(SONGS, 'appetizer/lieder', name));
    expect(resolveCompanions(name, { siblings: [name], parentInstruments: { dir: 'instrumente', files: instrFiles } }).companions).toEqual([]);
    const io: CompanionIO = {
      listing: async () => ({ siblings: readdirSync(join(SONGS, 'appetizer/lieder')), parentInstruments: { dir: 'instrumente', files: instrFiles } }),
      read: async (p) => { try { return ab(join(process.cwd(), 'public/data', p)); } catch { return null; } },
    };
    const found = await gatherCompanions(name, 'songs/appetizer/lieder/', bytes, io);
    expect(found.get('instrumente/Geigen')?.byteLength).toBeGreaterThan(0);
    // Its INS1 names are blanked (first byte NUL), so no instrument file matches; the score itself still parses.
    expect((await parseIffSmusFile(bytes, name, found)).patterns.length).toBeGreaterThan(0);
  });

  it('folder drop of appetizer/: instruments kept, other songs left out', () => {
    const f = (rel: string): File => { const file = new File([new Uint8Array([1])], rel.split('/').pop()!); Object.defineProperty(file, 'webkitRelativePath', { value: rel }); return file; };
    const main = f('appetizer/lieder/Klassik.song');
    const dropped = [f('appetizer/lieder/Klassik_A500!.song'), f('appetizer/instrumente/Geigen'), f('appetizer/instrumente/Geigen.info')];
    expect(pickCompanionsFromDrop(main, dropped).files.map((p) => p.key)).toEqual(['instrumente/Geigen']);
  });
});
