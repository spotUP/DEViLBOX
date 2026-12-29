/** Counts the synth type names written in the source, for coreNamesNoSynth.test.ts. */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

/** Ordinary words that are also synth types: most of their mentions are not about the synth. */
const ORDINARY_WORDS = new Set(['Synth', 'Sampler', 'Player', 'Organ', 'Wavetable', 'WAM', 'V2', 'Sam']);

/** Every source file under `src` that is not a test, as paths from `src`. */
export function sourceFiles(src: string): string[] {
  const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return ['__tests__', '__mocks__', 'test'].includes(entry.name) ? [] : walk(path);
    return /\.tsx?$/.test(entry.name) && !/\.(test|spec|d|generated)\.tsx?$/.test(entry.name) ? [relative(src, path).replaceAll('\\', '/')] : [];
  });
  return walk(src).sort();
}

/** The code of a file without its comments (a comment starts a line or follows a blank or a brace; a glob does not). */
export const codeOf = (src: string, file: string): string =>
  readFileSync(join(src, file), 'utf8').replace(/(^|[\s{(,;])\/\*[\s\S]*?\*\//g, '$1').replace(/(^|\s)\/\/.*$/gm, '$1');

/** The names of the SynthType union in types/instrument/base.ts: the synths that are not packages. */
export function coreSynthNames(src: string): string[] {
  const union = /export type SynthType =([\s\S]*?);/.exec(codeOf(src, 'types/instrument/base.ts'));
  if (!union) throw new Error('SynthType is not in types/instrument/base.ts');
  return [...union[1].matchAll(/'(\w+)'/g)].map((m) => m[1]);
}

/** Mentions of these names per file: in quotes or as an object key. */
export function countNames(src: string, names: readonly string[], files = sourceFiles(src)): Record<string, number> {
  const mention = new RegExp(`(['"\`])(${names.filter((n) => !ORDINARY_WORDS.has(n)).join('|')})\\1|(?<![\\w.$'"\`])(${names.filter((n) => !ORDINARY_WORDS.has(n)).join('|')})\\??\\s*:(?!:)`, 'g');
  return Object.fromEntries(files.map((file) => [file, codeOf(src, file).match(mention)?.length ?? 0] as const).filter(([, n]) => n > 0));
}
