// @vitest-environment node
/**
 * A C352 voice with both loop bits (reverse and loop) plays forward from its start, then back and forth between loop and
 * end. The chip keeps the way it was going in the voice's flags, and a new note on that voice kept it: it began backwards.
 */
import { describe, expect, it } from 'vitest';
import { startWorklet, stereoOutputs } from '@/engine/__tests__/workletHarness';

const LENGTH = 4096, END = 2047, OFFSET = 512;
const TWO_WAY = 3, REVERSE = 1, FORWARD_LOOP = 2, NO_INTERPOLATION = 4;
/** A ramp with a bend, so that every position has its own value and direction. */
const rom = Uint8Array.from({ length: LENGTH }, (_, i) => ((i >> 4) ^ (i & 7)) & 255);

type Voice = { start: number; end: number; loop: number; flags: number };

/** Two notes on the same voice; the first runs past the end of the sample and is released there. */
async function twoNotes(voice: Voice, offset: number): Promise<[number[], number[]]> {
  const { proc, send } = await startWorklet('mame', 'C352', (js) => js.replaceAll('import.meta.url', '"file:///chip.js"'));
  await send({ type: 'loadROM', offset: 0, size: rom.length, data: rom.slice().buffer });
  await send({ type: 'configureVoice', voice: 0, bank: 0, freq: 0, ...voice, flags: voice.flags | NO_INTERPOLATION });
  const note = async () => {
    if (offset) await send({ type: 'setSampleOffset', offset });
    await send({ type: 'noteOn', note: 102, velocity: 127 }); // about one sample of the ROM per output sample
    const sound: number[] = [];
    while (sound.length < 2560) {
      const out = stereoOutputs(1);
      proc.process([], out);
      sound.push(...out[0][0]);
    }
    await send({ type: 'noteOff', note: 102 });
    return sound;
  };
  return [await note(), await note()];
}

describe('a C352 note', () => {
  it.each<[string, Voice, number]>([
    ['two-way loop', { start: 0, end: END, loop: 0, flags: TWO_WAY }, 1],
    ['two-way loop with its loop point after the start', { start: 0, end: END, loop: 1024, flags: TWO_WAY }, 1],
    ['forward loop', { start: 0, end: END, loop: 0, flags: FORWARD_LOOP }, 1],
    ['reversed sample', { start: END, end: 0, loop: 0, flags: REVERSE }, -1],
  ])('on a %s starts at its offset, the first and the second time', async (_name, voice, way) => {
    for (const offset of [0, OFFSET]) {
      const [first, second] = await twoNotes(voice, offset);
      expect(Math.max(...first)).toBeGreaterThan(0.001);
      // The offset does what a later start address does
      const [moved] = await twoNotes({ ...voice, start: voice.start + way * offset }, 0);
      expect(first).toEqual(moved);
      const differing = first.filter((v, i) => v !== second[i]).length;
      console.log(`[c352] ${_name}, offset ${offset}: second note differs in ${differing} of ${first.length}`);
      expect(differing).toBe(0);
    }
  });
});
