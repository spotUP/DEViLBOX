/**
 * What both 303 song tests ask of the drums (tools/303-drum-characters.ts): every drum lane that plays has its own
 * instrument with its own effect chain, and the drum filter rides are ones the player applies.
 */
import { expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AutomationCurve } from '@typedefs/automation';
import type { savedSongToApply } from '../savedSong';

const player = readFileSync(join(process.cwd(), 'src/engine/AutomationPlayer.ts'), 'utf8');
const APPLIED = { filterPosition: 'setPosition\\(channelIndex, value \\* 2 - 1\\)', filterResonance: 'setResonance\\(channelIndex, value\\)' } as const;
export const DRUM_CURVE = /^mixer\.(filterPosition|filterResonance)$/;

/** The four drum lanes follow the 303s. A spec without "drums" (The Birdman) keeps one bare drum machine. */
export function expectFatDrums(song: ReturnType<typeof savedSongToApply>, spec: { kit: string; drums?: unknown }, lines: number): void {
  const used = [0, 1, 2, 3].map((lane) => new Set(song.patterns.flatMap((p) => p.channels[lines + lane].rows.filter((r) => r.note).map((r) => r.instrument))));
  const curves = (song.extras!.automation as AutomationCurve[]).filter((c) => c.parameter.startsWith('mixer.'));
  if (!spec.drums) {
    expect(curves).toEqual([]);
    for (const ids of used) for (const id of ids) expect(id).toBe(lines + 1);
    return;
  }
  const laneOf = new Map<number, number>();
  used.forEach((ids, lane) => ids.forEach((id) => {
    const instrument = song.instruments.find((i) => i.id === id)!;
    expect(instrument.synthType).toBe(spec.kit);
    expect(instrument.effects.length, `${instrument.name} has a chain`).toBeGreaterThan(0);
    expect(laneOf.get(id) ?? lane, `${instrument.name} serves one lane`).toBe(lane);
    laneOf.set(id, lane);
  }));
  for (const curve of curves) {
    expect(curve.parameter).toMatch(DRUM_CURVE);
    const knob = curve.parameter.split('.')[1] as keyof typeof APPLIED;
    expect(player).toMatch(new RegExp(`case '${knob}':\\s+getChannelFilterManager\\(\\)\\.${APPLIED[knob]}`));
    // 0.5 is off; the drums only close the low-pass half above it.
    if (knob === 'filterPosition') for (const point of curve.points) expect(point.value).toBeGreaterThanOrEqual(0.5);
    expect(used[curve.channelIndex - lines]?.size, `${curve.parameter} on a drum lane that plays`).toBeGreaterThan(0);
  }
  // The channel filter keeps its place after a pattern ends, so every pattern sets it on every lane that plays.
  used.forEach((ids, lane) => {
    if (ids.size > 0) expect(curves.filter((c) => c.channelIndex === lines + lane && c.parameter === 'mixer.filterPosition')).toHaveLength(song.patterns.length);
  });
}
