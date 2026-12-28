// @vitest-environment node
/** P, T and K once had a first filter that ran away: a clipped burst 30 dB above the words. */
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { phonemesToSP0250LPCFrames, sp0250AmpByte } from '@engine/speech/sp0250FrameMap';

const chip = readFileSync('wasm/chip-players/mame-wasm/sp0250/SP0250Synth.cpp', 'utf8');
const ROM = chip.match(/SP0250_COEFS\[128\] = \{([^}]*)\}/)![1].match(/\d+/g)!.map(Number);
const coefficient = (byte: number) => (byte & 0x80 ? 1 : -1) * ROM[byte & 0x7f];
const CODES = [...readFileSync('src/engine/speech/sp0250FrameMap.ts', 'utf8').matchAll(/^ {4}'(..?)': \{$/gm)].map((m) => m[1]);

it('no filter runs away, in any phoneme or on the way from one to another', () => {
  expect(CODES.length).toBeGreaterThan(50);
  const wild = new Set<string>();
  for (const a of CODES) for (const b of CODES) {
    for (const frame of phonemesToSP0250LPCFrames([{ code: a, stress: 0 }, { code: b, stress: 4 }])) {
      frame.filterF.forEach((f, i) => {
        const p = coefficient(f) / 256, q = coefficient(frame.filterB[i]) / 512;
        if (Math.abs(q) >= 1 || Math.abs(p) >= 1 - q) wild.add(`${a} ${b}`);
      });
    }
  }
  expect([...wild]).toEqual([]);
});

it('a louder amplitude never gives a quieter byte, and none is the stop marker', () => {
  let last = 0;
  for (let amp = 0; amp <= 5000; amp++) {
    const byte = sp0250AmpByte(amp), heard = (byte & 31) << (byte >> 5);
    expect(byte).toBeLessThan(255);
    expect(heard).toBeGreaterThanOrEqual(last);
    last = heard;
  }
});
