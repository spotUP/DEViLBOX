/**
 * OB-Xf .fxp through the preset registry. Fixture: Flute.fxp, copied from
 * third-party/OB-Xf-main/assets/installer/Surge Synth Team/OB-Xf/Patches/Winds (John Valentine, CC0 / Public Domain).
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const setParameter = vi.fn();
vi.mock('@engine/ToneEngine', () => ({ getToneEngine: () => ({ instancesOf: () => [{ setParameter }] }) }));

import { presetFormatFor } from '../index';
import { OBXF_PARAMETER_ORDER, OBXF_PARAM_ID } from '@engine/vstbridge/obxfParams';
import { SYNTH_REGISTRY } from '@engine/vstbridge/synth-registry';

const FILE = 'src/lib/import/__tests__/fixtures/obxf/Flute.fxp';
const bytes = new Uint8Array(readFileSync(resolve(__dirname, '../../../..', FILE)));

/** The Flute file with attributes of its XML changed (null: taken out). */
const flute = (changes: Record<string, string | null>, child = ''): Uint8Array => {
  let xml = new TextDecoder().decode(bytes.subarray(68)).replace(/\0[^]*$/, '');
  for (const [key, value] of Object.entries(changes)) {
    xml = xml.replace(new RegExp(` ${key}="[^"]*"`), '');
    if (value !== null) xml = xml.replace(/<OB-Xf/, `<OB-Xf ${key}="${value}"`);
  }
  if (child) xml = xml.replace(/\/>\s*$/, `>${child}</OB-Xf>`);
  const text = new TextEncoder().encode(xml);
  const out = new Uint8Array(68 + text.length + 1);
  out.set(bytes.subarray(0, 68));
  out.set(text, 68);
  new DataView(out.buffer).setUint32(56, text.length + 9, false);
  new DataView(out.buffer).setUint32(64, text.length, true);
  return out;
};
const read = async (file: Uint8Array) => (await presetFormatFor(file, 'x.fxp')!.parse(file, 'x.fxp')).presets[0];

describe('OB-Xf .fxp preset format', () => {
  // StateManager::populateProgramFromXml: before 2025-12-13 the unison knob ran over 1-8 voices, since then over 1-32
  it('turns the unison voices of an older file into those of the newer knob', async () => {
    for (const [version, stored, expected] of [['2025-11-14', 1, 7 / 31], ['2025-11-14', 0.143, 1 / 31], ['2025-12-13', 7 / 31, 7 / 31], ['2026-01-01', 1, 1]] as const) {
      const preset = await read(flute({ 'ob-xf_version': version, UnisonVoices: String(stored) }));
      expect((preset.config!.parameters as Record<string, number>).UnisonVoices, version).toBeCloseTo(expected, 5);
    }
  });

  it('keeps the pan of the voices and the switches of a later OB-Xf, and gives a default to what the file leaves out', async () => {
    const preset = await read(flute({ PanVoice3: '0.9', VoiceReassign: '1.0', Osc2Keytrack: '0.0', PanVoice1: null, OscBrightness: null }));
    expect(preset.config!.parameters).toMatchObject({ PanVoice3: 0.9, VoiceReassign: 1, Osc2Keytrack: 0, PanVoice1: 0.5, OscBrightness: 1 });
    expect(preset.notes).toEqual([]);
    expect((await read(flute({ Osc2Keytrack: null }))).config!.parameters).toMatchObject({ VoiceReassign: 0, Osc2Keytrack: 1 });
  });

  it('says what it leaves out: an unknown setting, a used voice matrix', async () => {
    expect((await read(flute({ Wobble: '1' }, '<VoiceMatrix><row/></VoiceMatrix>'))).notes).toEqual(['Not in this OB-Xf engine: Wobble, VoiceMatrix']);
    expect((await read(flute({}, '<VoiceMatrix/>'))).notes).toEqual([]);
  });

  it('is picked by the registry (not Surge) and gives the OB-Xf parameters by name', async () => {
    const format = presetFormatFor(bytes, 'Flute.fxp');
    expect(format?.id).toBe('obxf-fxp');
    const { presets, errors } = await format!.parse(bytes, 'Flute.fxp');
    expect(errors).toEqual([]);
    expect(presets).toHaveLength(1);
    expect(presets[0].name).toBe('Flute');
    const parameters = presets[0].config!.parameters as Record<string, number>;
    expect(parameters.Volume).toBeCloseTo(0.6);
    expect(parameters.Osc1PulseWave).toBe(1);
    expect(parameters.UnisonDetune).toBeCloseTo(0.25);
    for (const key of Object.keys(parameters)) expect(OBXF_PARAM_ID[key]).toBeTypeOf('number');
    expect(Object.keys(parameters).length).toBeGreaterThan(80);
  });

  it('matches the WASM enum size and the OB-Xf descriptor re-applies config.parameters', () => {
    expect(OBXF_PARAMETER_ORDER).toHaveLength(104); // the shipped engine lists as many: genericPanelShowsEveryKnob.test.tsx
    const desc = SYNTH_REGISTRY.get('OBXf')!;
    expect(desc.configKey).toBe('parameters');
    expect(desc.paramMapping?.FilterCutoff).toBe(OBXF_PARAMETER_ORDER.indexOf('FilterCutoff'));
  });

  it('survives a JSON save/reload and reaches the engine and the editor config on apply', async () => {
    const format = presetFormatFor(bytes, 'Flute.fxp')!;
    const preset = (await format.parse(bytes, 'Flute.fxp')).presets[0];
    const saved = JSON.parse(JSON.stringify(preset));
    expect(saved).toEqual(preset);
    const update = vi.fn();
    expect(await format.apply(saved, { instrumentId: 1, update })).toBeNull();
    expect(setParameter).toHaveBeenCalledWith(OBXF_PARAM_ID.Volume, preset.config!.parameters!.Volume);
    expect(update).toHaveBeenCalledWith({ parameters: preset.config!.parameters });
  });
});
