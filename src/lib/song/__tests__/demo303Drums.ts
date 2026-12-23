/**
 * What both 303 song tests ask of the drums (tools/303-drum-characters.ts): one bare drum machine plays all lanes, every
 * lane that plays has its own effect chain on its mixer channel, and the drum filter rides are ones the player applies.
 */
import { expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AutomationCurve } from '@typedefs/automation';
import type { savedSongToApply } from '../savedSong';
import { MAX_INSERT_EFFECTS } from '@/lib/mixer/mixerRouting';

const player = readFileSync(join(process.cwd(), 'src/engine/AutomationPlayer.ts'), 'utf8');
const APPLIED = { filterPosition: 'setPosition\\(channelIndex, value \\* 2 - 1\\)', filterResonance: 'setResonance\\(channelIndex, value\\)' } as const;
const LANES = ['kick', 'snare', 'hats', 'perc'];

/** The notes of the four drum lanes of a pattern, each lane's wet channel laid over it: what the lane plays, dry or wet. */
export function drumNotes(pattern: { channels: Array<{ name: string; rows: Array<{ note: number }> }> }, lines: number): number[][] {
  return [0, 1, 2, 3].map((lane) => {
    const wet = pattern.channels.find((c) => c.name === (lane === 1 ? 'Snare wet' : lane === 3 ? 'Percussion wet' : ''));
    return pattern.channels[lines + lane].rows.map((r, row) => r.note || wet?.rows[row].note || 0);
  });
}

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
  // One drum machine for all lanes (two when `drums.kits` names the other for a lane), bare; each lane's chain is on its mixer channel.
  const kits = (spec.drums as { kits?: Record<string, string> }).kits ?? {};
  const mixer = song.extras!.mixer as { channels: Array<{ insertEffects?: Array<{ id: string; type: string }> }> };
  const names = song.patterns[0].channels.map((c) => c.name);
  used.forEach((ids, lane) => {
    if (ids.size === 0) return;
    expect(ids.size, `${names[lines + lane]} plays one drum machine`).toBe(1);
    const instrument = song.instruments.find((i) => i.id === [...ids][0])!;
    expect(instrument.synthType).toBe(kits[LANES[lane]] ?? spec.kit);
    expect(instrument.name).toBe(instrument.synthType === 'TR909' ? 'TR-909' : 'TR-808');
    expect(instrument.effects).toEqual([]);
    const chain = mixer.channels[lines + lane].insertEffects ?? [];
    expect(chain.length, `${names[lines + lane]} has a chain`).toBeGreaterThan(1);
    // ChannelEffectsManager drops, without a word, what a chain holds above 8.
    expect(chain.length).toBeLessThanOrEqual(MAX_INSERT_EFFECTS);
  });
  const drums = song.instruments.filter((i) => i.synthType === 'TR909' || i.synthType === 'TR808');
  expect(new Set(drums.map((i) => i.synthType)).size, 'one instrument per drum machine').toBe(drums.length);
  // A wet channel follows the four lanes, plays its lane's drum machine through its own chain, and is inside the 16 channels the mixer loads.
  const wet = names.map((name, index) => ({ name, index })).filter((c) => / wet$/.test(c.name));
  for (const { name, index } of wet) {
    expect(index).toBeGreaterThanOrEqual(lines + 4);
    expect(index).toBeLessThan(16);
    const lane = name.startsWith('Snare') ? 1 : 3;
    const ids = new Set(song.patterns.flatMap((p) => p.channels[index].rows.filter((r) => r.note).map((r) => r.instrument)));
    expect(ids.size, `${name} plays`).toBe(1);
    expect([...ids]).toEqual([...used[lane]].length ? [...used[lane]] : [...ids]);
    const chain = mixer.channels[index].insertEffects ?? [];
    expect(chain.length).toBeGreaterThan(1);
    expect(chain.length).toBeLessThanOrEqual(MAX_INSERT_EFFECTS);
    expect(chain).not.toEqual(mixer.channels[lines + lane].insertEffects);
  }
  const ids = mixer.channels.flatMap((c) => (c.insertEffects ?? []).map((e) => e.id));
  expect(new Set(ids).size, 'effect ids are unique over the mixer').toBe(ids.length);
  for (const curve of curves) {
    expect(curve.parameter).toMatch(DRUM_CURVE);
    const knob = curve.parameter.split('.')[1] as keyof typeof APPLIED;
    expect(player).toMatch(new RegExp(`case '${knob}':\\s+getChannelFilterManager\\(\\)\\.${APPLIED[knob]}`));
    // 0.5 is off; the drums only close the low-pass half above it.
    if (knob === 'filterPosition') for (const point of curve.points) expect(point.value).toBeGreaterThanOrEqual(0.5);
    const lane = curve.channelIndex < lines + 4 ? curve.channelIndex - lines : names[curve.channelIndex].startsWith('Snare') ? 1 : 3;
    expect(used[lane]?.size || wet.some((c) => c.index === curve.channelIndex), `${curve.parameter} on a drum lane that plays`).toBeTruthy();
    // Owner 2026-12-23: hats under a low-pass closed to 0.70 were "super quiet", at 0.28 right. No hats lane closes beyond 0.3.
    if (knob === 'filterPosition' && lane === 2) for (const point of curve.points) expect(point.value, `${curve.id} leaves the hats audible`).toBeLessThanOrEqual(0.65);
  }
  // The channel filter keeps its place after a pattern ends, so every pattern sets it on every lane that plays.
  used.forEach((ids, lane) => {
    if (ids.size > 0) expect(curves.filter((c) => c.channelIndex === lines + lane && c.parameter === 'mixer.filterPosition')).toHaveLength(song.patterns.length);
  });
}
