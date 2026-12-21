/**
 * Owner 2026-12-21: a Wobble Bass on a song channel ignored the pattern note-off (===), while a released
 * computer key stopped it. The engine-driven row path (fireHybridNotesForRow) released 'C4' on a note-off,
 * not the note the channel played; a synth that releases by note name kept the played note sounding.
 * Driven through the replayer's real row entry point; the ToneEngine is a recorder.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';

const holder = vi.hoisted(() => ({ engine: null as unknown }));
vi.mock('@engine/ToneEngine', async (orig) => ({ ...(await orig<Record<string, unknown>>()), getToneEngine: () => holder.engine }));
vi.mock('@/engine/ToneEngine', async (orig) => ({ ...(await orig<Record<string, unknown>>()), getToneEngine: () => holder.engine }));
vi.mock('../ToneEngine', async (orig) => ({ ...(await orig<Record<string, unknown>>()), getToneEngine: () => holder.engine }));
vi.mock('tone', async (orig) => {
  const t = await orig<Record<string, unknown>>();
  return { ...t, Draw: { schedule: () => undefined }, getDraw: () => ({ schedule: () => undefined }) };
});

import { TrackerReplayer } from '../TrackerReplayer';
import { flowRules } from '@/lib/tracker/flowRules';
import { FurnaceTickEffects } from '../furnace-dispatch/FurnaceTickEffects';
import { useTrackerStore } from '@/stores/useTrackerStore';
import { resetStore } from '@/stores/__tests__/_harness';

const INST_ID = 1;
const C2 = 25; // XM note number of C-2

function build() {
  const attacks: Array<{ note: string; channel: number | undefined }> = [];
  const releases: Array<{ note: string; channel: number | undefined }> = [];
  const noop = () => undefined;
  holder.engine = new Proxy({
    triggerNote: (_id: number, note: string, _d: number, _t: number, _v: number, _c: unknown, _a: boolean, _s: boolean, channel?: number) => { attacks.push({ note, channel }); },
    triggerNoteRelease: (_id: number, note: string, _t: number, _c: unknown, channel?: number) => { releases.push({ note, channel }); },
    triggerNoteCut: (_id: number, note: string, _t: number, _c: unknown, channel?: number) => { releases.push({ note, channel }); },
  } as Record<string, unknown>, { get: (target, prop: string) => target[prop] ?? noop });

  const config = { id: INST_ID, name: 'Wobble Bass', type: 'synth', synthType: 'WobbleBass', effects: [] };
  const r = Object.create(TrackerReplayer.prototype) as Record<string, unknown>;
  r.flow = flowRules({ format: 'MOD' });
  r.song = { songPositions: [0] };
  r.coordinator = { songPos: 0, pattPos: 0, context: {}, stateRing: {} };
  r.instrumentMap = new Map([[INST_ID, config]]);
  r._replacedInstruments = new Set([INST_ID]);
  const gain = { setValueAtTime: noop, cancelScheduledValues: noop, linearRampToValueAtTime: noop, value: 1 };
  r.channels = [0, 1, 2].map(() => ({ instrument: config, volume: 64, lastPlayedNoteName: null, playerPool: [], gainNode: { gain } }));
  r.isChannelMuted = () => false;
  r.furnaceTick = new FurnaceTickEffects();
  r.furnaceTickChannels = new Map<number, number>();
  r._bpm = 125;
  r.speed = 6;
  return { r, attacks, releases };
}

function setRow(channel: number, cell: Record<string, number>) {
  useTrackerStore.setState((s) => {
    const p = s.patterns[0];
    p.channels[channel].rows[0] = { ...p.channels[channel].rows[0], ...cell };
  });
}

describe('a replaced-instrument synth on an engine-driven song', () => {
  beforeEach(() => { resetStore(useTrackerStore); });

  it('releases the note the channel played on a pattern note-off', () => {
    const { r, attacks, releases } = build();
    const fire = (t: number) => (r as { fireHybridNotesForRow(t: number): void }).fireHybridNotesForRow(t);

    setRow(1, { note: C2, instrument: INST_ID });
    fire(1);
    expect(attacks).toEqual([{ note: 'C2', channel: 1 }]);

    setRow(1, { note: 97, instrument: 0 });
    fire(2);
    expect(releases.length).toBeGreaterThan(0);
    expect(releases.every((rel) => rel.note === 'C2' && rel.channel === 1)).toBe(true);
  });
});
