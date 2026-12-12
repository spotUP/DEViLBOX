/**
 * The AY envelope switch and waveform buttons reach the chip as Furnace plays them (ay.cpp): the envelope
 * bit alone is silent (shape 0 at period 0 decays at once), so turning it on also sets a shape and
 * auto-envelope; the hardware panel's waveform buttons set the WAVE (mixer) macro.
 */
import { describe, expect, it } from 'vitest';
import { FurnaceMacroType, type FurnaceConfig, type FurnaceMacro } from '@typedefs/instrument';
import { DEFAULT_FURNACE } from '@/types/instrument/defaults';
import { encodeFurnaceInstrument } from '@lib/export/FurnaceInstrumentEncoder';
import { AY_DEFAULT_ENVELOPE_SHAPE, applyAyPanelControl, macroFirstStep, withAyMixer, type AyPanelControl } from '@/lib/furnace/chipMacroProfiles';

const step = (code: number, data: number[]): FurnaceMacro => ({ code, type: code, data, loop: -1, release: -1, mode: 0, speed: 1 });
// As the Quartet importer builds instrument 1: a volume sequence and a tone-only mixer.
const quartetAy = (): FurnaceConfig => ({
  ...DEFAULT_FURNACE, chipType: 6, ops: 2,
  macros: [step(FurnaceMacroType.VOL, [15, 14, 13, 12]), step(FurnaceMacroType.WAVE, [1])],
});

/** First value of each of the 22 standard macro slots in the encoded instrument, undefined when empty. */
function encodedFirstSteps(bytes: Uint8Array): (number | undefined)[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = view.getUint32(12, true);
  const out: (number | undefined)[] = [];
  for (let slot = 0; slot < 22; slot++) {
    const len = bytes[at];
    out.push(len > 0 ? view.getInt32(at + 7, true) : undefined);
    at += 7 + len * 4;
  }
  return out;
}

describe('AY envelope switch', () => {
  it('turning the envelope on uploads a shape and auto-envelope 1:1 with the mixer bit', () => {
    const cfg = { ...quartetAy(), macros: withAyMixer(quartetAy().macros, 1 | 4) };
    const slots = encodedFirstSteps(encodeFurnaceInstrument(cfg, 'env'));
    expect(slots[FurnaceMacroType.WAVE]).toBe(5);
    expect(slots[FurnaceMacroType.EX2]).toBe(AY_DEFAULT_ENVELOPE_SHAPE);
    expect(slots[FurnaceMacroType.EX3]).toBe(1);
    expect(slots[FurnaceMacroType.ALG]).toBe(1);
    expect(slots[FurnaceMacroType.VOL]).toBe(15);
  });

  it('keeps a shape and auto-envelope the instrument already has', () => {
    const own = [...quartetAy().macros, step(FurnaceMacroType.EX2, [14]), step(FurnaceMacroType.ALG, [2])];
    const macros = withAyMixer(own, 4);
    expect(macroFirstStep(macros, FurnaceMacroType.EX2)).toBe(14);
    expect(macroFirstStep(macros, FurnaceMacroType.ALG)).toBe(2);
    expect(macroFirstStep(macros, FurnaceMacroType.EX3)).toBeUndefined();
  });

  it('turning tone or noise on adds no envelope macros', () => {
    const macros = withAyMixer(quartetAy().macros, 3);
    expect(macroFirstStep(macros, FurnaceMacroType.WAVE)).toBe(3);
    expect(macroFirstStep(macros, FurnaceMacroType.EX2)).toBeUndefined();
  });
});

describe('AY hardware panel', () => {
  const panel = (control: AyPanelControl, value: number): FurnaceConfig => {
    const c = quartetAy();
    return { ...c, macros: applyAyPanelControl(c.macros, control, value) };
  };

  it('waveform buttons set the mixer macro the chip plays', () => {
    const noise = panel('source', 1);
    expect(macroFirstStep(noise.macros, FurnaceMacroType.WAVE)).toBe(2);
    const env = panel('source', 2);
    expect(encodedFirstSteps(encodeFurnaceInstrument(env, 'hw'))[FurnaceMacroType.WAVE]).toBe(4);
    expect(macroFirstStep(env.macros, FurnaceMacroType.EX2)).toBe(AY_DEFAULT_ENVELOPE_SHAPE);
  });

  it('noise box and shape knob write the mixer bit and EX2', () => {
    const n = panel('noise', 1);
    expect(macroFirstStep(n.macros, FurnaceMacroType.WAVE)).toBe(3);
    const s = panel('envelopeShape', 10);
    expect(macroFirstStep(s.macros, FurnaceMacroType.EX2)).toBe(10);
  });
});
