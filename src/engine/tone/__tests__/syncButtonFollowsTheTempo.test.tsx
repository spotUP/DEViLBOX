/**
 * Every effect whose editor shows a Sync button plays at the tempo of the song: from the moment it is built, and
 * after a tempo change. The time is read back from the real effect, in the unit that effect keeps it in.
 */
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { EffectConfig } from '@typedefs/instrument';
import { installRealWebAudio, resolveWorkletsFromPublic, servePublicToFetch } from '@/test/audio/realWebAudio';
import { SYNCABLE_EFFECT_PARAMS, computeSyncedValue, type SyncDivision } from '@engine/bpmSync';
import { reTapeEchoRateToMs } from '@engine/effects/reTapeEchoRate';

vi.mock('@components/controls/Knob', () => ({ Knob: () => null }));

type Node = import('tone').ToneAudioNode;
let Tone: typeof import('tone');
let createEffect: typeof import('@engine/factories/EffectFactory').createEffect;
let applyBpmSyncedParam: typeof import('../EffectParameterEngine').applyBpmSyncedParam;
let defaults: typeof import('@engine/factories/effectDefaultParameters').getDefaultEffectParameters;
let withSyncButton: string[] = [];

beforeAll(async () => {
  installRealWebAudio();
  resolveWorkletsFromPublic();
  servePublicToFetch();
  Tone = await import('tone');
  Tone.setContext(new Tone.Context(new OfflineAudioContext(2, 48000, 48000) as unknown as AudioContext));
  await import('@engine/registry/effects');
  ({ createEffect } = await import('@engine/factories/EffectFactory'));
  ({ applyBpmSyncedParam } = await import('../EffectParameterEngine'));
  ({ getDefaultEffectParameters: defaults } = await import('@engine/factories/effectDefaultParameters'));
  const { getVisualEffectEditor } = await import('@components/effects/editors');
  const { AVAILABLE_EFFECTS } = await import('@constants/unifiedEffects');
  const types = new Set([...AVAILABLE_EFFECTS.map((e) => e.type as string), ...Object.keys(SYNCABLE_EFFECT_PARAMS)]);
  withSyncButton = [...types].filter((type) => renderToStaticMarkup(React.createElement(getVisualEffectEditor(type), {
    effect: config(type, {}), onUpdateParameter: () => {}, onUpdateParameters: () => {}, onUpdateWet: () => {},
  })).includes('BPM sync')).sort();
}, 120000);

const config = (type: string, parameters: Record<string, number | string>): EffectConfig =>
  ({ id: type, category: 'tonejs', type, enabled: true, wet: 50, parameters: { ...defaults(type), ...parameters } }) as EffectConfig;

/* eslint-disable-next-line @typescript-eslint/no-explicit-any -- the effects keep their time in private fields */
type Inside = any;
const settled = (param: import('tone').Param<'time'>): number => param.getValueAtTime(Tone.now() + 1) as number;
const lfo = (hz: number): number[] => [1000 / hz];

/** What the effect really holds, as milliseconds per note, and the longest note it can hold. */
const HELD: Record<string, { longest: number; ms: (n: Inside) => number[] }> = {
  Delay:         { longest: 1000, ms: (n) => [settled(n.delayTime) * 1000] },
  FeedbackDelay: { longest: 1000, ms: (n) => [settled(n.delayTime) * 1000] },
  PingPongDelay: { longest: 1000, ms: (n) => [settled(n.delayTime) * 1000] },
  SpaceEcho:     { longest: 1500, ms: (n) => [n._options.rate] },
  SpaceyDelayer: { longest: 2000, ms: (n) => [n._options.firstTap] },
  RETapeEcho:    { longest: reTapeEchoRateToMs(0), ms: (n) => [reTapeEchoRateToMs(n._options.repeatRate)] },
  Chorus:        { longest: Infinity, ms: (n) => lfo(settled(n.frequency)) },
  BiPhase:       { longest: Infinity, ms: (n) => lfo(n._options.rateA) },
  VintageDelay:  { longest: 2000, ms: (n) => [n.time] },
  ArtisticDelay: { longest: 2000, ms: (n) => [n.timeL, n.timeR] },
  ReverseDelay:  { longest: 2000, ms: (n) => [n.time] },
  SlapbackDelay: { longest: 120, ms: (n) => [n.time] },
  ZamDelay:      { longest: 2000, ms: (n) => [n.time] },
  Della:         { longest: 2000, ms: (n) => [n.time] },
  AmbientDelay:  { longest: 2000, ms: (n) => [n.time * 1000] },
};
const held = (type: string, node: Node): number[] => HELD[type].ms((node as Inside)._innerEffect ?? node);

