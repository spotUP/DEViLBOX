/** The shipped UI builds of the JUCE plug-ins: a value handed in is read back and drawn, a turned control is reported.
 *  UI_BUILD_ROOT points the test at another copy of public/ (the proof on an old build). */
import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { HELM_UI_PARAM_NAMES } from '@/lib/presetImport/tables/helmParams';

type Exports = Record<string, (...args: number[]) => number> & {
  HEAPU8: Uint8Array;
  ccall: (name: string, returns: string | null, types: string[], args: unknown[]) => number;
};
const win = window as unknown as Record<string, unknown>;
const ROOT = process.env.UI_BUILD_ROOT ?? resolve('public');

async function load(file: string, factory: string): Promise<Exports> {
  const source = readFileSync(resolve(ROOT, `${file}.js`), 'utf8');
  const create = new Function(`${source}\nreturn ${factory};`)() as (options: object) => Promise<Exports>;
  return create({ wasmBinary: readFileSync(resolve(ROOT, `${file}.wasm`)), print: () => {}, printErr: () => {} });
}

/** Paints a few frames and returns the picture. */
function picture(m: Exports, prefix: string): Uint8Array {
  for (let i = 0; i < 3; i++) m[`_${prefix}_ui_tick`]();
  const start = m[`_${prefix}_ui_get_fb`]();
  return m.HEAPU8.slice(start, start + m[`_${prefix}_ui_get_width`]() * m[`_${prefix}_ui_get_height`]() * 4);
}
const changedPixels = (a: Uint8Array, b: Uint8Array) => {
  let n = 0;
  for (let i = 0; i < a.length; i += 4) if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2]) n++;
  return n;
};

describe('Helm', () => {
  it('reads back and draws a value that was set', async () => {
    const m = await load('helm/HelmUI', 'createHelmUIModule');
    m._helm_ui_init();
    const before = picture(m, 'helm');
    expect(changedPixels(before, picture(m, 'helm'))).toBe(0);
    const cutoff = HELM_UI_PARAM_NAMES.indexOf('cutoff');
    const reported: number[] = [];
    win._helmUIParamCallback = (index: number) => reported.push(index);
    m._helm_ui_set_param(cutoff, 0.25);
    expect(m._helm_ui_get_param(cutoff)).toBeCloseTo(0.25, 5);
    expect(changedPixels(before, picture(m, 'helm'))).toBeGreaterThan(50);
    expect(reported).toEqual([]);
  }, 60000);

  // In a process of its own: the old build never came back from the clicks.
  it('hands the page an exported patch, takes a bank from it, lists that bank and hands it out again', () => {
    const script = `
      globalThis.window = globalThis;
      const { readFileSync } = require('node:fs');
      const JSZip = require('jszip');
      const file = ${JSON.stringify(resolve(ROOT, 'helm/HelmUI'))};
      const wait = (ms) => new Promise((done) => setTimeout(done, ms));
      (async () => {
        const create = new Function(readFileSync(file + '.js', 'utf8') + '; return createHelmUIModule;')();
        const m = await create({ wasmBinary: readFileSync(file + '.wasm'), print() {}, printErr() {} });
        m._helm_ui_init();
        m._helm_ui_tick();
        const exported = [];
        let asked = 0;
        window._helmUIExportCallback = (name, bytes) => exported.push([name, bytes]);
        window._helmUIImportCallback = () => { asked++; };
        const click = async (x, y) => {
          for (const step of ['move', 'down', 'up']) {
            m['_helm_ui_on_mouse_' + step](x, y, step === 'down' ? 16 : 0);
            await wait(30);
            m._helm_ui_tick();
          }
        };
        const give = (bytes) => {
          const ptr = m._malloc(bytes.length);
          m.HEAPU8.set(bytes, ptr);
          m._helm_ui_take_bank(ptr, bytes.length);
          m._free(ptr);
          m._helm_ui_tick();
        };
        const EXPORT = [204, 60], BROWSE = [285, 62], IMPORT_BANK = [68, 479], EXPORT_BANK = [180, 479];
        const FIRST_BANK = [100, 92], FIRST_PATCH = [500, 119];
        // The picture of a list row, to see whether another name stands there.
        const row = ([x, y]) => {
          const start = m._helm_ui_get_fb() + (y * m._helm_ui_get_width() + x) * 4;
          let pixels = '';
          for (let line = -7; line <= 7; line++) {
            const from = start + (line * m._helm_ui_get_width() - 60) * 4;
            pixels += Buffer.from(m.HEAPU8.slice(from, from + 480)).toString('base64');
          }
          return pixels;
        };
        await click(...EXPORT);
        const patch = exported.pop();
        await click(...BROWSE);
        await click(...IMPORT_BANK);
        give(new Uint8Array(0)); // the picker was closed without a file
        await click(...IMPORT_BANK);
        const zip = new JSZip();
        zip.file('A First Bank/Folder/Patch.helm', patch[1]);
        const before = [row(FIRST_BANK), row(FIRST_PATCH)];
        give(await zip.generateAsync({ type: 'uint8array' }));
        const listed = [row(FIRST_BANK) !== before[0], row(FIRST_PATCH) !== before[1]];
        await click(...IMPORT_BANK); // asks again only when the bank before was taken
        await click(...FIRST_BANK);
        await click(...EXPORT_BANK);
        const bank = exported.pop();
        const files = bank && Object.keys((await JSZip.loadAsync(bank[1])).files);
        console.log(JSON.stringify({ patch: patch[0], settings: Object.keys(JSON.parse(Buffer.from(patch[1]).toString())), asked, listed, bank: bank?.[0], files }));
        process.exit(0);
      })();`;
    const run = spawnSync(process.execPath, ['-e', script], { encoding: 'utf8', timeout: 60000 });
    expect(run.signal, 'the click never came back').toBeNull();
    expect(run.stderr).toBe('');
    expect(JSON.parse(run.stdout.trim().split('\n').at(-1) ?? '')).toEqual({
      patch: expect.stringMatching(/.\.helm$/),
      settings: expect.arrayContaining(['settings', 'patch_name']),
      asked: 3,
      listed: [true, true],
      bank: 'A First Bank.helmbank',
      files: ['A First Bank/Folder/Patch.helm'],
    });
  }, 90000);
});

