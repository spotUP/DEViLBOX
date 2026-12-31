/** The shipped UI builds of the JUCE plug-ins: a value handed in is read back and drawn, a turned control is reported.
 *  UI_BUILD_ROOT points the test at another copy of public/ (the proof on an old build). */
import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import JSZip from 'jszip';
import { HELM_UI_PARAM_NAMES } from '@/lib/presetImport/tables/helmParams';

type Exports = Record<string, (...args: number[]) => number> & {
  HEAPU8: Uint8Array;
  ccall: (name: string, returns: string | null, types: string[], args: unknown[]) => number;
};
interface EngineSynth { initialize(rate: number): void; handleCommand(type: string, data: Uint8Array): boolean; setParameter(id: number, value: number): void; getParameter(id: number): number; delete(): void }
const win = window as unknown as Record<string, unknown>;
const ROOT = process.env.UI_BUILD_ROOT ?? resolve('public');

async function load(file: string, factory: string): Promise<Exports> {
  const source = readFileSync(resolve(ROOT, `${file}.js`), 'utf8');
  // Dexed and amsynth refuse to start when they see Node, so the module gets no `process` and takes the global one for a page's.
  Object.assign(process, { type: 'renderer' });
  const create = new Function('process', `${source}\nreturn ${factory};`)() as (options: object) => Promise<Exports>;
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

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
async function click(m: Exports, prefix: string, x: number, y: number) {
  for (const step of ['move', 'down', 'up']) {
    m[`_${prefix}_ui_on_mouse_${step}`](x, y, 0);
    await wait(40);
    m[`_${prefix}_ui_tick`]();
  }
  await wait(150);
}

// A menu without a parent was a second window: the page never drew it, and the clicks went to the editor behind it.
describe('The menus of a plug-in view', () => {
  type Place = [what: string, x: number, y: number, picks: boolean];
  it.each<[string, string, string, string, string[], Place[]]>([
    ['Dexed', 'dexed/DexedUI', 'createDexedUIModule', 'dexed', ['_dexedUIParamCallback', '_dexedUIMidiCallback'],
      [['LFO wave', 603, 457, true], ['program list', 209, 560, true]]],
    ['amsynth', 'amsynth/AmsynthUI', 'createAmsynthUIModule', 'amsynth', ['_amsynthUIParamCallback'],
      [['oscillator 1 wave', 47, 28, true], ['oscillator 2 wave', 47, 118, true], ['portamento mode', 138, 363, true], ['keyboard mode', 232, 363, true]]],
    ['Aelapse', 'aelapse/AelapseUI', 'createAelapseUIModule', 'aelapse', ['_aelapseUIParamCallback'],
      [['delay time type', 80, 255, true], ['preset', 645, 25, true]]],
    // An item of its main menu opens a further menu or a theme, which reports nothing
    ['OB-Xf', 'obxf/OBXfUI', 'createOBXfUIModule', 'obxf', ['_obxfUIParamCallback'],
      [['main menu', 71, 432, false], ['envelope legato', 101, 372, true]]],
  ])('%s opens its menus inside the editor, closes them on a click beside them and takes the picked item', async (_, file, factory, prefix, callbacks, places) => {
    const m = await load(file, factory);
    m[`_${prefix}_ui_init`]();
    let reported = 0;
    for (const name of callbacks) win[name] = () => { reported++; };
    // The Dexed page reads the values after a click instead of being told
    const values = () => [m[`_${prefix}_ui_get_program`]?.(),
      ...Array.from({ length: m[`_${prefix}_ui_get_param_count`]() }, (_, i) => m[`_${prefix}_ui_get_param`](i))];
    const width = m[`_${prefix}_ui_get_width`]();
    for (const [what, x, y, picks] of places) {
      await click(m, prefix, 3, 3);
      const closed = picture(m, prefix);
      reported = 0;
      const before = values();
      await click(m, prefix, x, y);
      const open = picture(m, prefix);
      const drawn = changedPixels(closed, open);
      expect(drawn, `${what}: no menu was drawn`).toBeGreaterThan(1500);
      await click(m, prefix, 3, 3);
      expect(changedPixels(closed, picture(m, prefix)), `${what}: still open`).toBeLessThan(drawn / 3);
      expect([reported, values()], `${what}: changed without a pick`).toEqual([0, before]);
      if (!picks) continue;

      // The rows the menu covers at the clicked place, tried from the last one: the item that is on reports nothing.
      const rows: number[] = [];
      for (let row = 0; row < closed.length / 4 / width; row++) {
        const at = (row * width + x) * 4;
        if (changedPixels(closed.subarray(at, at + 40), open.subarray(at, at + 40))) rows.push(row);
      }
      const picked = () => reported > 0 || values().some((value, i) => value !== before[i]);
      for (let row = rows[rows.length - 1] - 10; row > rows[0] && !picked(); row -= 12) {
        await click(m, prefix, x, y);
        await click(m, prefix, x, row);
        if (!picked()) await click(m, prefix, 3, 3);
      }
      expect(picked(), `${what}: no item could be picked`).toBe(true);
    }
  }, 120000);
});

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

  it('shows no empty tooltip window over oscillator 3', async () => {
    // The editor adds its tooltip window as a visible child at 900,100 (100 x 100) and leaves hiding it to
    // JUCE's hover timer, which the port does not have: a dark square in a light frame lay over "Osc 3".
    const m = await load('odin2/Odin2UI', 'createOdin2UIModule');
    m._odin2_ui_init();
    const width = m._odin2_ui_get_width();
    expect(width).toBeGreaterThanOrEqual(1000);
    expect(m._odin2_ui_get_height()).toBeGreaterThanOrEqual(200);
    const shown = picture(m, 'odin2');
    const grey = (x: number, y: number) => {
      const at = (y * width + x) * 4;
      return shown[at] === shown[at + 1] && shown[at + 1] === shown[at + 2] ? shown[at] : -1;
    };
    // The frame was one light line (211) around a flat dark field (35).
    let frame = 0;
    let field = 0;
    for (let y = 101; y < 199; y++) {
      if (grey(900, y) > 180) frame++;
      if (grey(999, y) > 180) frame++;
      if (grey(950, y) === grey(950, 101)) field++;
    }
    expect(frame).toBeLessThan(20);
    expect(field).toBeLessThan(98);
    m._odin2_ui_shutdown();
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

  // A macro has no number in the engine, so the page gets the whole patch for it
  it('hands the page the patch when a macro is dragged', async () => {
    const m = await load('surge/SurgeUI', 'createSurgeUI');
    m._surge_ui_init();
    m._surge_ui_tick();
    m._surge_ui_take_patch();
    const SECOND = 1, x = 180, y = 520;
    const before = m._surge_ui_get_param(SECOND);
    m._surge_ui_on_mouse_move(x, y, 0);
    m._surge_ui_on_mouse_down(x, y, 0);
    for (let dx = 4; dx <= 40; dx += 4) m._surge_ui_on_mouse_move(x + dx, y, 16);
    m._surge_ui_on_mouse_up(x + 40, y, 0);
    expect(m._surge_ui_get_param(SECOND)).toBeGreaterThan(before + 0.1);
    expect(m._surge_ui_take_patch()).toBeGreaterThan(1000);
    expect(m._surge_ui_take_patch()).toBe(0);
  }, 60000);

  // A new effect type was queued for an audio thread the editor does not have: its parameters were lost and drawing it
  // stopped with "memory access out of bounds".
  it('takes an effect type and then the values of that effect, and still draws', async () => {
    const m = await load('surge/SurgeUI', 'createSurgeUI');
    m._surge_ui_init();
    m._surge_ui_tick();
    const ids = win._surgeParamIds as number[];
    const TYPE = 63, FIRST_VALUE = 64; // effect 1 of the send row, which a new Surge shows
    for (const type of [0.037, 0.165, 0.516, 0.069]) {
      m._surge_ui_set_param(ids.indexOf(TYPE), type);
      m._surge_ui_set_param(ids.indexOf(FIRST_VALUE), 0.3);
      expect(m._surge_ui_get_param(ids.indexOf(TYPE))).toBeCloseTo(type, 2);
      expect(m._surge_ui_get_param(ids.indexOf(FIRST_VALUE))).toBeCloseTo(0.3, 2);
      picture(m, 'surge');
    }
  }, 60000);

  const surgeEngine = async () => {
    const source = readFileSync(resolve(ROOT, 'surge/Surge.js'), 'utf8').replaceAll('import.meta.url', '"file:///"').replace(/export default \w+;?/, '');
    const { SurgeSynth } = await (new Function(`${source}\nreturn createSurgeModule;`)() as (options: object) => Promise<{ SurgeSynth: new () => EngineSynth }>)(
      { wasmBinary: readFileSync(resolve(ROOT, 'surge/Surge.wasm')), print: () => {}, printErr: () => {} });
    return SurgeSynth;
  };

  // Airwindows sets its knobs up in the audio process(), which the editor does not have: they kept the values of before.
  it('gives a picked Airwindows effect the values the sound engine gives it, and keeps those set after it', async () => {
    const engine = new (await surgeEngine())();
    engine.initialize(44100);
    const m = await load('surge/SurgeUI', 'createSurgeUI');
    m._surge_ui_init();
    m._surge_ui_tick();
    const ids = win._surgeParamIds as number[];
    const TYPE = 63, CHOICE = 64, VALUES = Array.from({ length: 11 }, (_, i) => 65 + i);
    const set = (id: number, value: number) => { engine.setParameter(id, value); m._surge_ui_set_param(ids.indexOf(id), value); };
    const values = () => ({
      engine: VALUES.map((id) => engine.getParameter(id).toFixed(3)),
      view: VALUES.map((id) => m._surge_ui_get_param(ids.indexOf(id)).toFixed(3)),
    });
    set(TYPE, 14 / 31);
    const seen = new Set<string>();
    for (const choice of [0.1, 0.35, 0.6, 0.85]) {
      set(CHOICE, choice);
      const { engine: wanted, view } = values();
      expect.soft(view, `choice ${choice}`).toEqual(wanted);
      seen.add(wanted.join());
      set(VALUES[0], 0.3);
      picture(m, 'surge');
      expect.soft(values().view, `choice ${choice}, first value turned`).toEqual(values().engine);
      expect.soft(m._surge_ui_get_param(ids.indexOf(VALUES[0]))).toBeCloseTo(0.3, 2);
    }
    expect(seen.size).toBeGreaterThan(2);
  }, 60000);

  it('shows a patch with a Spring Reverb, and the patch after it', async () => {
    // The factory patches are packed one archive per folder (tools/surge-skins.py patches)
    const folder = resolve('public/surge/patches');
    const archives = await Promise.all(readdirSync(folder).filter((name) => name.endsWith('.zip')).map((name) => JSZip.loadAsync(readFileSync(resolve(folder, name)))));
    const patches = { files: Object.assign({}, ...archives.map((archive) => archive.files)) as JSZip['files'] };
    const m = await load('surge/SurgeUI', 'createSurgeUI');
    m._surge_ui_init();
    let shown = picture(m, 'surge');
    for (const name of ['11 Example - Reich - Piano Phase.fxp', 'Leads/Cell.fxp']) {
      const file = Object.values(patches.files).find((entry) => entry.name.endsWith(name));
      if (!file) throw new Error(`no patch ${name}`);
      const patch = await file.async('uint8array');
      const at = m._malloc(patch.length);
      m.HEAPU8.set(patch, at);
      expect(() => m._surge_ui_load_patch(at, patch.length), name).not.toThrow();
      const next = picture(m, 'surge');
      expect(changedPixels(shown, next), name).toBeGreaterThan(50);
      shown = next;
    }
  }, 60000);

  it('has moved the Filter 2 cutoff when it reports a click on Filter 2 Offset Mode', async () => {
    const m = await load('surge/SurgeUI', 'createSurgeUI');
    m._surge_ui_init();
    m._surge_ui_tick();
    const ids = win._surgeParamIds as number[];
    const cutoff = () => m._surge_ui_get_param(ids.indexOf(314));
    m._surge_ui_set_param(ids.indexOf(314), 0.7);
    m._surge_ui_set_param(ids.indexOf(306), 0.6);
    const before = cutoff();
    const reported: Array<[number, number]> = [];
    win._surgeUIParamCallback = (index: number) => reported.push([ids[index], cutoff()]);
    for (const step of ['move', 'down', 'up']) m[`_surge_ui_on_mouse_${step}`](925, 282, 0); // the skin has it at 740, 226 and opens at 125%
    const [, at] = reported.find(([id]) => id === 315) ?? [];
    expect(at, `reported: ${JSON.stringify(reported)}`).toBeTypeOf('number');
    expect(Math.abs(at! - before)).toBeGreaterThan(0.01);
    m._surge_ui_tick();
    expect(cutoff()).toBeCloseTo(at!, 4);
  }, 60000);

  const RESOURCES = resolve('third-party/surge-xt/resources');
  const CHURCH = 'test-data/patches/Church.fxp';
  // Organ 3 and five others switch Filter 2 Offset Mode on: the engine then kept Filter 2 Cutoff on the absolute scale
  const patches = () => [CHURCH, 'test-data/patches/ADSR-Self-Oscillate.fxp', 'data/patches_3rdparty/Damon Armani/Pads/Church Pad.fxp',
    ...['Keys', 'FX'].flatMap((folder) => readdirSync(resolve(RESOURCES, 'data/patches_factory', folder))
      .filter((name) => name.endsWith('.fxp')).map((name) => `data/patches_factory/${folder}/${name}`))];
  it.skipIf(!existsSync(resolve(RESOURCES, CHURCH)))('shows the values the sound engine reads from a patch file, and the start patch again', async () => {
    const SurgeSynth = await surgeEngine();
    const m = await load('surge/SurgeUI', 'createSurgeUI');
    m._surge_ui_init();
    const reported: number[] = [];
    win._surgeUIParamCallback = (index: number) => reported.push(index);
    const ids = win._surgeParamIds as number[];
    const shown = () => Object.fromEntries(ids.flatMap((id, index) => (id < 0 ? [] : [[id, m._surge_ui_get_param(index).toFixed(4)]])));
    const give = (bytes: Uint8Array) => {
      const ptr = m._malloc(bytes.length);
      m.HEAPU8.set(bytes, ptr);
      m._surge_ui_load_patch(ptr, bytes.length);
      m._free(ptr);
    };
    const start = shown();
    const drawn = picture(m, 'surge');
    for (const file of patches()) {
      const bytes = new Uint8Array(readFileSync(resolve(RESOURCES, file)));
      const engine = new SurgeSynth();
      engine.initialize(44100);
      expect(engine.handleCommand('loadPatch', bytes)).toBe(true);
      const inEngine = Object.fromEntries(Object.keys(start).map((id) => [id, engine.getParameter(Number(id)).toFixed(4)]));
      engine.delete();
      give(bytes);
      expect(changedPixels(drawn, picture(m, 'surge')), file).toBeGreaterThan(500);
      expect.soft(shown(), file).toEqual(inEngine);
    }
    give(new Uint8Array(0));
    picture(m, 'surge');
    expect(shown()).toEqual(start);
    expect(reported).toEqual([]);
  }, 120000);
});