const QUARTERS: Partial<Record<SyncDivision, number>> = { '1/8': 0.5, '1/1': 4 };
function wanted(type: string, bpm: number, division: SyncDivision): number {
  let ms = (60000 / bpm) * QUARTERS[division]!;
  while (ms > HELD[type].longest) ms /= 2;
  return ms;
}

async function build(type: string, bpm: number, parameters: Record<string, number | string>): Promise<Node> {
  Tone.getTransport().bpm.value = bpm;
  return await createEffect(config(type, parameters)) as Node;
}

/** What ToneEngine does on a tempo change. */
function changeTempo(type: string, node: Node, bpm: number, division: SyncDivision): void {
  for (const { param, unit } of SYNCABLE_EFFECT_PARAMS[type] ?? []) {
    applyBpmSyncedParam(node, type, param, computeSyncedValue(bpm, division, unit));
  }
}

/** Every effect with a Sync button that is off the beat, with what it holds. */
async function offTheBeat(check: (type: string) => Promise<Array<[got: number[], want: number]>>): Promise<string[]> {
  const wrong: string[] = [];
  for (const type of withSyncButton) {
    for (const [got, want] of await check(type)) {
      if (!got.every((ms) => Math.abs(ms - want) < want * 0.002)) wrong.push(`${type}: ${got.join(', ')} ms, wanted ${want}`);
    }
  }
  return wrong;
}

describe('an effect with a Sync button follows the song tempo', () => {
  it('knows how to read every effect whose editor shows Sync', () => {
    expect(withSyncButton).toEqual(Object.keys(HELD).sort());
    expect(withSyncButton.filter((type) => !SYNCABLE_EFFECT_PARAMS[type])).toEqual([]);
  });

  it('is built at the tempo of the song', async () => {
    expect(await offTheBeat(async (type) => [
      [held(type, await build(type, 90, { bpmSync: 1, syncDivision: '1/8' })), wanted(type, 90, '1/8')],
    ])).toEqual([]);
  });

  it('follows a change of tempo', async () => {
    expect(await offTheBeat(async (type) => {
      const node = await build(type, 120, { bpmSync: 1, syncDivision: '1/8' });
      return [90, 150].map((bpm): [number[], number] => {
        changeTempo(type, node, bpm, '1/8');
        return [held(type, node), wanted(type, bpm, '1/8')];
      });
    })).toEqual([]);
  });

  it('halves a note that is too long for the effect', async () => {
    expect(await offTheBeat(async (type) => {
      const node = await build(type, 70, { bpmSync: 1, syncDivision: '1/1' });
      const built = held(type, node);
      changeTempo(type, node, 100, '1/1');
      return [[built, wanted(type, 70, '1/1')], [held(type, node), wanted(type, 100, '1/1')]];
    })).toEqual([]);
  });

  it('keeps the time of the knob with Sync off, whatever the tempo', async () => {
    const moved: string[] = [];
    for (const type of withSyncButton) {
      const slow = held(type, await build(type, 70, { bpmSync: 0 }));
      const fast = held(type, await build(type, 170, { bpmSync: 0 }));
      const never = held(type, await build(type, 170, {}));
      if (String(slow) !== String(fast)) moved.push(type);
      if (defaults(type).bpmSync !== 1 && String(slow) !== String(never)) moved.push(`${type} (no Sync stored)`);
    }
    expect(moved).toEqual([]);
  });

  it('names only parameters the effect has', () => {
    const unknown = Object.entries(SYNCABLE_EFFECT_PARAMS)
      .flatMap(([type, entries]) => entries.filter(({ param }) => !(param in defaults(type))).map(({ param }) => `${type}.${param}`));
    expect(unknown).toEqual([]);
  });
});
