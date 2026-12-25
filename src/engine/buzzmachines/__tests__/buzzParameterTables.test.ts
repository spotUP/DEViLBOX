/**
 * The knob lists of the Buzz machines against the tables in the machines themselves.
 *
 * Fourteen lists were empty, short or numbered wrongly: the wasm takes the index in the machine's whole table (globals,
 * then track), so a list that left out a switch sent every later knob to the wrong parameter. Jeskola Noise and Makk M3
 * have no global values, and the wasm host ignores every setParameter for such a machine: no knob did anything.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT } from '../../__tests__/workletHarness';
import { BUZZMACHINE_INFO, BuzzmachineType } from '../BuzzmachineEngine';
import { BUZZMACHINE_PRESETS } from '../../../constants/buzzmachinePresets';
import { lastJsonLine, runBuzzChild } from './fixtures/runBuzzChild';

/** The file that holds each machine, read from the engine's own list. */
const FILES = new Map([...readFileSync(resolve(__dirname, '../BuzzmachineEngine.ts'), 'utf8')
  .matchAll(/\[BuzzmachineType\.(\w+)\]: '(\w+)'/g)]
  .map(([, key, file]) => [BuzzmachineType[key as keyof typeof BuzzmachineType], file]));

/** Values that a key press writes (note, trigger, velocity, slide, accent): they have no knob. */
const WRITTEN_BY_THE_KEY: Partial<Record<BuzzmachineType, number[]>> = {
  [BuzzmachineType.FSM_KICK]: [0],
  [BuzzmachineType.FSM_KICKXP]: [0, 1, 14],
  [BuzzmachineType.JESKOLA_TRILOK]: [0, 3],
  [BuzzmachineType.JESKOLA_NOISE]: [5],
  [BuzzmachineType.OOMEK_AGGRESSOR]: [8, 9, 10],
  [BuzzmachineType.OOMEK_AGGRESSOR_DF]: [17, 18, 19],
  [BuzzmachineType.MADBRAIN_4FM2F]: [41, 42],
  [BuzzmachineType.MADBRAIN_DYNAMITE6]: [25, 26],
  [BuzzmachineType.MAKK_M3]: [0],
  [BuzzmachineType.MAKK_M4]: [35, 36],
  [BuzzmachineType.CYANPHASE_DTMF]: [0],
  [BuzzmachineType.ELENZIL_FREQUENCYBOMB]: [0],
  // Notes in the pattern that set the same frequencies as the knobs next to them.
  [BuzzmachineType.CYANPHASE_NOTCH]: [2, 7, 14, 15],
};

interface TableEntry { index: number; min: number; max: number; def: number; isState: boolean; isSwitch: boolean; type: 'byte' | 'word'; byteOffset: number; isTrack: boolean }

interface BuzzModule { _buzz_get_info(): number; getValue(address: number, type: 'i32'): number }

async function machineTable(file: string): Promise<TableEntry[]> {
  const path = resolve(ROOT, `public/buzzmachines/${file}`);
  // The glue is an ES module in a .js file: load it from its text.
  const glue = readFileSync(`${path}.js`, 'utf8').replaceAll('import.meta.url', JSON.stringify(pathToFileURL(`${path}.js`).href));
  const { default: create } = await import(/* @vite-ignore */ `data:text/javascript;base64,${Buffer.from(glue).toString('base64')}`) as {
    default: (options: { wasmBinary: Buffer }) => Promise<BuzzModule>;
  };
  const wasm = await create({ wasmBinary: readFileSync(`${path}.wasm`) });
  const word = (address: number) => wasm.getValue(address, 'i32');
  const info = wasm._buzz_get_info(); // CMachineInfo: 5 = global count, 6 = track count, 7 = parameter pointers
  const globals = word(info + 20), count = globals + word(info + 24), pointers = word(info + 28);
  let offset = 0;
  return Array.from({ length: count }, (_, index) => {
    if (index === globals) offset = 0;
    const p = word(pointers + 4 * index), kind = word(p); // CMachineParameter: type, name, description, min, max, none, flags, default
    const byteOffset = offset;
    offset += kind === 3 ? 2 : 1;
    return {
      index, min: word(p + 12), max: word(p + 16), def: word(p + 28), isState: (word(p + 24) & 2) !== 0, isSwitch: kind === 1,
      type: kind === 3 ? 'word' as const : 'byte' as const, byteOffset, isTrack: index >= globals,
    };
  });
}

async function render(type: BuzzmachineType, parameters: Record<number, number>) {
  const layout = BUZZMACHINE_INFO[type].parameters.map((p) => ({
    index: p.index, defaultValue: p.defaultValue, byteOffset: p.byteOffset, size: p.type === 'word' ? 2 : 1, isTrack: p.isTrack ?? false,
  }));
  const r = await runBuzzChild([type, FILES.get(type) ?? '', 'note'], {
    ...process.env, BUZZ_LAYOUT: JSON.stringify(layout), BUZZ_PARAMS: JSON.stringify(parameters), BUZZ_SECONDS: '3',
  });
  expect(r.hung, type).toBeNull();
  const line = lastJsonLine(r.stdout);
  expect(line, r.stderr.slice(-400)).toBeTruthy();
  return JSON.parse(line ?? '') as { msgs: string[]; finite: boolean; peak: number; rms: number; seconds: number; brightness: number };
}

