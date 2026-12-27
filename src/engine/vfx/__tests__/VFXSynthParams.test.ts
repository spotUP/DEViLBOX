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
vi.mock('@engine/mame/MAMEROMLoader', () => ({ loadVFXROMs: async () => null, loadVFXFirmware: async () => null }));
vi.mock('../../MAMEEngine', () => {
  const engine = {
    init: async () => {},
    createInstance: () => 7,
    attachRenderer: (_h: number, _c: unknown, _o: unknown, _f: number, cb?: (f: number, sr: number) => void) => { beforeBlock = cb; },
    write: (_h: number, offset: number, byte: number) => { writes.push([offset, byte]); },
    scheduleAt: (_h: number, _t: number | undefined, fn: () => void) => fn(),
    setRom: () => {},
    vfxSetOutputRate: () => {}, vfxSetFirmware: () => false, vfxSelectEffect: () => -1, vfxSetEffectParam: () => {}, vfxSetEffectController: () => {},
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

describe('a volume command on one of two held VFX notes', () => {
  const LVOL = 2, LVRAMP = 3, K1 = 9;
  /** Two notes, 200 blocks, the command for the second, `blocks` more: the registers written after the command. */
  async function play(velocity: number, level?: number, blocks = 200) {
    writes.length = 0;
    const synth = new VFXSynth();
    await synth.init();
    synth.triggerAttack(60, 0, 1);
    synth.triggerAttack(66, 0, velocity);
    const run = (count: number) => { for (let i = 0; i < count; i++) beforeBlock?.(512, 48000); };
    run(200);
    const before = last(1, LVOL)!;
    writes.length = 0;
    if (level !== undefined) synth.setKeyLevel(66, level, 0);
    run(blocks);
    const all = registers();
    const values = (reg: number) => all.filter((r) => r.page === 1 && r.reg === reg).map((r) => r.value);
    return { before, other: all.filter((r) => r.page === 0), levels: values(LVOL), ramps: values(LVRAMP), filter: values(K1) };
  }

  it('gives it the level of a note struck at that velocity, slides there, and leaves the other note and the filter', async () => {
    const loud = await play(1);
    const commanded = await play(1, 0.5);
    const struck = await play(0.5);
    expect(loud.levels.at(-1)! - struck.levels.at(-1)!).toBeGreaterThan(0x1000);
    expect(Math.abs(commanded.levels.at(-1)! - struck.levels.at(-1)!)).toBeLessThanOrEqual(1);
    expect(commanded.levels[0]).toBe(commanded.before);
    expect(commanded.ramps[0]).not.toBe(0);
    expect(commanded.other).toEqual(loud.other);
    expect(commanded.filter).toEqual(loud.filter);
  });

  it('is silent at volume 0', async () => {
    const silent = await play(1, 0);
    expect(silent.before).toBeGreaterThan(0);
    expect(silent.levels.at(-1)).toBe(0);
    expect(silent.ramps.at(-1)).toBe(0);
  });
});
