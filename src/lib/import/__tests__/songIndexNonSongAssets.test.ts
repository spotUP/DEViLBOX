/**
 * The jukebox row "deflemask / CrazySoundEnginer" did not load: the folder's
 * 42 .dmf songs are detected (dmf row), but its four .zip archives (and
 * DevEd's .dmw wavetable, MegaSphere's .fdm patch) were offered as an
 * undetected row. Assets are not songs; the index must not list them.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isNonSongAsset, isWorkbenchToolIcon, partnerlessFilesIn } from '../companionResolver';
import { repoRoot } from './furnaceFileOpsWasmHarness';

describe('song index lists no DefleMask assets as songs', () => {
  it('classifies archives, wavetables and patches in the DefleMask corpus as assets', () => {
    expect(isNonSongAsset('deflemask/CrazySoundEnginer/NARC VGMS.zip')).toBe(true);
    expect(isNonSongAsset('deflemask/DevEd/perfume.dmw')).toBe(true);
    expect(isNonSongAsset('deflemask/MegaSphere/font.fdm')).toBe(true);
  });
  it('still treats modules, and zip songs of other formats, as songs', () => {
    expect(isNonSongAsset('deflemask/DevEd/7_grand_cop.dmf')).toBe(false);
    expect(isNonSongAsset('Sonix_Music_Driver/x/smus.be.zip')).toBe(false);
  });
  it('index.json has no undetected deflemask row', () => {
    const idx = JSON.parse(readFileSync(join(repoRoot, 'public/data/songs/index.json'), 'utf8')) as {
      entries: { label: string; formatKey: string | null; files: string[] }[];
    };
    const bad = idx.entries.filter((e) => e.formatKey === null && e.files.some((f) => f.includes('/deflemask/')));
    expect(bad.map((e) => e.label)).toEqual([]);
  });

  // Census 2026-12-12: nsf/!Composer Notes!.doc and richard-joseph/bob4.ins were indexed and failed as UADE ret=-1.
  it('treats rip-set documents and lone instrument banks as non-songs', () => {
    expect(isNonSongAsset('nsf/!Composer Notes!.doc')).toBe(true);
    expect(isNonSongAsset('nsf/!NSF MASTER LIST!.xlsx')).toBe(true);
    expect(isNonSongAsset('nsf/Development/Documents/x.docx')).toBe(true);
    expect([...partnerlessFilesIn({ siblings: ['bob4.ins', 'blob.sng', 'blob.ins', 'ins.tune'] })].sort())
      .toEqual(['bob4.ins', 'ins.tune']);
  });
  it('files.json lists no .doc/.xls or .ins file', () => {
    const files = (JSON.parse(readFileSync(join(repoRoot, 'public/data/songs/files.json'), 'utf8')) as { files: [string, string | null][] }).files;
    expect(files.map(([p]) => p).filter((p) => /\.(docx?|xlsx?|ins)$|\/ins\.[^/]+$/i.test(p))).toEqual([]);
  });

  // Census 2026-12-13: nsf DPCM samples (.dmc, detected as ASAP), .wav recordings and the appetizer readme were indexed.
  it('treats audio recordings, NES DPCM samples and text notes as non-songs', () => {
    expect(isNonSongAsset('nsf/Family Trainer - Aerobics Studio Sample 1.wav')).toBe(true);
    expect(isNonSongAsset('nsf/!DPCM Sample Collection!/00.dmc')).toBe(true);
    expect(isNonSongAsset('asap/song.dmc')).toBe(false);
    const files = (JSON.parse(readFileSync(join(repoRoot, 'public/data/songs/files.json'), 'utf8')) as { files: [string, string | null][] }).files;
    expect(files.map(([p]) => p).filter((p) => /\.(wav|flac|mp3|cpp|h)$|^\/data\/songs\/nsf\/.*\.dmc$|\/Bitte Lesen !$/i.test(p))).toEqual([]);
  });

  // Owner 2026-12-13: Klassik SPINO.b) has blanked instrument names and can never open.
  it('drops the damaged SMUS save Klassik SPINO.b) from the index', () => {
    expect(isNonSongAsset('appetizer/lieder/Klassik SPINO.b)')).toBe(true);
    const files = (JSON.parse(readFileSync(join(repoRoot, 'public/data/songs/files.json'), 'utf8')) as { files: [string, string | null][] }).files;
    expect(files.some(([p]) => p.endsWith('/Klassik SPINO.b)'))).toBe(false);
  });

  // Owner 2026-12-13: four Sonix zips are truncated (unzip -t fails) and can never open.
  it('drops the truncated Sonix zips from the index', () => {
    const truncated = [
      'sonix-music-driver/Bernie_Whang_&_Brian_Howarth_&_Nigel_Spencer/Bo_Jackson_Baseball/smus.mmhasami.zip',
      'sonix-music-driver/Bill_Williams_&_Bob_Lindstrom_&_Larry_Garner/Rocket_Ranger/smus.Rocket_Ranger_SxTO.zip',
      'sonix-music-driver/Bill_Williams_&_Bob_Lindstrom_&_Larry_Garner/Rocket_Ranger/smus.Rocket_Ranger_SxWN.zip',
      'sonix-music-driver/Bill_Williams_&_Bob_Lindstrom_&_Larry_Garner/Rocket_Ranger/smus.Rocket_Ranger_SxZP.zip',
    ];
    for (const p of truncated) expect(isNonSongAsset(p)).toBe(true);
    expect(isNonSongAsset('sonix-music-driver/Bill_Williams_&_Bob_Lindstrom_&_Larry_Garner/Rocket_Ranger/smus.Rocket_Ranger_SxAE.zip')).toBe(false);
    const files = (JSON.parse(readFileSync(join(repoRoot, 'public/data/songs/files.json'), 'utf8')) as { files: [string, string | null][] }).files;
    expect(files.filter(([p]) => truncated.some((t) => p.endsWith(t)))).toEqual([]);
  });

  // Owner 2026-12-13: three Karl Morton .mus files are an unknown DOS game-driver format with no player.
  it('drops the three unidentified Karl Morton .mus files from the index', () => {
    const mus = ['karl-morton/boogie.mus', 'karl-morton/comic.mus', 'karl-morton/doink.mus'];
    for (const p of mus) expect(isNonSongAsset(p)).toBe(true);
    const files = (JSON.parse(readFileSync(join(repoRoot, 'public/data/songs/files.json'), 'utf8')) as { files: [string, string | null][] }).files;
    expect(files.filter(([p]) => mus.some((m) => p.endsWith(m)))).toEqual([]);
  });

  // Census 2026-12-12: appetizer/Appetizer (the editor's hunk executable, WBTOOL icon) was the dir's first "song".
  it('skips a Workbench program beside the songs', () => {
    const icon = (n: string) => new Uint8Array(readFileSync(join(repoRoot, 'public/data/songs/appetizer', n)));
    expect(isWorkbenchToolIcon(icon('Appetizer.info'))).toBe(true);
    expect(isWorkbenchToolIcon(icon('Lieder.info'))).toBe(false);
    const files = (JSON.parse(readFileSync(join(repoRoot, 'public/data/songs/files.json'), 'utf8')) as { files: [string, string | null][] }).files;
    expect(files.some(([p]) => p === '/data/songs/appetizer/Appetizer')).toBe(false);
    expect(files.some(([p]) => p === '/data/songs/appetizer/lieder/Pop.song')).toBe(true);
  });
});
