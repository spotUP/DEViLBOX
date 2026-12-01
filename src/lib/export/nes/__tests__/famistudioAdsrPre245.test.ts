import { describe, expect, it } from 'vitest';
import { expandProcMacro } from '../famistudioSong';

type Mac = Parameters<typeof expandProcMacro>[0];

describe('FamiStudio export: pre-245 ADSR macro timing', () => {
  // infinity.fur (version 197) "Lead 1" duty ADSR: low 1, high 3, attack 6, other rates 0. Furnace 0.6.8.3
  // (macroInt.cpp v0.6.8.3 lines 108-150) adds 6 to an 8-bit position each tick and maps it onto 1..3, so duty 2 starts
  // on tick 15 (6*15 = 90). The convertOldADSRLFO rate rescale reached it on tick 22 (infinity_lp0 pulse2 frame 989).
  it('reaches the middle value on tick 15 like Furnace 0.6.8.3', () => {
    const mac = { code: 2, type: 3, data: [1, 3, 6, 0, 0, 0, 0, 0], length: 8, loop: 255, release: 255, delay: 0, speed: 1, open: 3 } as unknown as Mac;
    const out = expandProcMacro(mac, 197).data;
    expect(out.slice(0, 13).every((v) => v === 1)).toBe(true);
    expect(out[13]).toBe(1);
    expect(out[14]).toBe(2);
  });
});
