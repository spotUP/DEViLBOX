/**
 * voicedConsonantProbe.ts — how the Speak & Spell recordings code the voiced
 * consonants (d g b j z v dh zh): per aligned segment, the frames as
 * energy + v (voiced) / u (noise, pitch 0), with one frame of context each side.
 *
 * Usage: npx tsx tools/tms5220-audit/voicedConsonantProbe.ts [--all]
 */
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { parseVSMDirectory } from '../../src/engine/speech/VSMROMParser';
import { textToPhonemes, parsePhonemeString } from '../../src/engine/speech/Reciter';
import { alignPhonemesToFrames } from '../../src/engine/speech/ROMWordAligner';
import { buildCompletePhonemeLibrary } from '../../src/engine/speech/ROMPhonemeExtractor';

const ROMS = join(dirname(fileURLToPath(import.meta.url)), '../../public/roms/snspell');
const words = parseVSMDirectory(new Uint8Array(Buffer.concat([
  readFileSync(join(ROMS, 'tmc0351n2l.vsm')), readFileSync(join(ROMS, 'tmc0352n2l.vsm')),
])));
const CODES = ['D*', 'G*', 'B*', 'J*', 'Z*', 'V*', 'DH', 'ZH'];
const hex = (f: { energy: number; unvoiced: boolean }) => f.energy.toString(16) + (f.energy === 0 ? '-' : f.unvoiced ? 'u' : 'v');
type Row = { word: string; pos: string; line: string; n: number; noise: number; noiseE: number[]; voicedE: number[]; noiseAt: number[] };
const rows = new Map<string, Row[]>();
for (const w of words) {
  const text = w.name.replace(/"/g, '').toUpperCase().trim();
  if (!/^[A-Z' ]+$/.test(text)) continue;
  const ph = textToPhonemes(text); if (!ph) continue;
  const al = alignPhonemesToFrames(parsePhonemeString(ph), w.frames); if (!al) continue;
  const segs = al.segments.filter(s => s.code !== ' ');
  segs.forEach((s, i) => {
    if (!CODES.includes(s.code)) return;
    const fr = al.frames.slice(s.start, s.end);
    const pos = i === 0 ? 'initial' : i === segs.length - 1 ? 'final' : 'medial';
    const before = s.start > 0 ? hex(al.frames[s.start - 1]) : '';
    const after = s.end < al.frames.length ? hex(al.frames[s.end]) : '';
    const sounding = fr.filter(f => f.energy > 0);
    const list = rows.get(s.code) ?? [];
    list.push({
      word: text, pos, line: `${before} [${fr.map(hex).join(' ')}] ${after}`, n: fr.length,
      noise: sounding.filter(f => f.unvoiced).length,
      noiseE: sounding.filter(f => f.unvoiced).map(f => f.energy),
      voicedE: sounding.filter(f => !f.unvoiced).map(f => f.energy),
      noiseAt: fr.map((f, k) => (f.energy > 0 && f.unvoiced ? k / Math.max(1, fr.length - 1) : -1)).filter(x => x >= 0),
    });
    rows.set(s.code, list);
  });
}
const mean = (a: number[]) => a.length ? (a.reduce((s, x) => s + x, 0) / a.length).toFixed(1) : '-';
const lib = buildCompletePhonemeLibrary(words).library;
for (const code of CODES) {
  const all = rows.get(code) ?? [];
  console.log(`\n${code}  library: ${(lib.get(code) ?? []).map(hex).join(' ') || '(none)'}`);
  for (const pos of ['initial', 'medial', 'final']) {
    const r = all.filter(x => x.pos === pos); if (!r.length) continue;
    const withNoise = r.filter(x => x.noise > 0);
    console.log(`  ${pos.padEnd(7)} segments ${String(r.length).padStart(2)}  with noise ${withNoise.length}`
      + `  frames/seg ${mean(r.map(x => x.n))}  noise frames/seg(with) ${mean(withNoise.map(x => x.noise))}`
      + `  noise energy ${mean(r.flatMap(x => x.noiseE))}  voiced energy ${mean(r.flatMap(x => x.voicedE))}`
      + `  noise place 0..1 ${mean(r.flatMap(x => x.noiseAt))}`);
    for (const x of process.argv.includes('--all') ? r : r.slice(0, 5)) console.log(`      ${x.word.padEnd(12)} ${x.line}`);
  }
}
