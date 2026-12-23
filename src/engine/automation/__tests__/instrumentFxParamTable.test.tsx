/**
 * The lane table of instrument effects (instrumentFxParams.json) is read off the effect editors: every knob whose
 * parameter has a live setter, under the label, range and scale the knob has. This test draws every editor and compares.
 * After a change to an editor: UPDATE_FX_LANES=1 npx vitest run <this file>, and read the diff of the table.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { EffectConfig } from '@typedefs/instrument';

interface KnobSeen { value: number; label?: string; min: number; max: number; step?: number; logarithmic?: boolean; unit?: string; onChange: (v: number) => void }
const seen = vi.hoisted(() => ({ knobs: [] as unknown[] }));
vi.mock('@components/controls/Knob', () => ({ Knob: (props: unknown) => { seen.knobs.push(props); return null; } }));

import '@engine/registry/effects';
import { getVisualEffectEditor } from '@components/effects/editors';
import { AVAILABLE_EFFECTS } from '@constants/unifiedEffects';
import { getDefaultEffectParameters } from '@engine/factories/effectDefaultParameters';
import { INSTRUMENT_FX_LEFT_OUT, instrumentFxDefsOfType, instrumentFxRest } from '../InstrumentFxAutomationParams';
import { getMasterFxParamDefs } from '../MasterFxAutomationParams';

const TABLE = resolve(__dirname, '../instrumentFxParams.json');
const SETTERS = readFileSync(resolve(__dirname, '../../tone/EffectParameterEngine.ts'), 'utf8');

/** The keys applyEffectParametersDiff sets for each effect type; 'any' when it hands every key on. */
function liveSetters(): Map<string, Set<string> | 'any'> {
  const body = SETTERS.slice(SETTERS.indexOf('export function applyEffectParametersDiff'), SETTERS.indexOf('export function applyBpmSyncedParam'));
  const out = new Map<string, Set<string> | 'any'>();
  for (const block of body.matchAll(/((?:^ {4}case '\w+':.*\n)+)([\s\S]*?)(?=^ {4}(?:case|default)|^ {2}\})/gm)) {
    const keys = [...block[2].matchAll(/'(\w+)'\s+in changed/g)].map((m) => m[1]);
    const whole = /Object\.(?:keys|entries)\(changed\)|applyStored\(changed\)|, changed as/.test(block[2]);
    for (const [, type] of block[1].matchAll(/case '(\w+)'/g)) out.set(type, whole ? 'any' : new Set(keys));
  }
  return out;
}

/** Panels that draw their own controls: [key, label, max, default]; all run from 0 in the units the effect stores. */
const percent = (rows: Array<[string, string, number]>): Array<[string, string, number, number]> => rows.map(([key, label, rest]) => [key, label, 100, rest]);
const DRAWN: Record<string, Array<[key: string, label: string, max: number, rest: number]>> = {
  ReRebirthDistortion: [['amount', 'Amount', 1, 0.4], ['shape', 'Shape', 1, 0.55]],
  ReRebirthDelay: [['steps', 'Steps', 1, 2 / 31], ['feedback', 'Feedback', 1, 0.45], ['pan', 'Pan', 1, 0.5]],
  ReRebirthCompressor: [['amount', 'Amount', 1, 0.3], ['threshold', 'Threshold', 1, 0.5]],
  ReRebirthPatternFilter: [
    ['freq', 'Frequency', 1, 0.45], ['reso', 'Resonance', 1, 0.5], ['amount', 'Amount', 1, 0.6], ['decay', 'Decay', 1, 0.4], ['wave', 'Wave', 1, 0],
  ],
  TapeSimulator: percent([['drive', 'Drive', 30], ['character', 'Character', 40], ['bias', 'Bias', 40], ['shame', 'Shame', 20], ['hiss', 'Hiss', 20], ['wet', 'Mix', 50]]),
  Aelapse: percent([
    ['delayDryWet', 'Delay Mix', 0], ['delayTime', 'Delay Time', 0], ['delayFeedback', 'Delay Feedback', 0], ['delayCutLow', 'Delay Low Cut', 0],
    ['delayCutHi', 'Delay High Cut', 0], ['delaySaturation', 'Delay Saturation', 0], ['delayDrift', 'Delay Drift', 0],
    ['springsDryWet', 'Springs Mix', 0], ['springsWidth', 'Springs Width', 0], ['springsLength', 'Springs Length', 0], ['springsDecay', 'Springs Decay', 0],
    ['springsDamp', 'Springs Damping', 0], ['springsShape', 'Springs Shape', 0], ['springsTone', 'Springs Tone', 0],
    ['springsScatter', 'Springs Scatter', 0], ['springsChaos', 'Springs Chaos', 0],
  ]),
};

/** Short knob captions written out: the picker has the room. */
const FULL: Record<string, string> = {
  Freq: 'Frequency', Thr: 'Threshold', Thresh: 'Threshold', Rat: 'Ratio', Hi: 'High', X: 'Crossover', Dep: 'Depth', Sens: 'Sensitivity',
  Sense: 'Sensitivity', Accel: 'Acceleration', 'Eccent.': 'Eccentricity', Vol: 'Volume', Damp: 'Damping', Bright: 'Brightness', LPF: 'Low Pass',
  HPF: 'High Pass', 'Int.': 'Internal', W: 'Width', Hz: 'Rate', Soft: 'Softness', SC: 'Sidechain', Exp: 'Expander', Comp: 'Compressor',
  Ceil: 'Ceiling', Cross: 'Crossover', Hp: 'High Pass', Lp: 'Low Pass',
};
const writeOut = (words: string): string => words.split(' ').map((w) => FULL[w] ?? w).join(' ');

