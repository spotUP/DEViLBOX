/**
 * A key on a whole-song player's instrument never starts or stops the song
 * (owner list K3: MaxTrax, PreTracker, Symphonie and UADE called
 * engine.play() on key-down and engine.stop() on key-up). The key says why it
 * is silent, once per player.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const { calls, engine, told } = vi.hoisted(() => {
  const calls: string[] = [];
  const told: string[] = [];
  const engine = () => new Proxy({ output: { connect() {} }, getNode: () => null } as Record<string, unknown>, {
    get: (t, k: string) => (k in t ? t[k] : (...a: unknown[]) => { calls.push(k + (a.length ? '(' + a.length + ')' : '')); return Promise.resolve(); }),
  });
  return { calls, engine, told };
});
vi.mock('@/utils/audio-context', () => ({
  noteToMidi: (n: string) => ({ C4: 60 })[n] ?? 60,
  getDevilboxAudioContext: () => ({ createGain: () => ({ gain: { value: 1 }, connect() {}, disconnect() {} }) }),
}));
vi.mock('@/engine/klystrack/KlysEngine', () => ({ KlysEngine: { getInstance: engine } }));
vi.mock('@/engine/maxtrax/MaxTraxEngine', () => ({ MaxTraxEngine: { getInstance: engine } }));
vi.mock('@/engine/pretracker/PreTrackerEngine', () => ({ PreTrackerEngine: { getInstance: engine } }));
vi.mock('@/engine/symphonie/SymphonieEngine', () => ({ SymphonieEngine: { getInstance: engine, hasInstance: () => true } }));
vi.mock('@/engine/uade/UADEEngine', () => ({ UADEEngine: { getInstance: engine } }));
vi.mock('@stores/useNotificationStore', () => ({ notify: { info: (m: string) => told.push(m) } }));

import { KlysSynth } from '@/engine/klystrack/KlysSynth';
import { MaxTraxSynth } from '@/engine/maxtrax/MaxTraxSynth';
import { PreTrackerSynth } from '@/engine/pretracker/PreTrackerSynth';
import { SymphonieSynth } from '@/engine/symphonie/SymphonieSynth';
import { UADESynth } from '@/engine/uade/UADESynth';
import { klysNoteFromMidi } from '@/engine/klystrack/klysInstrumentFields';
import { resetWholeSongKeyNotices } from '@/engine/wholeSongKeyboard';
import { useFormatStore } from '@stores/useFormatStore';

const players: Array<[string, () => { triggerAttack(n?: string | number): void; triggerRelease(n?: string | number): void }]> = [
  ['MaxTraxSynth', () => new MaxTraxSynth()],
  ['PreTrackerSynth', () => new PreTrackerSynth()],
  ['SymphonieSynth', () => new SymphonieSynth()],
  ['UADESynth', () => new UADESynth()],
];

describe('keys on klystrack instruments', () => {
  beforeEach(() => { calls.length = 0; told.length = 0; resetWholeSongKeyNotices(); });
  it('a key previews the synth instrument (klystrack note numbers), never plays or stops the song, and says nothing', () => {
    const s = new KlysSynth(3);
    calls.length = 0;
    s.triggerAttack('C4'); s.triggerRelease('C4'); s.triggerAttack(72); s.triggerRelease(72);
    expect(calls.filter((c) => /^(play|stop|pause|resume)/.test(c)), 'engine transport calls').toEqual([]);
    // The stub records argument counts: instrument, note and the audio time (undefined here) are three; the release carries its time
    expect(calls).toEqual(['previewNoteOn(3)', 'previewNoteOff(1)', 'previewNoteOn(3)', 'previewNoteOff(1)']);
    expect(told).toEqual([]);
  });
  it('a MIDI note maps to the klystrack note the grid prints with the same name (C4 -> 48 = C-4, clamped to 0..95)', () => {
    expect([60, 72, 0, 127].map(klysNoteFromMidi)).toEqual([48, 60, 0, 95]);
  });
  it('releaseAll stops the song and the preview voice', () => {
    calls.length = 0;
    new KlysSynth(1).releaseAll();
    expect(calls).toEqual(['previewNoteOff', 'stop']);
  });
});

describe('keys on whole-song players', () => {
  beforeEach(() => { calls.length = 0; told.length = 0; resetWholeSongKeyNotices(); });
  it.each(players)('%s: a key neither starts nor stops the song and says why once', (_n, make) => {
    // Symphonie keys play an instrument preview with no song loaded (7908df0c0c); the whole-song rule holds once a song is in
    useFormatStore.setState({ symphonieFileData: _n === 'SymphonieSynth' ? new ArrayBuffer(1) : null });
    const s = make();
    calls.length = 0;
    s.triggerAttack('C4'); s.triggerRelease('C4'); s.triggerAttack('E4'); s.triggerRelease('E4');
    expect(calls.filter((c) => /^(play|stop|pause|resume)/.test(c)), 'engine transport calls').toEqual([]);
    expect(told).toHaveLength(1);
  });
});
