// @vitest-environment node
/**
 * The PAD part of a new ZynAddSubFX instrument was 7 dB louder than its ADD part (owner decision 2026-12-25: lower it).
 * Only the start sound moves: a song or preset that stored no PAD volume still sounds like the old 0.8.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { installRealWebAudio, resolveWorkletsFromPublic, servePublicToFetch } from '@/test/audio/realWebAudio';
import { setDevilboxAudioContext } from '@/utils/audio-context';
import { getInitialConfig } from '@stores/instrument/presetOps';
import { applySynthTypeDefaults } from '@stores/instrument/synthTypeDefaults';
import { buildInstrumentConfig } from '@stores/useInstrumentStore';
import { DEFAULT_ZYNADDSUBFX, ZYNADDSUBFX_XML_PRESETS } from '../zynaddsubfx/ZynAddSubFXSynth';
import { FACTORY_PRESETS } from '@constants/factoryPresets';

beforeAll(() => { installRealWebAudio(); resolveWorkletsFromPublic(); servePublicToFetch(); });

const START = 0.7165;

/** Level in dB of a held C-4 at velocity 0.8, 0.35 to 0.6 s. */
async function level(config: Record<string, number>): Promise<number> {
  const rate = 44100;
  const context = new OfflineAudioContext(2, rate * 0.6, rate);
  setDevilboxAudioContext(context as unknown as AudioContext);
  const { ZynAddSubFXSynthEngine } = await import('../zynaddsubfx/ZynAddSubFXSynth');
  const synth = new ZynAddSubFXSynthEngine(config);
  synth.output.connect(context.destination);
  await synth.ensureInitialized();
  const at = (time: number, act: () => unknown) => void context.suspend(time).then(async () => { await act(); await new Promise((r) => setTimeout(r, 20)); await context.resume(); });
  at(0.02, () => expect.poll(() => Reflect.get(synth, 'isInitialized'), { timeout: 10000 }).toBe(true));
  at(0.25, () => synth.triggerAttack('C4', undefined, 0.8));
  const held = (await context.startRendering()).getChannelData(0).slice(0.35 * rate, 0.6 * rate);
  synth.dispose();
  return 10 * Math.log10(held.reduce((s, v) => s + v * v, 0) / held.length + 1e-14);
}

describe('ZynAddSubFX PAD start volume', () => {
  it('is lower on every way to make a new instrument', () => {
    const picked = buildInstrumentConfig(1, { synthType: 'ZynAddSubFX' });
    applySynthTypeDefaults(picked, 'ZynAddSubFX', false);
    expect(picked.zynaddsubfx?.padVolume).toBeCloseTo(START, 3);
    expect(getInitialConfig('ZynAddSubFX').zynaddsubfx?.padVolume).toBeCloseTo(START, 3);
  });

  it('leaves a missing key, a stored level and the XML bank presets at their level', () => {
    expect(DEFAULT_ZYNADDSUBFX.padVolume).toBe(0.8);
    expect(buildInstrumentConfig(1, { synthType: 'ZynAddSubFX', zynaddsubfx: { padEnable: 1 } }).zynaddsubfx?.padVolume ?? 0.8).toBe(0.8);
    expect(buildInstrumentConfig(1, { synthType: 'ZynAddSubFX', zynaddsubfx: { padVolume: 0.8 } }).zynaddsubfx?.padVolume).toBe(0.8);
    // The bank of that day. DEViLBOX's own later sounds start from the new level and carry a trim (zynPresetLevels.test.ts).
    const bank = FACTORY_PRESETS.filter((p) => p.synthType === 'ZynAddSubFX' && p.name! in ZYNADDSUBFX_XML_PRESETS);
    expect(bank.length).toBe(Object.keys(ZYNADDSUBFX_XML_PRESETS).length);
    expect(bank.filter((p) => (p.zynaddsubfx?.padVolume ?? 0.8) !== 0.8).map((p) => p.name)).toEqual([]);
  });

  it('sounds 7 dB lower with PAD alone; a song without the key sounds as before', async () => {
    const start = getInitialConfig('ZynAddSubFX').zynaddsubfx as unknown as Record<string, number>;
    const pad = { addEnable: 0, padEnable: 1 };
    const [fresh, missing, stored] = [await level({ ...start, ...pad }), await level(pad), await level({ ...pad, padVolume: 0.8 })];
    console.log('ZYNPAD', fresh.toFixed(2), missing.toFixed(2), stored.toFixed(2));
    expect(missing - fresh).toBeGreaterThan(6.5);
    expect(missing - fresh).toBeLessThan(7.5);
    expect(Math.abs(missing - stored)).toBeLessThan(0.2);
  }, 60000);
});
