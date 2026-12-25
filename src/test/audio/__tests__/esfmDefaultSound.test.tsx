/**
 * A new ESFM instrument was all but silent (-57 dB) and its editor showed no operator controls: the default was an
 * OPN patch, and ESFM has no algorithm or feedback register, every operator routes itself (esfm block).
 *
 * Several operator fields reach an FM chip but had no control in the editor, or a control that named the wrong
 * thing. Each one is turned here in the editor, and the patch that comes out must sound different on its chip.
 */
import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { letEnginesStart } from '../realWebAudio';
import { chipAnswer, d, differenceDb, loadFurnaceEditorRig, play, power, stubCanvas, turn } from '../furnaceEditorRig';
import { getDefaultFurnaceConfig } from '@engine/factories/furnaceDefaultConfig';
import { FurnaceParser } from '@lib/import/formats/FurnaceParser';
import { encodeInstrumentAsINS2 } from '@lib/import/formats/furnace/FurnaceInstrumentParser';
import type { FurnaceConfig, SynthType } from '@typedefs/instrument';

beforeAll(loadFurnaceEditorRig, 120_000);

/** Level in dB of a held C-3, 40 to 280 ms after the start. */
async function levelOf(furnace: FurnaceConfig): Promise<number> {
  return 10 * Math.log10(power((await play(d.Platform.ESFM, furnace, 0.3)).subarray(1764, 12348)) + 1e-12);
}

describe('ESFM instruments', () => {
  it('a new instrument is loud enough to hear', async () => {
    expect(await levelOf(getDefaultFurnaceConfig('FurnaceESFM')!)).toBeGreaterThan(-35);
  }, 60_000);

  it('a saved patch without the ESFM block is not given the new routing', () => {
    const { esfm: _esfm, ...saved } = getDefaultFurnaceConfig('FurnaceESFM')!;
    expect(d.store.buildInstrumentConfig(1, { synthType: 'FurnaceESFM', furnace: saved }).furnace?.esfm).toBeUndefined();
    expect(d.store.buildInstrumentConfig(1, { synthType: 'FurnaceESFM' }).furnace?.esfm?.operators).toHaveLength(4);
  });

  it('a loaded .fui keeps delay, output level, left and right, and signed tuning', () => {
    const op = { delay: 5, outLvl: 6, modIn: 3, left: 1, right: 0, ct: -12, dt: -3, fixed: 0 };
    const ins = { name: 'Lead', type: 55, macros: [], samples: [], wavetables: [], esfm: { noise: 2, operators: [op, op, op, op] } };
    const bytes = encodeInstrumentAsINS2(ins as unknown as Parameters<typeof encodeInstrumentAsINS2>[0], 228);
    const { config } = FurnaceParser.parse(bytes.slice().buffer as ArrayBuffer);
    expect(config.esfm?.noise).toBe(2);
    expect(config.esfm?.operators[3]).toMatchObject({ ...op, left: true, right: false, fixed: false });
  });

  describe('editor', () => {
    afterEach(() => { cleanup(); vi.restoreAllMocks(); });

    it.each([['new', true], ['saved without the ESFM block', false]])('shows operator and routing controls: %s', (_name, withBlock) => {
      stubCanvas();
      const furnace = getDefaultFurnaceConfig('FurnaceESFM')!;
      if (!withBlock) delete furnace.esfm;
      d.store.useInstrumentStore.setState({ instruments: [d.store.buildInstrumentConfig(7, { synthType: 'FurnaceESFM', furnace })] });
      render(<d.Editor config={furnace} instrumentId={7} onChange={() => {}} />);
      for (const label of ['Total Level', 'Waveform', 'Output Level', 'Envelope Delay']) {
        expect(screen.queryAllByText(label).length, label).toBe(4);
      }
      expect(screen.queryByText('All Algorithms')).toBeNull();
      expect(screen.queryByText('Enabled')).toBeNull();
    });
  });
});

