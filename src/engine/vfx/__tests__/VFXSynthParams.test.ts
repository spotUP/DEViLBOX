/**
 * VFX knobs reach the ES5506: a parameter change writes the chip registers
 * through MAMEEngine.write (decoded here with the chip's 4-byte latch protocol).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const writes: Array<[number, number]> = [];
let beforeBlock: ((frames: number, sampleRate: number) => void) | undefined;

vi.mock('@/utils/audio-context', () => ({
  getDevilboxAudioContext: () => ({ createGain: () => ({ connect: () => {}, disconnect: () => {} }) }),
  noteToMidi: (n: string | number) => (typeof n === 'number' ? n : 60),
  timeToSeconds: (t: number) => t,
}));
vi.mock('@engine/mame/MAMEROMLoader', () => ({ loadVFXROMs: async () => null }));
vi.mock('../../MAMEEngine', () => {
  const engine = {
    init: async () => {},
    createInstance: () => 7,
    attachRenderer: (_h: number, _c: unknown, _o: unknown, _f: number, cb?: (f: number, sr: number) => void) => { beforeBlock = cb; },
    write: (_h: number, offset: number, byte: number) => { writes.push([offset, byte]); },
    scheduleAt: (_h: number, _t: number | undefined, fn: () => void) => fn(),
    setRom: () => {},
    deleteInstance: () => {},
    detachRenderer: () => {},
  };
  return { MAMEEngine: { getInstance: () => engine }, MAMESynthType: { VFX: 1 } };
});

import { VFXSynth } from '../VFXSynth';

/** Decode byte writes into (page, reg, value) register dispatches. */
function registers(): Array<{ page: number; reg: number; value: number }> {
  const out: Array<{ page: number; reg: number; value: number }> = [];
  let latch = 0;
  let page = 0;
  for (const [offset, byte] of writes) {
    latch = ((latch << 8) | byte) >>> 0;
    if ((offset & 3) === 3) {
      const reg = offset >> 2;
      if (reg === 15) page = latch & 0x7F;
      else out.push({ page, reg, value: latch });
      latch = 0;
    }
  }
  return out;
}
const last = (page: number, reg: number) => registers().filter(r => r.page === page && r.reg === reg).pop()?.value;

describe('VFXSynth named parameters', () => {
  beforeEach(() => { writes.length = 0; });

  it('resonance, wave and cutoff knobs change ES5506 registers of a held note', async () => {
    const synth = new VFXSynth();
    await synth.init();
    synth.triggerAttack(60, 0, 1);
    const k2Before = last(0, 7);
    const controlBefore = last(0, 0);

    writes.length = 0;
    synth.setParam('resonance', 0.2);
    expect(last(0, 7)).not.toBe(k2Before);

    writes.length = 0;
    synth.set('wave', 0.9);
    const control = last(0, 0);
    expect(control).toBeDefined();
    expect((control! >> 14) & 3).toBe(2);
    expect(control).not.toBe(controlBefore);

    writes.length = 0;
    beforeBlock?.(512, 48000);
    const k1Open = last(0, 9);
    synth.setParam('cutoff', 0.1);
    writes.length = 0;
    beforeBlock?.(512, 48000);
    const k1Closed = last(0, 9);
    expect(k1Open).toBeDefined();
    expect(k1Closed).toBeDefined();
    expect(k1Closed!).toBeLessThan(k1Open!);
  });
});
