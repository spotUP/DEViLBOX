/**
 * Contract test: every path in TrackerReplayer that fires a synth note for a
 * tracker channel asks the replayer's own mute check first.
 *
 * Regression: the E9x/Rxy retrigger and EDx note-delay callbacks wired into the
 * SynthEffectProcessor called ToneEngine.triggerNote directly. Only the row
 * trigger consulted the mute state, so a muted channel kept firing retriggered
 * and delayed notes ("why cant i unmute?" / "the 808 dont fire" while soloed).
 *
 * The row trigger and the delayed note run on the real replayer methods with a
 * recording ToneEngine. The callbacks themselves are closures inside play(), so
 * their wiring is read from the source.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const holder = vi.hoisted(() => ({ engine: null as unknown }));
vi.mock('@engine/ToneEngine', async (orig) => ({ ...(await orig<Record<string, unknown>>()), getToneEngine: () => holder.engine }));

import { TrackerReplayer } from '../TrackerReplayer';
import { flowRules } from '@/lib/tracker/flowRules';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const src = readFileSync(resolve(ROOT, 'engine/TrackerReplayer.ts'), 'utf8');

const CHANNEL = 1;
const INST_ID = 1;

interface Replayer {
  isDJDeck: boolean;
  channelMuteMask: number;
  channels: unknown[];
  isChannelMuted(channel: number): boolean;
  playDelayedNote(channel: number, xmNote: number, instrument: number, volume: number, time: number): void;
  triggerNote(ch: unknown, time: number, sampleOffset: number, channel: number): void;
}

/** A replayer whose tracker view has `muted` silenced; `fired` lists the channels that got a note. */
function build(muted: number[]): { r: Replayer; fired: Array<number | undefined> } {
  const fired: Array<number | undefined> = [];
  const noop = (): void => undefined;
  holder.engine = new Proxy({
    isChannelMuted: (channel: number) => muted.includes(channel),
    triggerNote: (...a: unknown[]) => { fired.push(a[8] as number | undefined); },
  } as Record<string, unknown>, { get: (target, prop: string) => target[prop] ?? noop });
  const config = { id: INST_ID, name: 'Wobble Bass', type: 'synth', synthType: 'WobbleBass', effects: [] };
  const gain = { setValueAtTime: noop, cancelScheduledValues: noop, linearRampToValueAtTime: noop, value: 1 };
  const r = Object.create(TrackerReplayer.prototype) as Record<string, unknown>;
  Object.assign(r, {
    coordinator: { context: {} }, // before speed: its setter mirrors into the context
    scheduleChannelMeter: noop, // the level meter draws on a Tone frame, which the test setup lacks
    flow: flowRules({ format: 'MOD' }), song: { songPositions: [0] }, isDJDeck: false, channelMuteMask: 0xffff,
    instrumentMap: new Map([[INST_ID, config]]), _replacedInstruments: new Set([INST_ID]), _bpm: 125, speed: 6,
    channels: [0, 1, 2].map(() => ({ instrument: config, note: 428, xmNote: 25, volume: 64, lastPlayedNoteName: 'C2', playerPool: [], gainNode: { gain } })),
  });
  return { r: r as unknown as Replayer, fired };
}

const PATHS: Array<[string, (r: Replayer) => void]> = [
  ['the EDx delayed note', (r) => r.playDelayedNote(CHANNEL, 25, INST_ID, 64, 1)],
  ['the row trigger', (r) => r.triggerNote(r.channels[CHANNEL], 1, 0, CHANNEL)],
];

describe('TrackerReplayer mute contract', () => {
  it('owns one mute check that covers DJ decks and the tracker view', () => {
    const { r } = build([CHANNEL]);
    expect([0, 1, 2].map((c) => r.isChannelMuted(c))).toEqual([false, true, false]);
    r.isDJDeck = true;
    r.channelMuteMask = 0b010; // a set bit is an audible channel; the tracker view's mutes do not count on a deck
    expect([0, 1, 2].map((c) => r.isChannelMuted(c))).toEqual([true, false, true]);
  });

  it.each(PATHS)('%s is silent on a muted channel and sounds on an open one', (_name, fire) => {
    const open = build([0]);
    fire(open.r);
    expect(open.fired).toEqual([CHANNEL]);
    const muted = build([CHANNEL]);
    fire(muted.r);
    expect(muted.fired).toEqual([]);
  });

  it.each(PATHS)('%s follows the mute mask of a DJ deck', (_name, fire) => {
    const { r, fired } = build([]);
    r.isDJDeck = true;
    r.channelMuteMask = 0b101;
    fire(r);
    expect(fired).toEqual([]);
    r.channelMuteMask = 0b010;
    fire(r);
    expect(fired).toEqual([CHANNEL]);
  });

  it('the E9x/Rxy retrigger callback checks the mute state before firing', () => {
    const m = src.match(/retriggerNote: \((?:[^)]*)\) => \{([\s\S]*?)\n {14}\},/);
    expect(m, 'retriggerNote callback should exist').not.toBeNull();
    expect(m![1]).toContain('replayer.isChannelMuted(channelIndex)');
    expect(m![1].indexOf('isChannelMuted')).toBeLessThan(m![1].indexOf('triggerNote('));
  });

  it('the EDx note-delay callback plays through the delayed note that checks the mute state', () => {
    expect(src).toMatch(/triggerDelayedNote: \(([^)]*)\) =>\s*replayer\.playDelayedNote\(\1\),/);
  });
});