describe('operator controls of the FM chips', () => {
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });

  it.each<[SynthType, 'YM2612' | 'YM2151' | 'OPZ' | 'OPLL' | 'OPL3' | 'ESFM', string]>([
    ['FurnaceOPZ', 'OPZ', 'Waveform'],
    ['FurnaceOPZ', 'OPZ', 'Envelope Shift'],
    ['FurnaceOPZ', 'OPZ', 'Reverb'],
    ['FurnaceOPZ', 'OPZ', 'Fine Tune'],
    ['FurnaceOPZ', 'OPZ', 'Level Follows Volume'],
    ['FurnaceOPLL', 'OPLL', 'Vibrato'],
    ['FurnaceOPLL', 'OPLL', 'Key Scale Rate'],
    ['FurnaceOPLL', 'OPLL', 'Sustain'],
    ['FurnaceOPLL', 'OPLL', 'Operator 1 Half Sine'],
    ['FurnaceOPLL', 'OPLL', 'Operator 2 Half Sine'],
    ['FurnaceOPN', 'YM2612', 'Level Follows Volume'],
    ['FurnaceOPM', 'YM2151', 'Level Follows Volume'],
    ['FurnaceESFM', 'ESFM', 'Level Follows Volume'],
    ['FurnaceOPL', 'OPL3', 'Level Follows Volume'],
    // The default carrier reaches its second decay after about 1 s: a 0.3 s note hears no difference.
    ['FurnaceOPN', 'YM2612', 'Sustain Rate'],
    ['FurnaceOPM', 'YM2151', 'Sustain Rate'],
    ['FurnaceOPZ', 'OPZ', 'Sustain Rate'],
  ])('%s on %s: %s changes the sound', async (synthType, platform, label) => {
    const { before, after } = turn(synthType, label);
    const chip = d.Platform[platform];
    // Held 1.75 s for the second decay, then released: the OPZ reverb only acts on the tail.
    const original = await play(chip, before, 2.25, 1.75);
    expect(power(original)).toBeGreaterThan(1e-6);
    expect(differenceDb(original, await play(chip, before, 2.25, 1.75)), 'the same patch twice').toBeLessThan(-60);
    const changed = await play(chip, after, 2.25, 1.75);
    const from = label === 'Reverb' ? Math.round(1.75 * 44100) : 0;
    expect(differenceDb(original.subarray(from), changed.subarray(from))).toBeGreaterThan(-40);
  }, 60_000);

  it('shows only the fields the chip has', () => {
    const shown = (synthType: SynthType) => {
      cleanup();
      stubCanvas();
      const furnace = getDefaultFurnaceConfig(synthType)!;
      // The editor shows the controls of the chip the instrument plays on, which is the synth type in the store.
      d.store.useInstrumentStore.setState({ instruments: [d.store.buildInstrumentConfig(7, { synthType, furnace })] });
      render(<d.Editor config={furnace} instrumentId={7} onChange={() => {}} />);
      return (label: string) => screen.queryAllByText(label).length;
    };
    const opz = shown('FurnaceOPZ');
    expect(['Enabled', 'Vibrato', 'Sustain', 'Key Scale Rate', 'Key Scale Level', 'Amplitude Depth', 'Vibrato Depth'].map(opz)).toEqual([4, 0, 0, 0, 0, 0, 0]);
    const opll = shown('FurnaceOPLL');
    expect(['Enabled', 'Vibrato', 'Waveform', 'Level Follows Volume', 'SSG Envelope'].map(opll)).toEqual([0, 2, 0, 0, 0]);
    // The OPLL carrier level has four bits.
    expect(screen.getAllByRole('slider', { name: 'Total Level' }).map((k) => k.getAttribute('aria-valuemax'))).toEqual(['63', '15']);
  });
});

describe('a controller on an FM operator', () => {
  /** The chip register at `address` with a key held and `param` set to `value`. */
  async function registerAfter(platform: number, synthType: SynthType, param: string, value: number, address: number): Promise<number> {
    const ctx = new OfflineAudioContext(2, 13230, 44100);
    const resumeRender = letEnginesStart(ctx);
    d.setContext(ctx as unknown as AudioContext);
    const synth = new d.Synth(platform);
    synth.setFurnaceInstrumentIndex(513);
    await synth.uploadInstrumentFromConfig({ ...getDefaultFurnaceConfig(synthType)! }, 'patch');
    await synth.ready;
    d.Engine.getInstance().getOrCreateSharedGain()?.connect(ctx.destination);
    let read = -1;
    void ctx.suspend(0.02).then(async () => { synth.triggerAttack('C3', 0.02, 0.8); await chipAnswer(platform); await resumeRender(); });
    void ctx.suspend(0.1).then(async () => { synth.set(param, value); await chipAnswer(platform); await resumeRender(); });
    void ctx.suspend(0.2).then(async () => { read = (await chipAnswer(platform))[address]; await resumeRender(); });
    await ctx.startRendering();
    synth.dispose();
    return read;
  }

  // Register 80h holds sustain level (high four bits) and release rate, 60h of the OPL attack (high) and decay.
  it.each<[SynthType, 'YM2612' | 'OPL3', string, number, number]>([
    ['FurnaceOPN', 'YM2612', 'fmOp0SL', 0x80, 4],
    ['FurnaceOPN', 'YM2612', 'fmOp0RR', 0x80, 0],
    ['FurnaceOPL', 'OPL3', 'fmOp0AR', 0x60, 4],
  ])('%s on %s: %s covers the whole range once', async (synthType, platform, param, address, shift) => {
    const chip: number[] = [];
    for (const value of [0, 0.25, 0.5, 0.75, 1]) {
      chip.push(((await registerAfter(d.Platform[platform], synthType, param, value, address)) >> shift) & 15);
    }
    expect(chip).toEqual([0, 4, 8, 11, 15]);
  }, 120_000);
});