function fullLabel(key: string, label: string, repeats: boolean): string {
  const point = /^P(\d) ([XY])$/.exec(label);
  if (point) return `Point ${point[1]} ${point[2]}`;
  const side = /^Time ([LR])$/.exec(label);
  if (side) return side[1] === 'L' ? 'Left Time' : 'Right Time';
  if (label === 'Pass') return 'Pass Through';
  // Low, Mid and High alone, or one caption on several knobs: the panel's section heading says the rest, the picker has none.
  if (repeats || /^(Low|Mid|High)$/.test(label)) {
    return writeOut(key.replace(/([A-Z])/g, ' $1').replace(/(\d+)/g, ' $1').replace(/^./, (c) => c.toUpperCase()));
  }
  return writeOut(label);
}

const round = (v: number): number => Number(v.toPrecision(6));

function readTable(): { table: Record<string, object[]>; without: string[] } {
  const setters = liveSetters();
  const table: Record<string, object[]> = {};
  const without: string[] = [];
  for (const type of [...new Set(AVAILABLE_EFFECTS.map((e) => e.type as string))].sort()) {
    if (getMasterFxParamDefs(type).length > 0) continue;
    seen.knobs.length = 0;
    let sent: Array<[string, number | string]> = [];
    const effect = { id: 'fx', type, category: 'tonejs', enabled: true, wet: 50, parameters: getDefaultEffectParameters(type) } as unknown as EffectConfig;
    renderToStaticMarkup(React.createElement(getVisualEffectEditor(type), {
      effect,
      onUpdateParameter: (key, value) => { sent.push([key, value]); },
      onUpdateParameters: (params) => { sent.push(...Object.entries(params)); },
      onUpdateWet: (wet) => { sent.push(['wet', wet]); },
    }));
    const rows = new Map<string, { key: string; label: string }>();
    for (const [key, label, max, rest] of DRAWN[type] ?? []) {
      const known = setters.get(type);
      if (key !== 'wet' && known !== 'any' && !known?.has(key)) throw new Error(`${type}: ${key} has no live setter`);
      const stored = (effect.parameters as Record<string, unknown>)[key];
      rows.set(key, { key, label, min: 0, max, scale: 'linear', unit: max === 100 ? '%' : '', rest: round(typeof stored === 'number' ? stored : rest) } as never);
    }
    for (const knob of seen.knobs as KnobSeen[]) {
      const at = (v: number) => { sent = []; knob.onChange(v); return sent; };
      const low = at(knob.min);
      const high = at(knob.max);
      if (low.length !== 1 || high.length !== 1 || typeof low[0][1] !== 'number' || typeof high[0][1] !== 'number') { without.push(`${type}: ${knob.label} (no single number)`); continue; }
      const key = low[0][0];
      const known = setters.get(type);
      if (key !== 'wet' && known !== 'any' && !known?.has(key)) { without.push(`${type}: ${key} (no live setter)`); continue; }
      if (INSTRUMENT_FX_LEFT_OUT[type]?.includes(key)) continue;
      if (rows.has(key)) continue;
      const middle = at((knob.min + knob.max) / 2 + 0.123)[0][1] as number;
      const step = knob.step !== undefined && knob.step >= 1 ? knob.step : Number.isInteger(middle) && knob.max - knob.min <= 24 ? 1 : undefined;
      rows.set(key, {
        key, label: knob.label ?? key, min: round(low[0][1]), max: round(high[0][1]),
        scale: knob.logarithmic ? 'log' : 'linear', unit: knob.unit ?? '', rest: round(at(knob.value)[0][1] as number), ...(step && { step }),
      } as never);
    }
    const captions = [...rows.values()].map((r) => r.label);
    if (!DRAWN[type]) for (const row of rows.values()) row.label = fullLabel(row.key, row.label, captions.filter((c) => c === row.label).length > 1);
    if (rows.size > 0) table[type] = [...rows.values()];
    else without.push(`${type}: no knob`);
  }
  return { table, without };
}

describe('instrument effect lanes', () => {
  it('offers every editor knob that has a live setter, with its label and range', () => {
    const { table, without } = readTable();
    if (process.env.UPDATE_FX_LANES) {
      const rows = Object.entries(table).map(([type, defs]) => `  ${JSON.stringify(type)}: [\n${defs.map((d) => `    ${JSON.stringify(d)}`).join(',\n')}\n  ]`);
      writeFileSync(TABLE, `{\n${rows.join(',\n')}\n}\n`);
      console.log(without.join('\n'));
    }
    expect(JSON.parse(readFileSync(TABLE, 'utf8'))).toEqual(table);
  });

  it('knows where every knob stands when the song stored nothing for it', () => {
    const none: string[] = [];
    for (const type of new Set(AVAILABLE_EFFECTS.map((e) => e.type as string))) {
      for (const def of instrumentFxDefsOfType(type)) {
        const rest = instrumentFxRest(type, def);
        if (def.key !== 'wet' && (rest === null || rest < Math.min(def.min, def.max) || rest > Math.max(def.min, def.max))) none.push(`${type}.${def.key} ${rest}`);
      }
    }
    expect(none).toEqual([]);
  });

  it('names no two knobs of one effect alike and shortens no word', () => {
    const bad: string[] = [];
    for (const [type, defs] of Object.entries(readTable().table) as Array<[string, Array<{ label: string }>]>) {
      const labels = defs.map((d) => d.label);
      if (new Set(labels).size !== labels.length) bad.push(`${type}: ${labels.join(', ')}`);
      for (const label of labels) if (/\b(Freq|Thr|Thresh|Vol|Rat|LPF|HPF|SC|Dep|Sens|Damp|Hz)\b|\.$/.test(label)) bad.push(`${type}: ${label}`);
    }
    expect(bad).toEqual([]);
  });
});
