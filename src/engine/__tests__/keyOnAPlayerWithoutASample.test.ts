/**
 * A key on a Player or Granular Synth with no sample froze the page: the key waited for "all loads", which was over at
 * once, found no sample, and waited again, for ever, in microtasks. The dead control probe hung on both for that reason.
 */
import { expect, it } from 'vitest';
import { ToneEngine } from '@/engine/ToneEngine';

type Retry = (key: number, id: number, note: string, velocity: number, config: object, keyed: boolean) => boolean;
const retryAfterLoad = (ToneEngine.prototype as unknown as { retryAfterLoad: Retry }).retryAfterLoad;

function engine(loadedAt: number) {
  let attacks = 0;
  const self = {
    retryingAttack: new Map(), instrumentLoadingPromises: new Map(), played: 0, attacks: () => attacks,
    press: () => retryAfterLoad.call(self, 1, 1, 'C3', 1, {}, true),
    triggerNoteAttack: () => {
      if (++attacks >= loadedAt) self.played++;
      else if (attacks < 50) self.press(); // still no sample, as triggerNoteAttack does; 50 ends the old endless loop
    },
  };
  return self;
}

it('a key whose sample never loads is given up after one retry, and the next key may wait again', async () => {
  const e = engine(Infinity);
  expect(e.press()).toBe(true);
  await new Promise((r) => setTimeout(r, 5));
  expect(e.attacks()).toBe(1);
  expect(e.press()).toBe(true);
  await new Promise((r) => setTimeout(r, 5));
  expect(e.attacks()).toBe(2);
});

it('a key on a sample that has loaded by the retry plays once', async () => {
  const e = engine(1);
  e.press();
  await new Promise((r) => setTimeout(r, 5));
  expect([e.attacks(), e.played]).toEqual([1, 1]);
});
