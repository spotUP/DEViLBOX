// A MOD pattern resized in the editor kept 64 rows in the soundlib (resize refused), and the cells
// past row 64 were written over the wasm heap: later module loads trapped until a page reload.
import { expect, it } from 'vitest';
import { shimOpenMptScriptTag } from './openMptShim';

const CELL = { note: 61, instrument: 1, volcmd: 0, vol: 0, command: 0, param: 0 };

it('a MOD pattern takes the length the editor gives it and keeps the cells past row 64', async () => {
  shimOpenMptScriptTag();
  const osl = await import('@lib/import/wasm/OpenMPTSoundlib');
  expect(await osl.createNewModule(0, 4, 2)).toBeTruthy();
  try {
    for (const rows of [16, 128]) {
      expect(await osl.resizePattern(0, rows)).toBe(true);
      expect(await osl.getPatternNumRows(0)).toBe(rows);
    }
    await osl.setOrderPattern(0, 0);
    await osl.setPatternCell(0, 100, 2, CELL);
    const xm = await osl.saveModule('xm');
    expect(await osl.loadModule(xm!)).toBeTruthy();
    expect(await osl.getPatternNumRows(0)).toBe(128);
  } finally {
    await osl.destroyModule();
  }
});

it('a cell outside the pattern is refused and leaves the module as it was', async () => {
  shimOpenMptScriptTag();
  const osl = await import('@lib/import/wasm/OpenMPTSoundlib');
  expect(await osl.createNewModule(0, 4, 2)).toBeTruthy();
  try {
    await osl.setOrderPattern(0, 0);
    const before = new Uint8Array((await osl.saveModule('xm'))!);
    // Channel 4 of 4 is the next row's first cell when unchecked.
    await osl.setPatternCell(0, 0, 4, CELL);
    await osl.setPatternCell(0, -1, 4, CELL);
    expect(new Uint8Array((await osl.saveModule('xm'))!)).toEqual(before);
  } finally {
    await osl.destroyModule();
  }
});
