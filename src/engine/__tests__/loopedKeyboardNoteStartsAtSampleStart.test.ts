/**
 * Owner report: "the loop markers/ui display and what i hear is still not synced". A keyboard note on
 * a looping sample began AT the loop start marker: Tone.Player.start() with no offset starts a looping
 * Player at its loopStart, so everything left of the start marker was never heard.
 */
import { it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { startPlayerNote } from '@/engine/tone/samplePlayerLoop';

/** Tone.Player.start's offset rule (tone/build/esm/source/buffer/Player.js): loop on, no offset given: loopStart. */
function tonePlayer(loop: boolean, loopStart: number) {
  const heard: number[] = [];
  return { heard, start: (_time?: number, offset?: number) => { heard.push(offset ?? (loop ? loopStart : 0)); } };
}

it('a keyboard note on a looping sample starts at the sample start, not at the loop start marker', () => {
  const player = tonePlayer(true, 0.2175);
  startPlayerNote(player, 0);
  expect(player.heard).toEqual([0]);
});

it('a sample offset still starts the note at that offset', () => {
  const player = tonePlayer(true, 0.2175);
  startPlayerNote(player, 0, 0.5);
  expect(player.heard).toEqual([0.5]);
});

it('the engine starts no sample Player note without an offset', () => {
  const source = readFileSync(resolve(__dirname, '../ToneEngine.ts'), 'utf8');
  expect(source.match(/\bplayer\.start\((safeTime|time|now)?\)/gi) ?? []).toEqual(['player.start()']); // the one-shot slice preview
  expect(source.match(/startPlayerNote\(player, safeTime\)/g)?.length).toBe(2);
  // The keyboard note of a MOD/XM sample goes through the registry's Sampler / Player hook.
  const registry = readFileSync(resolve(__dirname, '../registry/builtin/sampler.ts'), 'utf8');
  expect(registry.match(/\bplayer\.start\(/g)).toBeNull();
  expect(registry).toContain('startPlayerNote(player, time)');
});
