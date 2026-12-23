/**
 * Formats without a player (2026-12-23): opening one says so by name, on the import path and on the DJ path
 * (parseModuleToSong alone), and the jukebox row carries the format's name.
 * Players that exist elsewhere: thoughts/shared/research/missing-players-2026-12-23.md
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import { classifySong } from '@/lib/song/openSong';
import { FORMAT_REGISTRY, detectFormatFromContent, noPlayerNotice } from '../FormatRegistry';
import { FormatRefusedError } from '../FormatRefusedError';
import type { UADEEngine, UADEMetadata } from '@engine/uade/UADEEngine';
import { parseUADEFile } from '../formats/UADEParser';
import { parseModuleToSong } from '../parseModuleToSong';
import { prepareModuleImport } from '../prepareModuleImport';

const SONGS = 'public/data/songs';
const real = (path: string): Uint8Array<ArrayBuffer> => new Uint8Array(readFileSync(join(SONGS, path)));

/** public/data/songs/nsf is not in git, so its three kinds are also built here from their structure. */
const words = (...values: number[]): number[] => values.flatMap((v) => [v >>> 24, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]);
const gsf = new Uint8Array([0x50, 0x53, 0x46, 0x22, ...new Array(60).fill(0)]);
const sequence = new Uint8Array(45 + 6 * 3);
sequence.set([0, 2, ...words(3)]);
const bank = new Uint8Array(400);
bank.set(words(...Array.from({ length: 32 }, (_, i) => (i < 4 ? 200 + i : 0xffffffff))));

