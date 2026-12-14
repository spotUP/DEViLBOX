/**
 * Owner report: the first computer-keyboard note after a page load, a crossfade, an undo or any other
 * sample edit was silent; the next one sounded. Each of those rebuilds the instrument, its new Player
 * decodes asynchronously, and the MOD/XM key went through the registry's Sampler hook, which returned
 * on an unloaded buffer without the engine's wait-and-play retry (the retry also refused any note that
 * carried a period, and keyboardPeriod gives every Amiga key one).
 */
import { it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

vi.mock('tone', () => {
  class Player { buffer = { loaded: false }; }
  class GrainPlayer { buffer = { loaded: true }; }
  class Sampler { loaded = false; }
  return { Player, GrainPlayer, Sampler };
});

import * as Tone from 'tone';
import { sampleVoiceLoading } from '@/engine/tone/samplePlayerLoop';

it('a rebuilt sample voice whose buffer is still decoding counts as loading', () => {
  expect(sampleVoiceLoading(new Tone.Player())).toBe(true);
  expect(sampleVoiceLoading(new Tone.Sampler())).toBe(true);
  expect(sampleVoiceLoading(new Tone.GrainPlayer())).toBe(false);
  expect(sampleVoiceLoading({ buffer: { loaded: false } })).toBe(false); // not a sample voice
});

it('a key on a still-decoding sample waits for the load before any synth hook can drop it', () => {
  const source = readFileSync(resolve(__dirname, '../ToneEngine.ts'), 'utf8');
  const attack = source.slice(source.indexOf('public triggerNoteAttack('));
  const wait = attack.indexOf('if (sampleVoiceLoading(instrument))');
  expect(wait).toBeGreaterThan(0);
  expect(wait).toBeLessThan(attack.indexOf('registryDesc.onTriggerAttack('));
  // The key is told apart before keyboardPeriod fills in a period for it.
  expect(attack.indexOf('const keyed = period === undefined')).toBeLessThan(attack.indexOf('period = keyboardPeriod('));
  expect(source).toMatch(/if \(!keyed \|\| this\.retryingAttack\.has\(key\)\) return false;/);
});

it('the retry after load gets the unscaled velocity, so keyboardVelocity scales it only once', () => {
  const source = readFileSync(resolve(__dirname, '../ToneEngine.ts'), 'utf8');
  const attack = source.slice(source.indexOf('public triggerNoteAttack('));
  expect(attack.indexOf('const givenVelocity = velocity')).toBeLessThan(attack.indexOf('velocity = keyboardVelocity('));
  expect(attack).toMatch(/this\.retryAfterLoad\([^;]*note, givenVelocity,/);
});