describe('Odin2', () => {
  it('draws a value and a type that were set, without reporting them, and reports a type picked in the editor', async () => {
    const m = await load('odin2/Odin2UI', 'createOdin2UIModule');
    m._odin2_ui_init();
    const reported: unknown[] = [];
    win._odin2UIParamCallback = (index: number) => reported.push(index);
    win._odin2UISelectorCallback = (tree: string, property: string, value: number) => reported.push([tree, property, value]);
    const before = picture(m, 'odin2');
    expect(changedPixels(before, picture(m, 'odin2'))).toBe(0);
    const resonance = (win._odin2ParamIds as string[]).indexOf('fil1_res');
    m._odin2_ui_set_param(resonance, 0.75);
    expect(m._odin2_ui_get_param(resonance)).toBeCloseTo(0.75, 5);
    const turned = picture(m, 'odin2');
    expect(changedPixels(before, turned)).toBeGreaterThan(50);

    const set = (tree: string, property: string, value: number) =>
      m.ccall('odin2_ui_set_selector', 'number', ['string', 'string', 'number'], [tree, property, value]);
    expect(win._odin2UISelectors).toHaveProperty(['osc.osc1_type']);
    expect(set('osc', 'osc1_type', 3)).toBe(1);
    expect(changedPixels(turned, picture(m, 'odin2'))).toBeGreaterThan(1000);
    expect(set('osc', 'no_such_property', 3)).toBe(0);
    expect(set('PARAM', 'value', 3)).toBe(0);
    expect(reported).toEqual([]);

    // The wave stepper of oscillator 1, on the analog plate a new Odin2 shows.
    set('osc', 'osc1_type', (win._odin2UISelectors as Record<string, number>)['osc.osc1_type']);
    m._odin2_ui_tick();
    m._odin2_ui_on_mouse_down(170, 170, 0);
    m._odin2_ui_on_mouse_up(170, 170, 0);
    expect(reported).toContainEqual(['osc', 'osc1_analog_wave', expect.any(Number)]);
  }, 120000);

  // In a process of its own: the old build never came back from the click.
  it('opens the menu of a filter arrow without stopping the page, and puts in the filter that is picked', () => {
    const script = `
      globalThis.window = globalThis;
      const { readFileSync } = require('node:fs');
      const file = ${JSON.stringify(resolve(ROOT, 'odin2/Odin2UI'))};
      const wait = (ms) => new Promise((done) => setTimeout(done, ms));
      (async () => {
        const create = new Function(readFileSync(file + '.js', 'utf8') + '; return createOdin2UIModule;')();
        const m = await create({ wasmBinary: readFileSync(file + '.wasm'), print() {}, printErr() {} });
        m._odin2_ui_init();
        m._odin2_ui_tick();
        const reported = [];
        window._odin2UISelectorCallback = (tree, property) => reported.push(tree + '.' + property);
        for (const [x, y] of [[750, 470], [800, 520]]) {
          await wait(400); // a menu takes no click in its first quarter of a second
          for (const step of ['move', 'down', 'up']) {
            m['_odin2_ui_on_mouse_' + step](x, y, 0);
            await wait(60);
            m._odin2_ui_tick();
          }
        }
        console.log(JSON.stringify(reported));
        process.exit(0);
      })();`;
    const run = spawnSync(process.execPath, ['-e', script], { encoding: 'utf8', timeout: 60000 });
    expect(run.signal, 'the click never came back').toBeNull();
    expect(run.stdout).toMatch(/misc\.fil\d_type/);
  }, 90000);
});

