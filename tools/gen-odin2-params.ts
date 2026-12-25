/**
 * Writes src/engine/vstbridge/odin2ParamTable.ts from the parameter list of the Odin2 source.
 * Run: npx tsx tools/gen-odin2-params.ts
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
const SOURCE = 'third-party/odin2-master/Source';
const read = (file: string) => readFileSync(join(ROOT, SOURCE, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');

const defines = new Map([...read('GlobalIncludes.h').matchAll(/^#define\s+(\w+)\s+(-?[\d.]+)f?\s*$/gm)].map((m) => [m[1], m[2]]));
const list = read('AudioValueTree.h');

function num(text: string, where: string): number {
  const t = text.trim();
  const value = Number((defines.get(t) ?? t).replace(/f$/, ''));
  if (t === '' || !Number.isFinite(value)) throw new Error(`${where}: "${text}" is no number`);
  return value;
}

const rows: string[] = [];
const declaration = /make_unique<AudioParameter(Int|Float)>\(\s*"(\w+)"\s*,\s*"[^"]*"\s*,\s*(?:NormalisableRange<float>\(([^)]*)\)\s*,)?([^)]*)\)/g;
for (const [, kind, id, range, rest] of list.matchAll(declaration)) {
  const isInt = kind === 'Int';
  const args = (range === undefined ? rest : `${range},${rest}`).split(',').map((a) => num(a, id));
  const def = args.pop()!;
  const [min, max, interval = 0, skew = 1] = args;
  if (args.length < 2 || args.length > 4 || interval !== 0 || (isInt && args.length !== 2)) throw new Error(`${id}: unknown form of range`);
  rows.push(`  ${id}: [${min}, ${max}, ${skew}, ${def}, ${isInt}],`);
}
const declared = (list.match(/make_unique</g) ?? []).length;
if (rows.length !== declared) throw new Error(`${declared} parameters declared, ${rows.length} read`);

writeFileSync(join(ROOT, 'src/engine/vstbridge/odin2ParamTable.ts'), `// Generated from ${SOURCE}/AudioValueTree.h by tools/gen-odin2-params.ts: [minimum, maximum, skew, default, whole numbers only].
export const ODIN2_PARAM_TABLE: Readonly<Record<string, readonly [number, number, number, number, boolean]>> = {
${rows.join('\n')}
};
`);
console.log(`${rows.length} parameters written`);
