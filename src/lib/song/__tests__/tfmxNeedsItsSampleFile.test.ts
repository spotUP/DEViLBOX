/**
 * Regression 2026-12-23: mdat.monkey island dropped without smpl.monkey island opened, and failed only at play with
 * "tfmx_load_module failed: -3". The opener names the missing file; with both files the samples reach the song.
 */
import { readFileSync } from 'node:fs';
import { describe, it, expect, vi } from 'vitest';
import { missingTfmxSamplesNotice } from '@/lib/import/companionResolver';
import { pickCompanionsFromDrop } from '@/lib/import/companionDrop';
import { setDevilboxAudioContext } from '@/utils/audio-context';
import { openSong } from '../openSong';

vi.mock('@/engine/ToneEngine', () => {
  const engine = {
    releaseAll: vi.fn(), disposeAllInstruments: vi.fn(), preloadInstruments: vi.fn(async () => {}),
    invalidateInstrument: vi.fn(), setBPM: vi.fn(), ensureInstrumentReady: vi.fn(),
  };
  return { getToneEngine: () => engine };
});
vi.mock('@/lib/modland/ModlandDetector', () => ({ checkModlandFile: vi.fn(async () => ({ found: true })), markKnownSource: vi.fn(), isKnownSource: () => true }));
// The deck's UADE engine needs a real audio graph; a native TFMX parse never calls it.
vi.mock('@engine/uade/UADEEngine', () => ({ UADEEngine: { getDeckInstance: () => ({}), hasInstance: () => false } }));
vi.mock('@/lib/songdb', () => ({ computeSongDBHash: () => '', lookupSongDB: async () => null }));

setDevilboxAudioContext({ sampleRate: 44100, currentTime: 0 } as unknown as AudioContext);

const file = (name: string): File => new File([new Uint8Array(readFileSync(`public/data/songs/tfmx/${name}`))], name);
const mdat = file('mdat.monkey island');
const smpl = file('smpl.monkey island');
const head = (text: string): Uint8Array => new TextEncoder().encode(text.padEnd(16, '\0'));

describe('a TFMX tune without its sample file', () => {
  it('is refused at import, in the tracker and on a deck, and the notice names the file', async () => {
    const tracker = await openSong({ kind: 'file', file: mdat }, { origin: 'mcp' });
    const deck = await openSong({ kind: 'file', file: mdat }, { origin: 'dj', target: { deck: 'B' } });
    for (const r of [tracker, deck]) {
      expect(r).toMatchObject({ ok: false, error: 'mdat.monkey island: missing sample file smpl.monkey island. Open both files together.' });
    }
  });

  it('opens with both files, samples included', async () => {
    const picked = pickCompanionsFromDrop(mdat, [smpl]).files;
    const companions = new Map(await Promise.all(picked.map(async (p) => [p.key, await p.file.arrayBuffer()] as const)));
    const r = await openSong({ kind: 'file', file: mdat, companions }, { origin: 'dj', target: { deck: 'B' } });
    if (!r.ok) throw new Error(r.error);
    expect(r.song.tfmxSmplData?.byteLength).toBe(smpl.size);
  });

  it('leaves files that hold their own samples, and other formats, alone', () => {
    for (const magic of ['TFMXPAK ', 'TFHD', 'TFMX-MOD', 'MMD1']) expect(missingTfmxSamplesNotice('mdat.x', head(magic))).toBeNull();
    for (const magic of ['TFMX-SONG ', 'tfmxsong', 'TFMX ']) expect(missingTfmxSamplesNotice('mdat.x', head(magic))).toContain('smpl.x');
    expect(missingTfmxSamplesNotice('x.mdat', head('TFMX-SONG '), ['dir/x.smpl'])).toBeNull();
  });
});
