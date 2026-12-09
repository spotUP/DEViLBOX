/**
 * ZOUNDMON-INS-DIALOG (owner 2026-12-09): opening zoundmonitor/sonjavanveen.sng
 * warned "Missing companion file (sonjavanveen.ins)" and loaded no samples.
 * The .ins partner was expected from the NAME (every .sng), but only Richard
 * Joseph content takes one (U4.5); Zound Monitor keeps its samples in Samples/,
 * beside the song or beside its directory (modland: AJ/x.sng + Samples/).
 * A song index older than the folder hid Samples/, and the server was never
 * asked because the fallback keyed on the (wrong) .ins expectation.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expectedCompanionNames, listingFromRelativePaths, modlandListing, resolveCompanions } from '../companionResolver';
import { detectFormatFromContent, isSupportedByHeader } from '../FormatRegistry';
import { gatherCompanions, type CompanionIO } from '../companionFetch';
import { needsCompanionPrompt } from '../../song/importChoice';

const ZM = join(process.cwd(), 'public/data/songs/zoundmonitor');
const zmSong = readFileSync(join(ZM, 'AJ/sonjavanveen.sng'));
const rjSong = readFileSync(join(process.cwd(), 'public/data/songs/richard-joseph/cannon fodder (intro).sng'));
// The modland set's shared Samples/ (lower-case names, some with a size suffix): the 7 this song uses plus others.
const USED_FILES = ['awcpiano1', 'bongo1 2206', 'claps1', 'digdug', 'shamus', 'sinecz', 'woodblock'];
const samples = [...USED_FILES, 'bass2', 'bigbang.smp', 'hihat1', 'funbass'];
const USED = USED_FILES.map((n) => `Samples/${n}`);
const head = (b: Buffer) => new Uint8Array(b.buffer, b.byteOffset, 128);
const buf = (b: Buffer) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;

describe('a Zound Monitor .sng never expects a .ins', () => {
  it('expects .ins only for Richard Joseph content', () => {
    expect(expectedCompanionNames('sonjavanveen.sng', head(zmSong))).toEqual([]);
    expect(expectedCompanionNames('sonjavanveen.sng')).toEqual([]);
    expect(expectedCompanionNames('cannon fodder (intro).sng', head(rjSong))).toEqual(['cannon fodder (intro).ins']);
  });

  it('a stale index without Samples/ falls back to the server listing and gathers the parent Samples/', async () => {
    const reads: string[] = [];
    const io: CompanionIO = {
      listing: async () => ({ siblings: ['sonjavanveen.sng', 'hittheroad.sng'] }),
      freshListing: async () => ({ siblings: ['sonjavanveen.sng', 'hittheroad.sng'], subdirs: { AJSong: [] }, parentSamples: samples }),
      read: async (p) => { reads.push(p); return new Uint8Array([1]).buffer; },
    };
    const found = await gatherCompanions('sonjavanveen.sng', 'songs/zoundmonitor/AJ/', buf(zmSong), io);
    // Only the slots the song's sample table names, not the whole shared folder.
    expect([...found.keys()].sort()).toEqual(USED);
    expect(reads).toContain('songs/zoundmonitor/AJ/../Samples/awcpiano1');
    expect(needsCompanionPrompt('sonjavanveen.sng', found.size, head(zmSong))).toBe(false);
  });

  it('a lowercase samples/ folder matches, beside the song or one level up', () => {
    expect(resolveCompanions('x.sng', { siblings: ['x.sng'], subdirs: { samples: ['bass2'] } }).companions).toEqual(['samples/bass2']);
    const up = resolveCompanions('x.sng', { siblings: ['x.sng'], parentSamples: ['bass2'], parentSamplesDir: 'samples' });
    expect(up.companions).toEqual(['Samples/bass2']);
    expect(up.sources['Samples/bass2']).toBe('../samples/bass2');
  });

  it('modland: a .sng in an author folder lists the set\'s Samples/ one level up', async () => {
    const tree: Record<string, string[]> = {
      'pub/modules/Zoundmonitor/AJ': ['sonjavanveen.sng'],
      'pub/modules/Zoundmonitor/Samples': samples,
    };
    const listing = await modlandListing('pub/modules/Zoundmonitor/AJ/', async (d) => tree[d] ?? []);
    expect(listing?.parentSamples).toEqual(samples);
    const io: CompanionIO = { listing: async () => listing, read: async () => new Uint8Array([1]).buffer };
    const found = await gatherCompanions('sonjavanveen.sng', 'pub/modules/Zoundmonitor/AJ/', buf(zmSong), io);
    expect([...found.keys()].sort()).toEqual(USED);
  });

  // ZOUNDMON-AJSONG: modland names AJ/AJSong/AJSong without .sng; its samples sit in its own lowercase samples/.
  describe('an extensionless song (AJ/AJSong/AJSong) with its own samples/', () => {
    const ajSong = readFileSync(join(ZM, 'AJ/AJSong/AJSong'));
    const ajSamples = readdirSync(join(ZM, 'AJ/AJSong/samples')).filter((f) => !f.startsWith('.'));

    it('is Zound Monitor by content, not by name', () => {
      expect(detectFormatFromContent('AJSong', new Uint8Array(ajSong))?.key).toBe('zoundMonitor');
      expect(isSupportedByHeader(new Uint8Array(ajSong), 'AJSong')).toBe(true);
      expect(isSupportedByHeader(new Uint8Array(ajSong))).toBe(false); // the four-byte tag needs a name with no extension
      expect(detectFormatFromContent('AJSong.mod', new Uint8Array(ajSong))?.key).not.toBe('zoundMonitor');
    });

    it('gathers every sample its table names from samples/ beside it', async () => {
      const io: CompanionIO = {
        listing: async () => listingFromRelativePaths(['AJSong', ...ajSamples.map((f) => `samples/${f}`)]),
        read: async () => new Uint8Array([1]).buffer,
      };
      const found = await gatherCompanions('AJSong', 'songs/zoundmonitor/AJ/AJSong/', buf(ajSong), io);
      expect([...found.keys()].sort()).toEqual(ajSamples.map((f) => `samples/${f}`).sort());
    });

    it('modland lists the lowercase samples/ beside it', async () => {
      const tree: Record<string, string[]> = {
        'pub/modules/Zoundmonitor/AJ/AJSong': ['AJSong', 'samples'],
        'pub/modules/Zoundmonitor/AJ/AJSong/samples': ajSamples,
      };
      const listing = await modlandListing('pub/modules/Zoundmonitor/AJ/AJSong/', async (d) => tree[d] ?? []);
      expect(listing?.subdirs?.samples).toEqual(ajSamples);
      expect(resolveCompanions('AJSong', listing!).companions).toHaveLength(ajSamples.length);
    });
  });
});
