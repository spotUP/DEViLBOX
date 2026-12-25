/**
 * The operator cards show the fields Furnace shows for each FM chip, and every one of them reaches the chip.
 */
import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { letEnginesStart } from '../realWebAudio';
import { chipAnswer, d, differenceDb, loadFurnaceEditorRig, play, stubCanvas, turn } from '../furnaceEditorRig';
import { getDefaultFurnaceConfig } from '@engine/factories/furnaceDefaultConfig';
import type { FurnaceConfig, SynthType } from '@typedefs/instrument';

beforeAll(loadFurnaceEditorRig, 120_000);

describe('every operator control reaches the registers of its chip', () => {
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });

  /** All registers of the chip 80 ms into a C-3, for each patch in turn. One context for all: a context keeps its memory until the file ends. */
  async function registersOf(platform: number, patches: FurnaceConfig[]): Promise<Uint8Array[]> {
    const ctx = new OfflineAudioContext(2, Math.round((0.1 + patches.length * 0.2) * 44100), 44100);
    const resumeRender = letEnginesStart(ctx);
    d.setContext(ctx as unknown as AudioContext);
    const synth = new d.Synth(platform);
    synth.setFurnaceInstrumentIndex(513);
    await synth.uploadInstrumentFromConfig({ ...patches[0] }, 'patch');
    await synth.ready;
    d.Engine.getInstance().getOrCreateSharedGain()?.connect(ctx.destination);
    const read: Uint8Array[] = [];
    patches.forEach((patch, i) => {
      const start = 0.02 + i * 0.2;
      void ctx.suspend(start).then(async () => {
        await synth.uploadInstrumentFromConfig({ ...patch }, 'patch');
        synth.triggerAttack('C3', start, 0.8);
        await chipAnswer(platform);
        await resumeRender();
      });
      void ctx.suspend(start + 0.08).then(async () => {
        read[i] = (await chipAnswer(platform)).slice();
        synth.triggerRelease('C3', start + 0.08);
        await resumeRender();
      });
    });
    await ctx.startRendering();
    synth.dispose();
    return read;
  }

  /** The register bits that differ between two patches, one number for each register. */
  async function changedBits(platform: number, before: FurnaceConfig, after: FurnaceConfig): Promise<number[]> {
    const [a, b] = await registersOf(platform, [before, after]);
    return [...a].map((value, i) => value ^ b[i]).filter((bits) => bits !== 0);
  }
  const withOperators = (synthType: SynthType, fields: Partial<FurnaceConfig['operators'][number]>): FurnaceConfig => {
    const furnace = getDefaultFurnaceConfig(synthType)!;
    return { ...furnace, operators: furnace.operators.map((op) => ({ ...op, ...fields })) };
  };

  const OPN = ['Enabled', 'Total Level', 'Multiplier', 'Detune', 'Attack Rate', 'Decay Rate', 'Sustain Level', 'Sustain Rate',
    'Release Rate', 'Rate Scaling', 'Amplitude Modulation', 'SSG Envelope', 'Level Follows Volume'];
  const OPM = [...OPN.filter((label) => label !== 'SSG Envelope'), 'Coarse Detune'];
  const OPLL = ['Total Level', 'Multiplier', 'Key Scale Level', 'Attack Rate', 'Decay Rate', 'Sustain Level', 'Release Rate',
    'Amplitude Modulation', 'Vibrato', 'Sustain', 'Key Scale Rate'];
  const Y8950 = [...OPLL, 'Level Follows Volume'];
  const OPL = [...Y8950, 'Waveform'];
  const ALL = new Set([...OPN, ...OPM, ...OPL, 'Envelope Shift', 'Reverb', 'Fine Tune', 'Tremolo Sensitivity', 'Total Level Ramp',
    'Fixed Frequency', 'Amplitude Depth', 'Vibrato Depth']);

  // Furnace's OPZ register list keeps one byte for the two registers at 40h and one for the two at C0h, so it shows only
  // the last write. These fields are heard instead, here below and in esfmDefaultSound.test.tsx.
  const OPZ_SHARED = ['Multiplier', 'Detune', 'Waveform', 'Fine Tune', 'Coarse Detune', 'Sustain Rate'];

  // The fields are those of Furnace's instrument editor (insTabFM.cpp); table in
  // thoughts/shared/research/furnace-fm-operator-controls-2026-12-25.md.
  it.each<[SynthType, 'YM2612' | 'YM2151' | 'OPZ' | 'OPLL' | 'OPL3' | 'OPL4' | 'Y8950' | 'ESFM', string[]]>([
    ['FurnaceOPN', 'YM2612', OPN],
    ['FurnaceOPM', 'YM2151', OPM],
    ['FurnaceOPZ', 'OPZ', [...OPM, 'Waveform', 'Envelope Shift', 'Reverb', 'Fine Tune', 'Tremolo Sensitivity', 'Total Level Ramp', 'Fixed Frequency']],
    ['FurnaceOPL', 'OPL3', OPL],
    ['FurnaceOPL4', 'OPL4', OPL],
    ['FurnaceY8950', 'Y8950', Y8950],
    ['FurnaceOPLL', 'OPLL', OPLL],
    ['FurnaceESFM', 'ESFM', [...OPL, 'Detune', 'Amplitude Depth', 'Vibrato Depth', 'Fixed Frequency']],
  ])('%s shows the fields Furnace shows, and each one is written', async (synthType, platform, fields) => {
    const furnace = getDefaultFurnaceConfig(synthType)!;
    const problems: string[] = [];
    const turned: Array<{ label: string; after: FurnaceConfig }> = [];
    stubCanvas();
    d.store.useInstrumentStore.setState({ instruments: [d.store.buildInstrumentConfig(7, { synthType, furnace })] });
    render(<d.Editor config={furnace} instrumentId={7} onChange={() => {}} />);
    const keys = new Map<string, string>();
    for (const label of ALL) {
      const knob = screen.queryAllByRole('slider', { name: label }).at(-1);
      const isShown = knob !== undefined || screen.queryAllByText(label).length > 0;
      if (isShown !== fields.includes(label)) problems.push(`${label}: ${isShown ? 'shown, the chip has none' : 'missing'}`);
      else if (isShown && !(synthType === 'FurnaceOPZ' && OPZ_SHARED.includes(label))) {
        // A field that already holds its highest value goes to its lowest.
        keys.set(label, knob && knob.getAttribute('aria-valuenow') === knob.getAttribute('aria-valuemax') ? 'Home' : 'End');
      }
    }
    for (const [label, key] of keys) {
      turned.push({ label, after: turn(synthType, label, furnace, key).after });
    }
    // The plain patch again at the end: a register that differs there follows the earlier notes, so it proves nothing.
    const chips = await registersOf(d.Platform[platform], [furnace, ...turned.map((t) => t.after), furnace]);
    const plain = chips[0];
    expect(plain.some((value) => value !== 0)).toBe(true);
    turned.forEach(({ label }, n) => {
      if (chips[n + 1].every((value, i) => value === plain[i] || chips.at(-1)![i] !== plain[i])) problems.push(`${label}: not written`);
    });
    expect(problems).toEqual([]);
  }, 180_000);

  it('OPZ multiplier and both detunes change the sound', async () => {
    const plain = await play(d.Platform.OPZ, getDefaultFurnaceConfig('FurnaceOPZ')!, 0.3);
    // Detune +4 is the chip's minus zero, the same pitch as 0; the lowest value is -3.
    for (const label of ['Multiplier', 'Detune', 'Coarse Detune']) {
      expect(differenceDb(plain, await play(d.Platform.OPZ, turn('FurnaceOPZ', label, undefined, label === 'Detune' ? 'Home' : 'End').after, 0.3)), label).toBeGreaterThan(-40);
    }
  }, 60_000);

  it('OPZ level ramp and tremolo sensitivity set their own bits', async () => {
    const ramp = turn('FurnaceOPZ', 'Total Level Ramp');
    expect(await changedBits(d.Platform.OPZ, ramp.before, ramp.after)).toEqual([0x80]);
    const tremolo = turn('FurnaceOPZ', 'Tremolo Sensitivity');
    expect(await changedBits(d.Platform.OPZ, tremolo.before, tremolo.after)).toEqual([0x60]);
  }, 60_000);

  it('OPZ pitch control gives a fixed frequency to the operator macros, and block and number still set it without them', async () => {
    const fixed = withOperators('FurnaceOPZ', { egt: true });
    const step = { code: 11, type: 11, data: [5], loop: -1, release: -1, mode: 0 };
    const withMacro = { ...fixed, opMacroArrays: [[step], [step], [step], [step]] };
    const { before, after } = turn('FurnaceOPZ', 'Pitch Control', withMacro);
    expect((await changedBits(d.Platform.OPZ, before, after)).length).toBeGreaterThan(0);
    const number = turn('FurnaceOPZ', 'Frequency Number', withOperators('FurnaceOPZ', { egt: true, sus: true }));
    expect((await changedBits(d.Platform.OPZ, number.before, number.after)).length).toBeGreaterThan(0);
  }, 60_000);

  it.each<[SynthType, number]>([['FurnaceOPL', 2], ['FurnaceOPL4', 2], ['FurnaceY8950', 2], ['FurnaceESFM', 2], ['FurnaceOPLL', 1]])(
    '%s: key scale level step 1 is the second weakest, stored as %i', (synthType, bits) => {
      const { after } = turn(synthType, 'Key Scale Level', withOperators(synthType, { ksl: 0 }), 'ArrowUp');
      expect(after.operators.map((op) => op.ksl ?? 0).filter((ksl) => ksl !== 0)).toEqual([bits]);
      cleanup();
      render(<d.Editor config={after} instrumentId={7} onChange={() => {}} />);
      expect(screen.getAllByRole('slider', { name: 'Key Scale Level' }).at(-1)?.getAttribute('aria-valuenow')).toBe('1');
    });

  it('an OPLL instrument that plays a preset of the chip says which operator setting still counts', async () => {
    const preset = { ...getDefaultFurnaceConfig('FurnaceOPLL')!, opllPreset: 3 };
    const attack = turn('FurnaceOPLL', 'Attack Rate', { ...preset, operators: preset.operators.map((op) => ({ ...op, ar: 4 })) });
    expect(screen.queryByText(/uses only the Total Level of Operator 2/)).not.toBeNull();
    expect(await changedBits(d.Platform.OPLL, attack.before, attack.after)).toEqual([]);
    const level = turn('FurnaceOPLL', 'Total Level', preset);
    expect((await changedBits(d.Platform.OPLL, level.before, level.after)).length).toBeGreaterThan(0);
  }, 60_000);
});
