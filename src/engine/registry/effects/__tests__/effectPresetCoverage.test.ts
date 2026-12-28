/**
 * Every effect in the master effect picker ships a varied preset bank, and
 * every preset only sets real parameters inside their real range.
 *
 * Ranges come from the descriptor's ParameterDef list when it has one,
 * otherwise from the literal min/max of the effect editor's Knob for that key.
 */
import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { EffectRegistry } from '../../EffectRegistry';
import '../index';
import { AVAILABLE_EFFECTS } from '@constants/unifiedEffects';
import { getDefaultEffectParameters } from '@engine/factories/effectDefaultParameters';

const MIN_PRESETS = 6;

/** Types that cannot reach MIN_PRESETS yet, with the reason. Each must still be below it. */
const EXEMPT: Record<string, string> = {
  Neural: 'model based, parameters depend on the loaded model',
  PhonoFilter: 'one parameter with two modes',
  LemusBbe362: 'lemus ships one factory preset, Default',
  QZfilter: 'raw biquad coefficients, arbitrary values can make the filter unstable',
  Tumult: 'no editor ranges to validate against yet',
  TapeSimulator: 'no editor ranges to validate against yet',
  ReRebirthDistortion: 'no editor ranges to validate against yet',
  ReRebirthDelay: 'no editor ranges to validate against yet',
  ReRebirthCompressor: 'no editor ranges to validate against yet',
  ReRebirthPatternFilter: 'no editor ranges to validate against yet',
  WAMBigMuff: 'WAM plugin, parameters live in the plugin',
  WAMTS9: 'WAM plugin, parameters live in the plugin',
  WAMQuadraFuzz: 'WAM plugin, parameters live in the plugin',
  WAMDistoMachine: 'WAM plugin, parameters live in the plugin',
  WAMVoxAmp: 'WAM plugin, parameters live in the plugin',
  WAMStonePhaser: 'WAM plugin, parameters live in the plugin',
  WAMPingPongDelay: 'WAM plugin, parameters live in the plugin',
  WAMFaustDelay: 'WAM plugin, parameters live in the plugin',
  WAMPitchShifter: 'WAM plugin, parameters live in the plugin',
  WAMGraphicEQ: 'WAM plugin, parameters live in the plugin',
  WAMPedalboard: 'WAM plugin, parameters live in the plugin',
};

/** Editors whose knobs run 0..1 while the stored parameter runs 0..100. */
const KNOB_SCALE: Record<string, number> = { ToneArm: 100 };

/** effect type -> { key -> [min, max] } read from the editor Knob literals. */
function editorKnobRanges(): Record<string, Record<string, [number, number]>> {
  const dir = path.resolve(__dirname, '../../../../components/effects/editors');
  const index = fs.readFileSync(path.join(dir, 'index.tsx'), 'utf8');
  const table = index.slice(index.indexOf('const EFFECT_EDITORS'));
  const typeToEditor: Record<string, string> = {};
  for (const m of table.slice(0, table.indexOf('};')).matchAll(/(\w+):\s*(\w+)/g)) typeToEditor[m[1]] = m[2];

  const editors: Record<string, Record<string, [number, number]>> = {};
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.tsx'))) {
    const parts = fs.readFileSync(path.join(dir, file), 'utf8').split(/export const (\w+Editor)\b/);
    for (let i = 1; i < parts.length; i += 2) {
      const ranges: Record<string, [number, number]> = {};
      for (const k of parts[i + 1].matchAll(/<Knob([\s\S]*?)\/>/g)) {
        const body = k[1];
        const key = (body.match(/(?:onUpdateParameter|onChange|set\w*|update)\(\s*'(\w+)'\s*,(?!\s*-?\d)/) ?? body.match(/paramKey="[^"]*?(\w+)"/))?.[1];
        const min = body.match(/min=\{(-?[\d.]+)\}/);
        const max = body.match(/max=\{(-?[\d.]+)\}/);
        if (key && min && max && !ranges[key]) ranges[key] = [Number(min[1]), Number(max[1])];
      }
      editors[parts[i]] = ranges;
    }
  }
  const out: Record<string, Record<string, [number, number]>> = {};
  for (const [type, editor] of Object.entries(typeToEditor)) out[type] = editors[editor] ?? {};
  return out;
}

describe('master effect presets', () => {
  it('every picker effect has a valid, varied preset bank', async () => {
    const knobRanges = editorKnobRanges();
    const types = [...new Set(AVAILABLE_EFFECTS.map((e) => e.type ?? 'Neural'))];
    const problems: string[] = [];

    for (const type of types) {
      const desc = await EffectRegistry.ensure(type).catch(() => undefined);
      // No descriptor: EffectFactory builds it, the picker reads EffectRegistry.getPresets()
      // and the EffectFactory defaults. Skipped when it has no store parameters at all
      // (Fil4EQ: no stored bands means flat, its card has its own genre-curve picker).
      const defaults = desc ? desc.getDefaultParameters() : getDefaultEffectParameters(type);
      if (!desc && Object.keys(defaults).length === 0) continue;
      const presets = desc ? desc.presets ?? [] : EffectRegistry.getPresets(type);

      if (EXEMPT[type]) {
        if (presets.length >= MIN_PRESETS) problems.push(`${type}: has ${presets.length} presets, remove it from EXEMPT`);
      } else if (presets.length < MIN_PRESETS) {
        problems.push(`${type}: only ${presets.length} presets`);
      }

      const names = presets.map((pr) => pr.name);
      if (new Set(names).size !== names.length) problems.push(`${type}: duplicate preset names`);

      const defRanges = Object.fromEntries((desc?.parameters ?? []).map((d) => [d.key, [d.min, d.max] as const]));
      const scale = KNOB_SCALE[type] ?? 1;
      for (const preset of presets) {
        for (const [key, value] of Object.entries(preset.params)) {
          if (!(key in defaults)) { problems.push(`${type} / ${preset.name}: unknown key ${key}`); continue; }
          if (typeof value !== typeof defaults[key]) { problems.push(`${type} / ${preset.name}: ${key} has wrong type`); continue; }
          if (typeof value !== 'number') continue;
          const knob = knobRanges[type]?.[key];
          const range = defRanges[key] ?? (knob && [knob[0] * scale, knob[1] * scale]);
          const [min, max] = range ?? [undefined, undefined];
          if ((min !== undefined && value < min) || (max !== undefined && value > max)) {
            problems.push(`${type} / ${preset.name}: ${key}=${value} outside ${min}..${max}`);
          }
        }
      }
    }
    expect(problems).toEqual([]);
  });
});
