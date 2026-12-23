import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const added = new Map<number, string[]>();
vi.mock('../../engine/ChannelEffectsManager', () => ({
  getChannelEffectsManager: () => ({
    addEffect: (key: number, fx: { id: string }) => { added.set(key, [...(added.get(key) ?? []), fx.id]); },
    removeEffect: () => {},
    getEffects: () => [],
  }),
}));

import { useMixerStore } from '../useMixerStore';
import { chainKey, MAX_INSERT_EFFECTS } from '../../lib/mixer/mixerRouting';
import { decompressProject } from '../../lib/projectCompression';
import { savedSongToApply } from '../../lib/song/savedSong';

/**
 * The 303 songs keep one drum machine and put each drum lane's effects on its mixer channel (owner, 2026-12-23).
 * That rests on three things: a .dbx carries the channel chains, a load hands each chain to its own channel's strip
 * (never to the master chain, whose "effects aimed at channels stay on the whole mix" log is about master effects only),
 * and a chain of 8 survives whole. The strip itself (insert chain before the channel filter and fader) is ChannelRouting.
 */
const root = resolve(__dirname, '..', '..', '..');
const read = (file: string) => {
  const bytes = readFileSync(resolve(root, 'public/data/songs/devilbox', file));
  return savedSongToApply(JSON.parse(decompressProject(new Uint8Array(bytes).buffer)));
};

describe('drum chains on mixer channels', () => {
  it('a 303 song loads every drum lane chain on that lane\'s own channel, whole and in order', () => {
    const song = read('303-dirty/Tidal Lathe (Dirty).dbx');
    const mixer = song.extras!.mixer as Parameters<ReturnType<typeof useMixerStore.getState>['loadMixerState']>[0];
    const names = song.patterns[0].channels.map((c) => c.name);
    expect(names.slice(1, 7)).toEqual(['Kick', 'Snare', 'Hats', 'Percussion', 'Snare wet', 'Percussion wet']);
    expect(song.instruments.filter((i) => i.synthType === 'TR909').map((i) => [i.name, i.effects.length])).toEqual([['TR-909', 0]]);
    expect(song.extras!.masterEffects).toEqual([]);

    added.clear();
    useMixerStore.getState().loadMixerState(mixer);
    const saved = mixer.channels.map((c) => (c.insertEffects ?? []).map((e) => e.id));
    expect(saved.slice(1, 7).every((chain) => chain.length >= 5)).toBe(true);
    expect(Math.max(...saved.map((chain) => chain.length))).toBeLessThanOrEqual(MAX_INSERT_EFFECTS);
    saved.forEach((chain, channel) => {
      // The store holds it and the audio side got it under the channel's own key.
      expect(useMixerStore.getState().channels[channel].insertEffects.map((e) => e.id)).toEqual(chain);
      expect(added.get(chainKey({ kind: 'channel', channel })) ?? []).toEqual(chain);
    });
    // The drum group and the dirt send keep their own chains; nothing else got an effect.
    const channelKeys = saved.flatMap((chain, channel) => (chain.length ? [chainKey({ kind: 'channel', channel })] : []));
    expect([...added.keys()].sort((a, b) => a - b)).toEqual([...channelKeys, chainKey({ kind: 'group', id: 1 }), chainKey({ kind: 'send', bus: 0 })].sort((a, b) => a - b));
  });

  it('a chain of 8 on one channel loads whole', () => {
    const fx = (n: number) => ({ id: `fx-${n}`, category: 'tonejs', type: 'Filter', enabled: true, wet: 100, parameters: {} });
    const chain = Array.from({ length: MAX_INSERT_EFFECTS }, (_, n) => fx(n));
    added.clear();
    useMixerStore.getState().loadMixerState({ channels: [{}, {}, { insertEffects: chain }], groups: [], sendBuses: [], delayCompensation: false } as never);
    expect(added.get(chainKey({ kind: 'channel', channel: 2 }))).toEqual(chain.map((e) => e.id));
    expect([...added.keys()]).toEqual([chainKey({ kind: 'channel', channel: 2 })]);
  });

  it('the strip runs the insert chain of its own channel, ahead of the channel filter', () => {
    const routing = readFileSync(resolve(root, 'src/engine/tone/ChannelRouting.ts'), 'utf8');
    expect(routing).toMatch(/getChannelEffectsManager\(\)/);
    const manager = readFileSync(resolve(root, 'src/engine/ChannelEffectsManager.ts'), 'utf8');
    expect(manager).toMatch(/chain\.effects\.length >= MAX_INSERT_EFFECTS\) return;/);
  });
});