describe('Surge', () => {
  it('starts, draws a value that was set without reporting it, and names every parameter by its engine id', async () => {
    const m = await load('surge/SurgeUI', 'createSurgeUI');
    m._surge_ui_init();
    const drawn = picture(m, 'surge');
    expect(new Set(new Uint32Array(drawn.buffer)).size).toBeGreaterThan(1000);
    const reported: number[] = [];
    win._surgeUIParamCallback = (index: number) => reported.push(index);
    // The host list opens with eight macros and the engine list does not have them.
    const ids = win._surgeParamIds as number[];
    expect(ids).toHaveLength(m._surge_ui_get_param_count());
    expect(ids.slice(0, 10)).toEqual([-1, -1, -1, -1, -1, -1, -1, -1, 0, 1]);
    const real = ids.filter((id) => id >= 0);
    expect(new Set(real).size).toBe(real.length);
    const index = ids.indexOf(0);
    m._surge_ui_set_param(index, 0.2);
    expect(m._surge_ui_get_param(index)).toBeCloseTo(0.2, 5);
    expect(changedPixels(drawn, picture(m, 'surge'))).toBeGreaterThan(500);
    expect(reported).toEqual([]);
  }, 60000);

  it('draws its menus in the editor, at the control, and puts in the item that is picked', async () => {
    const m = await load('surge/SurgeUI', 'createSurgeUI');
    m._surge_ui_init();
    const reported: number[] = [];
    win._surgeUIParamCallback = (index: number) => reported.push((win._surgeParamIds as number[])[index]);
    const click = async (x: number, y: number) => {
      for (const step of ['move', 'down', 'up']) {
        m[`_surge_ui_on_mouse_${step}`](x, y, 0);
        await new Promise((done) => setTimeout(done, 40));
        m._surge_ui_tick();
      }
      await new Promise((done) => setTimeout(done, 150));
    };
    const OSCILLATOR_TYPE = [150, 254] as const, FM2 = [155, 415] as const;
    const FILTER_TYPE = [468, 252] as const;
    const closed = picture(m, 'surge');
    await click(...OSCILLATOR_TYPE);
    expect(changedPixels(closed, picture(m, 'surge')), 'no menu was drawn').toBeGreaterThan(20000);
    expect(reported).toEqual([]);
    await click(...FM2);
    expect(reported).toContain(222); // the type of oscillator 1

    // The filter menu opens at the pointer; without a known pointer it hung from the left edge.
    const width = m._surge_ui_get_width();
    const leftOfFilter = (image: Uint8Array) => image.filter((_, i) => (i >> 2) % width < 300);
    const beforeFilter = picture(m, 'surge');
    await click(...FILTER_TYPE);
    const filterMenu = picture(m, 'surge');
    expect(changedPixels(beforeFilter, filterMenu)).toBeGreaterThan(20000);
    expect(changedPixels(leftOfFilter(beforeFilter), leftOfFilter(filterMenu))).toBeLessThan(2000);
  }, 60000);
});
