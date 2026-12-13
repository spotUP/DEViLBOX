/**
 * Every DivCompatFlags field of Furnace (song.h) must be parsed, sent to the dispatch,
 * and written back on .fur export. The field list is read from the struct, not typed here.
 */
import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(__dirname, '../../../..');
// The pre-commit snapshot leaves out third-party/, so fall back to the committed file.
const read = (p: string) => {
  const f = resolve(root, p);
  return existsSync(f) ? readFileSync(f, 'utf8') : execFileSync('git', ['show', `HEAD:${p}`], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 24 });
};

function structFields(): string[] {
  const src = read('third-party/furnace-master/src/engine/song.h');
  const start = src.indexOf('struct DivCompatFlags');
  const end = src.indexOf('bool areDefaults', start);
  const names: string[] = [];
  for (const line of src.slice(start, end).split('\n')) {
    const m = /^\s+(?:bool|unsigned char)\s+([A-Za-z0-9_]+);/.exec(line);
    if (m) names.push(m[1]);
  }
  return names;
}

/** Flags only the INF2 layout (Furnace 0.7) has; the 0.6.8.3 INFO layout cannot hold them. */
const INF2_ONLY = ['oldCenterRate', 'noVolSlideReset', 'arpSpeedGlobal'];

describe('DivCompatFlags coverage', () => {
  const fields = structFields();

  it('reads all 58 fields from song.h', () => {
    expect(fields.length).toBe(58);
  });

  it('parser INF2 defaults name every field', () => {
    const parser = read('src/lib/import/formats/FurnaceSongParser.ts');
    for (const f of fields) expect(parser, f).toMatch(new RegExp(`\\b${f}\\b`));
  });

  it('fileops WASM packer sets the same sequencer bits as the TS packer', () => {
    // .fur loads take the pre-packed fileops path; a bit missing there never reaches the sequencer.
    const bits = (src: string, start: string, end: string) => {
      const from = src.indexOf(start);
      const body = src.slice(from, src.indexOf(end, from));
      return [...body.matchAll(/if \(cf\.([A-Za-z0-9_]+)\)\s+flags \|= \(1u? << (\d+)\)/g)].map((m) => `${m[1]}:${m[2]}`);
    };
    const ts = bits(read('src/lib/export/FurnaceSequencerSerializer.ts'), 'function packCompatFlags', 'let flagsExt');
    const cpp = bits(read('furnace-fileops-wasm/src/FurnaceFileOps.cpp'), 'int fur_get_packed_compat_flags', 'which == 1');
    expect(ts.length).toBe(31);
    expect(cpp).toEqual(ts);
  });

  it('fileops names the struct bytes in song.h order with song.h types', async () => {
    const { DIV_COMPAT_FLAG_FIELDS } = await import('@lib/import/wasm/FurnaceFileOps');
    const src = read('third-party/furnace-master/src/engine/song.h');
    const body = src.slice(src.indexOf('struct DivCompatFlags'), src.indexOf('bool areDefaults'));
    const typed = [...body.matchAll(/^\s+(bool|unsigned char)\s+([A-Za-z0-9_]+);/gm)].map((m) => [m[2], m[1] === 'bool']);
    expect(DIV_COMPAT_FLAG_FIELDS).toEqual(typed);
  });

  it('dispatch engine sends every field in struct order', () => {
    const eng = read('src/engine/furnace-dispatch/FurnaceDispatchEngine.ts');
    const body = eng.slice(eng.indexOf('new Uint8Array(58)'));
    const order = [...body.matchAll(/flagArray\[(\d+)\]\s*=\s*(?:flags\.)?([A-Za-z0-9_]+)/g)];
    const bySlot = new Map(order.map((m) => [Number(m[1]), m[2]]));
    fields.forEach((f, i) => expect(bySlot.get(i) ?? '', `slot ${i}`).toContain(f));
  });

  it('exporter INFO layout holds every field except the INF2-only ones', () => {
    const exp = read('src/lib/export/FurnaceModuleExporter.ts');
    const block = exp.slice(exp.indexOf('INFO_COMPAT_FLAGS'), exp.indexOf('function block('));
    for (const f of fields) {
      if (INF2_ONLY.includes(f)) expect(block, f).not.toMatch(new RegExp(`\\['${f}'`));
      else expect(block, f).toMatch(new RegExp(`\\['${f}'`));
    }
  });

  // The exporter table, in file order: [name, new-song value].
  const exporterTable = (): [string, number][] => {
    const exp = read('src/lib/export/FurnaceModuleExporter.ts');
    const block = exp.slice(exp.indexOf('INFO_COMPAT_FLAGS'), exp.indexOf('];', exp.indexOf('INFO_COMPAT_FLAGS')));
    return [...block.matchAll(/\['(\w+)', (\d+)\]/g)].map((m) => [m[1], Number(m[2])]);
  };

  it('exporter INFO compat bytes are in the order fur.cpp reads them (old INFO reader)', () => {
    const fur = read('third-party/furnace-master/src/engine/fileOps/fur.cpp');
    const seg = fur.slice(fur.indexOf('ds.compatFlags.limitSlides=reader.readC()'), fur.indexOf('subSong->speeds.len=reader.readC()'));
    const readOrder = [...seg.matchAll(/ds\.(?:compatFlags\.)?(\w+)=reader\.readC\(\)/g)].map((m) => m[1])
      .filter((n) => n !== 'patchbayAuto'); // written on its own after the patchbay
    expect(exporterTable().map(([k]) => k)).toEqual(readOrder);
  });

  it('exporter new-song compat values are the Furnace defaults (song.cpp setDefaults)', () => {
    const cpp = read('third-party/furnace-master/src/engine/song.cpp');
    const body = cpp.slice(cpp.indexOf('void DivCompatFlags::setDefaults()'));
    const defs = new Map([...body.slice(0, body.indexOf('\n}')).matchAll(/(\w+)=(true|false|\d+);/g)]
      .map((m): [string, number] => [m[1], m[2] === 'true' ? 1 : m[2] === 'false' ? 0 : Number(m[2])]));
    // 0.6.8.3 stores full linear pitch as 2 (later Furnace reads >1 as 1); autoSystem is a song field (default true).
    const expected = (k: string) => (k === 'linearPitch' ? 2 : k === 'autoSystem' ? 1 : defs.get(k));
    for (const [k, v] of exporterTable()) expect(v, k).toBe(expected(k));
  });
});
