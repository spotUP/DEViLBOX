/** The shipped UI builds of the JUCE plug-ins draw nothing while nothing changes, and draw again when a value is set. */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

type View = Record<string, (...args: number[]) => number> & { HEAPU8: Uint8Array };

describe.each([
  ['amsynth/AmsynthUI', 'createAmsynthUIModule', 'amsynth'],
  ['dexed/DexedUI', 'createDexedUIModule', 'dexed'],
  ['helm/HelmUI', 'createHelmUIModule', 'helm'],
  ['lemus-ui/ms20', 'createLemusMs20UI', 'lemus'],
  ['lemus-ui/proone', 'createLemusProOneUI', 'lemus'],
  ['lemus-ui/minimoog', 'createLemusMinimoogUI', 'lemus'],
  ['lemus-ui/tr808', 'createLemusTr808UI', 'lemus'],
  ['lemus-ui/tr909', 'createLemusTr909UI', 'lemus'],
  ['lemus-ui/tr606', 'createLemusTr606UI', 'lemus'],
  ['lemus-ui/tr707', 'createLemusTr707UI', 'lemus'],
  ['lemus-ui/drumulator', 'createLemusDrumulatorUI', 'lemus'],
  ['lemus-ui/sh101', 'createLemusSh101UI', 'lemus'],
  ['lemus-ui/tb303', 'createLemusTb303UI', 'lemus'],
  ['lemus-ui/sp12', 'createLemusSp12UI', 'lemus'],
  ['lemus-ui/hr16', 'createLemusHr16UI', 'lemus'],
  ['lemus-ui/ry30', 'createLemusRy30UI', 'lemus'],
  ['lemus-ui/r100', 'createLemusR100UI', 'lemus'],
  ['monique/MoniqueUI', 'createMoniqueUIModule', 'monique'],
  ['obxf/OBXfUI', 'createOBXfUIModule', 'obxf'],
  ['odin2/Odin2UI', 'createOdin2UIModule', 'odin2'],
  ['surge/SurgeUI', 'createSurgeUI', 'surge'],
])('%s', (file, factory, prefix) => {
  it('draws the whole view first, then nothing until a value is set', async () => {
    const root = resolve(process.env.UI_BUILD_ROOT ?? 'public', file);
    // Two builds refuse to start when they see Node, so the module gets no `process` and takes the global one for a page's.
    Object.assign(process, { type: 'renderer' });
    const create = new Function('process', `${readFileSync(`${root}.js`, 'utf8')}\nreturn ${factory};`)() as (o: object) => Promise<View>;
    const m = await create({ wasmBinary: readFileSync(`${root}.wasm`), print: () => {}, printErr: () => {} });
    const tick = m[`_${prefix}_ui_tick`];
    m[`_${prefix}_ui_init`]();
    const first = tick();
    expect(first, 'the first frame draws').toBeGreaterThan(0);
    expect([...new Int32Array(m.HEAPU8.buffer, first, 4)]).toEqual([0, 0, m[`_${prefix}_ui_get_width`](), m[`_${prefix}_ui_get_height`]()]);
    // Timers of the editor settle first.
    for (let i = 0; i < 30; i++) { tick(); await new Promise((done) => setTimeout(done, 16)); }
    let drawn = 0;
    for (let i = 0; i < 30; i++) { if (tick()) drawn++; await new Promise((done) => setTimeout(done, 16)); }
    expect(drawn, 'frames drawn at rest').toBe(0);
    const set = m[`_${prefix}_ui_set_param`], get = m[`_${prefix}_ui_get_param`];
    let redrawn = false;
    // A tick a frame, as a page does: some views look at their values on a timer of 30 ms, which a loop without a wait can outrun.
    for (let id = 0; id < 12 && !redrawn; id++) {
      set(id, get(id) > 0.5 ? 0.1 : 0.9);
      for (let i = 0; i < 10 && !redrawn; i++) { redrawn = tick() > 0; await new Promise((done) => setTimeout(done, 16)); }
    }
    expect(redrawn, 'a value that is set is drawn').toBe(true);
  }, 60000);
});