describe('a song without a player is refused by name', () => {
  it.each([
    ['boogie.mus', () => real('karl-morton/boogie.mus'), 'karlMorton', /no player/],
    ['comic.mus', () => real('karl-morton/comic.mus'), 'karlMorton', /no player/],
    ['doink.mus', () => real('karl-morton/doink.mus'), 'karlMorton', /no player/],
    ['GHSC1.SEQ', () => sequence, 'atariSequence', /Atari ST sequencer/],
    ['GHSC1.ALL', () => bank, 'atariSequence', /Atari ST sequencer/],
  ] as const)('%s', async (name, read, key, reason) => {
    const file = new File([read()], name);
    expect(detectFormatFromContent(name.toLowerCase(), read())?.key).toBe(key);
    expect(await classifySong(file)).toBe('module');
    for (const opened of [prepareModuleImport(file), parseModuleToSong(file)]) {
      const error = await opened.then(() => null, (e: unknown) => e);
      expect(error).toBeInstanceOf(FormatRefusedError);
      expect((error as Error).message).toMatch(reason);
      expect((error as Error).message).toContain(name);
    }
  });

  // Only the whole file shows that a Music Maker song does not decode, so the import refuses it, not the 128-byte look before it.
  it.each([
    ['cut.mm8', 'musicmaker-v8/house2.mm8', (b: Uint8Array) => b.slice(0, 60), /song data is missing or cut off/],
    ['cut.mm4', 'music-maker-4v/easystyleofmsx.mm4', (b: Uint8Array) => b.slice(0, 60), /song data is missing or cut off/],
    ['noise.mm8', 'musicmaker-v8/house2.mm8', (b: Uint8Array) => b.map((x, i) => (i < 24 ? x : 0xff)), /cannot be read/],
    ['other.mm4', 'music-maker-4v/easystyleofmsx.mm4', (b: Uint8Array) => b.map((x, i) => (i === 11 ? 0x34 : x)), /file type MMV4 is not known/],
  ] as const)('%s, a Music Maker song that does not decode', async (name, source, damage, reason) => {
    const file = new File([damage(real(source)) as Uint8Array<ArrayBuffer>], name);
    const error = await parseModuleToSong(file).then(() => null, (e: unknown) => e);
    expect(error).toBeInstanceOf(FormatRefusedError);
    expect((error as Error).message).toMatch(reason);
    expect((error as Error).message).toContain(name);
  });

  // UADE accepts any bytes under the packed-module name the fallback gives an untagged .mod, so these opened as one empty pattern.
  it('polly rock.mod is a PollyTracker song, not a module', async () => {
    const error = await parseModuleToSong(new File([real('pollytracker/polly rock.mod')], 'polly rock.mod')).then(() => null, (e: unknown) => e);
    expect(error).toBeInstanceOf(FormatRefusedError);
    expect((error as Error).message).toMatch(/polly rock\.mod: a PollyTracker song from the Commodore 64/);
  }, 60_000);

  // UADE needs an AudioContext, so its answer is given here as measured on the real engine.
  it.each([
    ['type: Protracker compatible', 'hello there, '.repeat(2400), true],
    ['type: Unic Tracker', 'hello there, '.repeat(2400), false],
    ['type: Protracker compatible', `${'\0'.repeat(1080)}M.K.${'\0'.repeat(1024)}`, false],
  ])('a mod_comp file UADE calls "%s" (%#) is refused only without packer and tag', async (formatName, text, refused) => {
    const meta: UADEMetadata = { player: 'PTK-Prowiz', formatName, minSubsong: 0, maxSubsong: 0, subsongCount: 1 };
    const engine = { ready: () => Promise.resolve() } as unknown as UADEEngine;
    const buffer = new TextEncoder().encode(text).buffer;
    const error = await parseUADEFile(buffer, 'mod_comp.letter', 'classic', 0, meta, undefined, engine).then(() => null, (e: unknown) => e);
    expect(error instanceof FormatRefusedError).toBe(refused);
    if (refused) expect((error as Error).message).toMatch(/^letter: this is not a module/);
  });

  it('still opens a packed module without a tag', async () => {
    const song = await parseModuleToSong(new File([real('unic-tracker/african dreams.unic')], 'african dreams.mod'));
    expect(song.patterns.length).toBeGreaterThan(0);
  }, 60_000);

  it('a .gsflib alone is a library, not a song', () => {
    expect(noPlayerNotice('AGB-AI2E-USA.gsflib', gsf)).toMatch(/library of a Game Boy Advance set/);
    expect(noPlayerNotice('AGB-AI2E-USA-0001.minigsf', gsf)).toBeNull();
    expect(detectFormatFromContent('agb-ai2e-usa-0001.minigsf', gsf)?.key).toBe('gsf');
    expect(detectFormatFromContent('agb-ai2e-usa.gsflib', gsf)).toBeNull();
  });

  it('leaves other files with these extensions alone', () => {
    for (const name of ['a.seq', 'a.all', 'a.cal', 'a.mus', 'a.gsf', 'a.fmt']) {
      expect(noPlayerNotice(name, new Uint8Array(400))).toBeNull();
    }
    expect(detectFormatFromContent('a.cal', new Uint8Array(400))).toBeNull();
    expect(detectFormatFromContent('fm dance.fmt', real('fm-tracker/fm dance.fmt'))?.key).toBe('fmTracker');
    expect(noPlayerNotice('acid pattern 1.seq', real('behringer-td-3/Acid Pattern 1.seq'))).toBeNull();
  });

  const NSF = join(SONGS, 'nsf');
  // The folder itself is tracked, the collection in it is not: a clean checkout has the folder and none of these files.
  const files = existsSync(NSF) ? readdirSync(NSF, { recursive: true, encoding: 'utf8' }).filter((f) => /\.(minigsf|seq|all)$/i.test(f)) : [];
  it.skipIf(files.length === 0)('names every sequencer and GSF file of the local collection', () => {
    const unnamed = files.filter((f) => !['gsf', 'atariSequence'].includes(detectFormatFromContent(f.toLowerCase(), real(join('nsf', f)))?.key ?? ''));
    expect(files.length).toBeGreaterThan(300);
    expect(unnamed).toEqual([]);
  });

  it('has a registry name for each', () => {
    expect(FORMAT_REGISTRY.find((f) => f.key === 'atariSequence')?.description).toMatch(/no player yet/);
  });
});
