// Special FX ST (.doda) sweep: per file, does it parse to an editable layout and export byte-identical unedited?
// `nice -n 19 npx tsx --tsconfig tsconfig.app.json tools/special-fx-st-sweep.ts` -> one line per file plus the count.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { parseSpecialFXFile, analyseSpecialFX } from '@/lib/import/formats/SpecialFXParser';
import { exportSpecialFX } from '@/lib/export/SpecialFXExporter';
import { setGridBaseline, baselineOf } from '@/lib/song/gridBaseline';

const ROOT = 'public/data/songs/special-fx-st';
const walk = (d: string): string[] => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]));
let exact = 0;
const files = walk(ROOT).filter((f) => f.endsWith('.doda')).sort();
for (const f of files) {
  const raw = readFileSync(f);
  const bytes = new Uint8Array(raw);
  let verdict: string;
  try {
    const m = analyseSpecialFX(bytes);
    const song = parseSpecialFXFile(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer, f);
    if (!m) verdict = 'no-analyse';
    else if (!song.uadeVariableLayout) verdict = `no-layout (subsongs ${m.subsongs})`;
    else {
      setGridBaseline(baselineOf(song.patterns));
      const r = await exportSpecialFX(song);
      const same = r.data.length === bytes.length && r.data.every((v, k) => v === bytes[k]);
      verdict = same && r.warnings.length === 0 ? 'EXACT' : 'export-differs';
      if (verdict === 'EXACT') exact++;
    }
  } catch (e) {
    verdict = `throws: ${(e as Error).message}`;
  }
  console.log(`${verdict.padEnd(28)} ${f.slice(ROOT.length + 1)}`);
}
console.log(`byte-exact ${exact}/${files.length}`);