describe('Buzz machine knob lists', () => {
  it('know every machine file', () => expect(FILES.size).toBe(Object.keys(BUZZMACHINE_INFO).length));

  for (const [type, file] of FILES) {
    it(`${type} lists the parameters of the machine`, async () => {
      const table = await machineTable(file);
      const listed = BUZZMACHINE_INFO[type].parameters;
      expect([...listed.map((p) => p.index), ...(WRITTEN_BY_THE_KEY[type] ?? [])].sort((a, b) => a - b)).toEqual(table.map((p) => p.index));
      const wrong = listed.flatMap((p) => {
        const t = table[p.index];
        // The knob of a switch runs 0..1. A default outside its own range (ElakDist2: 512 in 0..254) has no right value.
        const [min, max] = t.isSwitch ? [0, 1] : [t.min, t.max];
        const defaultIsUsable = t.isState && !t.isSwitch && t.def >= t.min && t.def <= t.max;
        const same = p.minValue === min && p.maxValue === max && p.type === t.type && p.byteOffset === t.byteOffset
          && (p.isTrack ?? false) === t.isTrack && (!defaultIsUsable || p.defaultValue === t.def);
        return same ? [] : [`${p.index} ${p.name}: ${JSON.stringify(p)} is not ${JSON.stringify(t)}`];
      });
      expect(wrong).toEqual([]);
    });
  }
});

describe('Buzz machine knobs reach the sound', () => {
  it('Jeskola Noise: Color darkens it and Volume scales it', async () => {
    const [white, dark, quiet] = await Promise.all([
      render(BuzzmachineType.JESKOLA_NOISE, { 3: 4096 }), render(BuzzmachineType.JESKOLA_NOISE, { 3: 1000 }), render(BuzzmachineType.JESKOLA_NOISE, { 3: 4096, 4: 32 }),
    ]);
    expect(dark.brightness).toBeLessThan(white.brightness * 0.8);
    expect(quiet.rms).toBeLessThan(white.rms * 0.5);
  }, 150000);

  it('Makk M3: Cutoff darkens it', async () => {
    const lead = BUZZMACHINE_PRESETS[BuzzmachineType.MAKK_M3]?.['M3 Lead'].parameters;
    const [open, closed] = await Promise.all([render(BuzzmachineType.MAKK_M3, { ...lead, 21: 127 }), render(BuzzmachineType.MAKK_M3, { ...lead, 21: 20 })]);
    expect(closed.brightness).toBeLessThan(open.brightness * 0.8);
  }, 150000);

  it('Oomek Aggressor DF: the Muffler colours the sound and does not silence it', async () => {
    const [off, soft, hard] = await Promise.all([0, 1, 2].map((muffler) => render(BuzzmachineType.OOMEK_AGGRESSOR_DF, { 15: muffler })));
    for (const muffled of [soft, hard]) {
      expect(muffled.finite).toBe(true);
      expect(muffled.rms).toBeGreaterThan(off.rms * 0.3);
      expect(muffled.rms).toBeLessThan(off.rms * 3);
      expect(muffled.rms).not.toBe(off.rms);
    }
  }, 150000);
});

describe('Buzz machine presets', () => {
  const results = new Map<string, Awaited<ReturnType<typeof render>>>();
  for (const [type, presets] of Object.entries(BUZZMACHINE_PRESETS)) {
    if (!FILES.has(type as BuzzmachineType)) continue;
    if (BUZZMACHINE_INFO[type as BuzzmachineType].type !== 'generator') continue;
    for (const [name, { parameters }] of Object.entries(presets ?? {})) {
      it(`${type} "${name}" sounds`, async () => {
        const r = await render(type as BuzzmachineType, parameters ?? {});
        results.set(name, r);
        if (process.env.BUZZ_PRINT) console.log(`PRESET ${type} ${name} ${JSON.stringify(r)}`);
        expect(r.finite).toBe(true);
        expect(r.peak).toBeGreaterThan(0.02);
        expect(r.peak).toBeLessThan(4);
        expect(r.brightness, 'stands still: no pitch').toBeGreaterThan(0.004);
      }, 150000);
    }
  }

  it('sound like their names', () => {
    const get = (name: string) => results.get(name) ?? expect.fail(`${name} was not rendered`);
    expect(get('Long 808-ish').seconds).toBeGreaterThan(get('Soft Kick').seconds);
    expect(get('Hard Kick').brightness).toBeGreaterThan(get('Soft Kick').brightness);
    expect(get('Pink Noise').brightness).toBeLessThan(get('White Noise').brightness);
    expect(get('Deep BD').brightness).toBeLessThan(get('Punchy BD').brightness);
    expect(get('M3 Bass').brightness).toBeLessThan(get('M3 Lead').brightness);
  });
});
