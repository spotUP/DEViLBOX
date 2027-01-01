/**
 * Owner, 1 January 2027: tempo-synced LFOs, arpeggios, step sequencers and delays of a synth follow the tempo of the
 * song and its changes. Helm ran on the tempo stored in its patch, OB-Xf on a fixed 120; no bridge synth was ever told
 * the tempo. There is one way now, songClock.followSongTempo: the bridge synths and K-WASUB use it, the engines take
 * the number ('setBPM', measured in the rendered sound by vstbridge/__tests__/syncedPartsFollowTheSongTempo.test.ts).
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { InstrumentConfig } from '@typedefs/instrument';

const sent = vi.hoisted(() => [] as Array<Record<string, unknown>>);
vi.mock('@/utils/audio-context', async (original) => ({
  ...(await original<object>()),
  getDevilboxAudioContext: () => ({ createGain: () => ({ gain: { value: 1 }, disconnect: () => {} }) }),
}));
vi.mock('@engine/vstbridge/vstbridge-loader', () => ({
  ensureVSTBridgeLoaded: async () => ({ wasmBinary: new ArrayBuffer(0), jsCode: '' }),
  createVSTBridgeNode: () => {
    const port = {
      onmessage: null as ((e: { data: unknown }) => void) | null,
      postMessage: (m: Record<string, unknown>) => {
        sent.push(m);
        if (m.type === 'getParams') port.onmessage?.({ data: { type: 'params', params: [{ id: 0, name: 'cutoff', min: 0, max: 1, defaultValue: 0 }] } });
      },
    };
    return { workletNode: { port, disconnect: () => {} }, readyPromise: Promise.resolve() };
  },
}));

import { TICKS_PER_QUARTER } from '@/lib/dub/musicalClock';
import { useTransportStore } from '@/stores/useTransportStore';
import { followSongTempo } from '../songClock';
import { VSTBridgeSynth } from '../vstbridge/VSTBridgeSynth';
import type { VSTBridgeDescriptor } from '../vstbridge/synth-registry';

/** The tempos the worklet was sent, in order: a 'setBPM' command holds one 32-bit float. */
const tempos = () => sent.filter((m) => m.type === 'command' && m.commandType === 'setBPM')
  .map((m) => new Float32Array(new Uint8Array(m.data as number[]).buffer)[0]);

beforeEach(() => {
  sent.length = 0;
  useTransportStore.setState({ bpm: 125, beatTicks: TICKS_PER_QUARTER });
});

describe('the tempo of the song', () => {
  it('is told at once and at every change of the BPM or of the length of a beat, until the listener ends it', () => {
    const told: number[] = [];
    const end = followSongTempo((bpm) => told.push(bpm));
    expect(told).toEqual([125]);
    useTransportStore.getState().setBPM(90);
    expect(told).toEqual([125, 90]);
    // A song of 12 and 7 ticks a row has shorter beats than its BPM says: the beats are what a synced part follows
    useTransportStore.setState({ beatTicks: TICKS_PER_QUARTER / 2 });
    expect(told).toEqual([125, 90, 180]);
    useTransportStore.setState({ isPlaying: !useTransportStore.getState().isPlaying });
    expect(told, 'no news without a change of tempo').toHaveLength(3);
    end();
    useTransportStore.setState({ bpm: 100 });
    expect(told).toHaveLength(3);
  });

  it('reaches a bridge synth before its patch, again when the song changes it, and no longer once the synth is gone', async () => {
    const descriptor = { id: 'Helm', name: 'Helm', configKey: 'parameters', paramMapping: { cutoff: 0 } } as unknown as VSTBridgeDescriptor;
    const synth = new VSTBridgeSynth(descriptor, { parameters: { cutoff: 0.5 } } as unknown as InstrumentConfig);
    await synth.ensureInitialized();
    expect(tempos()).toEqual([125]);
    const order = sent.map((m) => m.type === 'command' ? m.commandType : m.type);
    expect(order.indexOf('setBPM'), 'the stored values come after the tempo').toBeLessThan(order.indexOf('parameter'));
    expect(order.indexOf('parameter')).toBeGreaterThan(-1);

    useTransportStore.getState().setBPM(140);
    expect(tempos()).toEqual([125, 140]);

    synth.dispose();
    useTransportStore.getState().setBPM(99);
    expect(tempos()).toEqual([125, 140]);
  });

  it('has one way to the synths: none reads the transport for it by itself', () => {
    const kwasub = readFileSync(resolve(process.cwd(), 'src/engine/kwasub/KWasubSynth.ts'), 'utf8');
    expect(kwasub).toContain('followSongTempo(');
    expect(kwasub).not.toContain('useTransportStore');
    const bridge = readFileSync(resolve(process.cwd(), 'src/engine/vstbridge/VSTBridgeSynth.ts'), 'utf8');
    expect(bridge).toContain('followSongTempo(');
    expect(bridge).not.toContain('useTransportStore');
  });
});
