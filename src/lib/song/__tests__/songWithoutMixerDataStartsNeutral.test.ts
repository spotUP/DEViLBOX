/**
 * A song without mixer data opens with a neutral mixer (MIXER-LEVELS-INHERITED, 2026-12-23): it kept
 * the volume, pan and dub shape of the song before it. A song's own mixer data and the restored
 * session keep theirs, and another tune of the same file keeps the user's mixer.
 */
import { beforeAll, beforeEach, describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const heard = vi.hoisted(() => ({ db: new Map<number, number>(), pan: new Map<number, number>(), mute: new Map<number, boolean>() }));
vi.mock('@/engine/ToneEngine', () => {
  const engine = new Proxy({
    setMixerChannelVolume: (ch: number, db: number) => { heard.db.set(ch, db); },
    setMixerChannelPan: (ch: number, pan: number) => { heard.pan.set(ch, pan); },
    setChannelMute: (ch: number, muted: boolean) => { heard.mute.set(ch, muted); },
  } as Record<string, unknown>, { get: (t, k) => t[k as string] ?? (() => Promise.resolve()) });
  return { getToneEngine: () => engine };
});
vi.mock('@/stores/useNotificationStore', () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock('@/lib/modland/ModlandDetector', () => ({ checkModlandFile: vi.fn(async () => ({ found: true })) }));
vi.mock('@/lib/songdb', () => ({ computeSongDBHash: () => '', lookupSongDB: async () => null }));

import { openSong } from '@/lib/song/openSong';
import { applySong } from '@/lib/song/applySong';
import { savedSongToApply } from '@/lib/song/savedSong';
import { snapshotSong } from '@/lib/song/snapshotSong';
import { useMixerStore } from '@stores/useMixerStore';
import { useTrackerStore } from '@stores/useTrackerStore';

const MOD = readFileSync(resolve(process.cwd(), 'src/__tests__/fixtures/micro15-goto80.mod'));
const openMod = async (origin: 'filebrowser' | 'subsong') => {
  const bytes = MOD.buffer.slice(MOD.byteOffset, MOD.byteOffset + MOD.byteLength) as ArrayBuffer;
  const r = await openSong({ kind: 'bytes', name: 'micro15-goto80.mod', bytes }, { origin, start: false });
  expect(r).toMatchObject({ ok: true });
};

const mix = () => useMixerStore.getState();
/** What the user can set on a strip, without the inserts and sends other tests cover. */
const strip = (ch: number) => {
  const { volume, pan, muted, soloed, name, dubShape, dubReverbSend } = mix().channels[ch];
  return { volume, pan, muted, soloed, name, dubShape, dubReverbSend };
};
const neutral = (ch: number) => ({ volume: 1, pan: 0, muted: false, soloed: false, name: `CH ${ch + 1}`, dubShape: 'off', dubReverbSend: 0 });
const nextFrame = () => new Promise((r) => setTimeout(r, 40));

/** Channel 1 muted; channel 2 at 0.4, panned left, soloed, with a dub shape and reverb. */
async function setUserMixer() {
  mix().setChannelMute(0, true);
  mix().setChannelVolume(1, 0.4);
  mix().setChannelPan(1, -0.5);
  mix().setChannelSolo(1, true);
  mix().setChannelDubShape(1, 'hpf');
  mix().setChannelDubReverbSend(1, 0.6);
  await nextFrame();
}

describe('the mixer when a song opens', () => {
  beforeAll(async () => { await openMod('filebrowser'); }, 240_000);
  beforeEach(async () => { await openMod('filebrowser'); await setUserMixer(); }, 60_000);

  it('a song without mixer data starts neutral, in the store and in the audio', async () => {
    expect(strip(1)).not.toEqual(neutral(1));
    await openMod('filebrowser');
    mix().channels.forEach((_, ch) => expect(strip(ch)).toEqual(neutral(ch)));
    expect(mix().isSoloing).toBe(false);
    expect([heard.db.get(1), heard.pan.get(1), heard.mute.get(0), heard.mute.get(2)]).toEqual([0, 0, false, false]);
  }, 60_000);

  it('a fader move still waiting for its frame does not land on the new song', async () => {
    mix().setChannelVolume(2, 0.1);
    await openMod('filebrowser');
    await nextFrame();
    expect(strip(2)).toEqual(neutral(2));
  }, 60_000);

  it.each(['project', 'recovery'] as const)('%s: saved mixer data comes back as saved', async (source) => {
    const saved = structuredClone(snapshotSong());
    const before = [strip(0), strip(1)];
    await openMod('filebrowser');
    await applySong(savedSongToApply(saved), source);
    expect([strip(0), strip(1)]).toEqual(before);
    expect(mix().isSoloing).toBe(true);
    expect([heard.pan.get(1), heard.mute.get(0), heard.mute.get(1)]).toEqual([-0.5, true, false]);
  }, 60_000);

  it('another tune of the same file keeps the mixer, opened again or switched in place', async () => {
    const before = [strip(0), strip(1)];
    await openMod('subsong');
    expect([strip(0), strip(1)]).toEqual(before);
    useTrackerStore.getState().loadPatterns(structuredClone(useTrackerStore.getState().patterns));
    expect([strip(0), strip(1)]).toEqual(before);
    expect([heard.mute.get(0), heard.mute.get(1)]).toEqual([true, false]);
    // The next song is a new song again.
    await openMod('filebrowser');
    expect(strip(1)).toEqual(neutral(1));
  }, 60_000);
});
