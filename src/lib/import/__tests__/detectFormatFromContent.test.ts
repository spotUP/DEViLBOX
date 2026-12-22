/**
 * One extension, two formats: the content decides, and the loader, the song
 * index and the headless sweep all ask the same function.
 *
 * 2026-10-05 broken-formats sweep: 16 GoatTracker songs were indexed as
 * Zound Monitor (the prefix format's extension form matched first) and
 * rendered through UADE, which refused them; Digital Tracker and Imago
 * Orpheus modules went to AdPlug ("AdPlug could not load"); PiyoPiyo went to
 * the PC-98 PMD parser. Real corpus files throughout.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { detectFormat, detectFormatFromContent } from '../FormatRegistry';
import { songFile } from '@/test/songPath';
// static: a dynamic import inside the test body loads the whole parser graph under its timeout
import { isUADEExclusiveFile, detectNativeFormat } from '../prepareModuleImport';

const SONGS = join(process.cwd(), 'public/data/songs');
// bare file name: resolved through songFile() wherever its format directory is
const songAt = (rel: string): string => (rel.includes('/') ? join(SONGS, rel) : songFile(rel));
const head = (rel: string): Uint8Array => new Uint8Array(readFileSync(songAt(rel))).subarray(0, 128);
const keyOf = (rel: string): string | undefined => detectFormatFromContent(rel.split('/').pop()!, head(rel))?.key;

describe('detectFormatFromContent', () => {
  it('an Ace Tracker module (AM01) named tiny.am is not Sonix TINY and never reaches UADE', () => {
    const rel = 'ace-tracker/tiny.am';
    expect(detectFormat('tiny.am')?.key).toBe('iffSmus'); // the `tiny.` name rule alone
    expect(keyOf(rel)).toBeUndefined();
    expect(isUADEExclusiveFile('tiny.am', head(rel))).toBe(false);
    expect(detectNativeFormat('tiny.am', head(rel))).toBeNull();
  });
  it('a GoatTracker .sng is GoatTracker, not Zound Monitor', () => {
    const rel = 'goat-tracker-ultra/LMan/$3LMan-SID-Chip-Club-Menu.sng';
    expect(detectFormat('$3LMan-SID-Chip-Club-Menu.sng')?.key).toBe('zoundMonitor'); // by name alone
    expect(keyOf(rel)).toBe('goatTracker');
  });
  it('Digital Tracker (D.T.) and Imago Orpheus (IM10) are not AdPlug', () => {
    expect(keyOf('digital-tracker-dtm/sonic subspace.dtm')).toBe('dtm');
    expect(keyOf('astaris.imf')).toBe('imagoOrpheus');
  });
  it('PiyoPiyo (PMD magic) is not PC-98 PMD, and names itself', () => {
    expect(keyOf('studio-pixel---piyopiyo/obj0176-1.pmd')).toBe('piyoPiyo');
    expect(detectFormat('song.pmd')?.key).toBe('pmd');
  });
  it('StoneTracker, TFM Music Maker and Composer 670 resolve by name', () => {
    expect(keyOf('stonetracker/hypnosphere.spm')).toBe('stoneTracker');
    expect(keyOf('tfm-music-maker/rainstorm.tfe')).toBe('tfmMusicMaker');
    expect(keyOf('composer-670-cdfm/amnesia_credits.c67')).toBe('cdfm67');
    // .670 is a different Composer 670 layout the CDFM67 replayer cannot read (65abac584)
    expect(keyOf('composer-670-cdfm/black glass ][ - muzik0.670')).not.toBe('cdfm67');
  });
  it('FM Tracker goes to libopenmpt: no native parser, not UADE', () => {
    const fmt = detectFormatFromContent('fm dance.fmt', head('fm-tracker/fm dance.fmt'));
    expect(fmt?.key).toBe('fmTracker');
    expect(fmt?.nativeParser).toBeUndefined();
    expect(fmt?.libopenmptFallback).toBe(true);
  });
  it('Atari SNDH named .snd is SNDH, and the import does not hand it to UADE', () => {
    expect(keyOf('sndh/mad_max/jochen.snd')).toBe('sndh');
    expect(isUADEExclusiveFile('jochen.snd', head('sndh/mad_max/jochen.snd'))).toBe(false);
    // ...and it has a native route, so the import does not fall to libopenmpt
    // ("Failed to load module: ptr").
    expect(detectNativeFormat('jochen.snd', head('sndh/mad_max/jochen.snd'))?.key).toBe('sndh');
    // An Amiga .snd without the SNDH header still goes to UADE.
    expect(isUADEExclusiveFile('tune.snd', new Uint8Array(64))).toBe(true);
  });
  it('a Maniacs of Noise .mon stays Maniacs of Noise; a MONOTONE .mon is told apart by its header', () => {
    expect(detectFormat('gyroscope.mon')?.key).toBe('maniacsOfNoise'); // by name alone
    expect(keyOf('gyroscope.mon')).toBe('maniacsOfNoise');
    expect(detectFormat('PRELUDE.MON')?.key).toBe('maniacsOfNoise'); // the name cannot tell them apart
    const prelude = new Uint8Array(readFileSync(join(process.cwd(), 'src/lib/import/__tests__/fixtures/monotone/PRELUDE.MON')));
    expect(detectFormatFromContent('PRELUDE.MON', prelude.subarray(0, 128))?.key).toBe('monotone');
  });
  it('a name with no collision keeps its name-only answer', () => {
    expect(keyOf('mdat.turrican_bonus')).toBe(detectFormat('mdat.turrican_bonus')?.key);
  });
  // Live: the only real ChipTracker song in the corpus is named .mod; the
  // MOD parser refused it (KRIS sits at 952, not M.K. at 1080) and OpenMPT
  // failed, so it never opened.
  it('a .mmdc song is MMDC (its native parser), not OctaMED', () => {
    // .mmdc was in the OctaMED extension list, so registry callers (gridVsPaula, engine picker) saw no MMDC parser
    expect(keyOf('octamed-mmdc/captain planet and the planeteers - title.mmdc')).toBe('mmdc');
    expect(detectFormat('mmdc.captain planet')?.key).toBe('mmdc');
  });

  it('a Medley .mso (MSOB) is the medley entry, not the UADE-only prefix entry of the same format', () => {
    expect(detectFormat('combat.mso')?.key).toBe('uade_mso'); // by name alone
    expect(keyOf('medley/combat.mso')).toBe('medley');
  });

  it('a ChipTracker song named .mod (KRIS at 952) is KRIS, a ProTracker .mod stays MOD', () => {
    const whole = (rel: string): Uint8Array => new Uint8Array(readFileSync(songAt(rel)));
    expect(detectFormatFromContent('chuckrock.mod', whole('chiptracker/chuck rock - chuckrock.mod'))?.key).toBe('kris');
    expect(detectFormatFromContent('shortsong1.mod', whole('shortsong1.mod'))?.key).toBe(detectFormat('shortsong1.mod')?.key);
  });
});
