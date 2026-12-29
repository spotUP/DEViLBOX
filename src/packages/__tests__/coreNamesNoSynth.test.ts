/**
 * The core names no packaged synth: it asks SynthRegistry. And the names of the synths that are not packages yet may only
 * become fewer (plan: thoughts/shared/plans/2026-12-28-modular-synth-packages.md, section 8).
 *
 * After removing names: LOWER_SYNTH_NAMES=1 npx vitest run src/packages/__tests__/coreNamesNoSynth.test.ts
 * writes the lower counts to synthNames.json. It never raises one: a new mention has to go through the registry.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { SYNTH_PACKAGES } from '..';
import api from '../api.json';
import { codeOf, coreSynthNames, countNames, sourceFiles } from './synthNameCount';

const SRC = resolve(__dirname, '../..');
const BASELINE = resolve(__dirname, 'synthNames.json');
const files = sourceFiles(SRC);
const core = files.filter((f) => !f.startsWith('packages/'));

/** Files that may name a packaged synth or its settings, each with the reason. Migrations of old songs may as well. */
const MAY_NAME: Record<string, string> = {
  'engine/lemus/lemusMachines.ts': 'the MS-20, SH-101 and TB-303 are not packages yet and store their settings under the same key: LEMUS_CONFIG_KEY is written here, once',
};
/** Files outside src/packages that may import from it, each with the reason */
const MAY_IMPORT: Record<string, string> = {
  'engine/registry/SynthRegistry.ts': 'the registry registers the list',
  'components/effects/editors/LemusCredit.tsx': 'the lemus effects are not packages yet: their credit line shows the shared source links',
  'engine/lemus/lemusMachines.ts': 'the MS-20, SH-101 and TB-303 are not packages yet: their tables have the shared shape',
  'engine/lemus/LemusMachineSynth.ts': 'the same three play through the shared voice',
  'components/instruments/controls/LemusControls.tsx': 'the editor of the MS-20: shared lamps and source links',
  'components/instruments/controls/LemusMachineControls.tsx': 'the editor of the SH-101 and the TB-303: shared lamps and source links',
  'components/instruments/hardware/lemus/LemusHardwareUI.tsx': 'the panel of the MS-20: shared lamps',
  'components/instruments/hardware/lemus/LemusRomPanel.tsx': 'the panels of the SH-101 and the TB-303: shared lamps',
};

const importsOf = (file: string): string[] =>
  [...codeOf(SRC, file).matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*)['"]([^'"]+)['"]/g)].map((m) => m[1]);

describe('the core and the packaged synths', () => {
  it.each(SYNTH_PACKAGES.map((p) => [p.id, p.configKey] as const))('%s: neither the type nor its settings (%s) are named', (id, configKey) => {
    const named = new RegExp(`\\b${id}\\b|['"\`]${configKey}(['"\`]|\\.)|\\.${configKey}\\b(?!['"/])|(?<![\\w.])${configKey}\\??\\s*:(?!:)`);
    const found = core.filter((f) => !f.startsWith('lib/persistence/migrations/') && !(f in MAY_NAME) && named.test(codeOf(SRC, f)));
    expect(found).toEqual([]);
  });

  it('only the registry imports the packages', () => {
    expect(core.filter((f) => !(f in MAY_IMPORT) && importsOf(f).some((i) => /(^@\/|\/)packages(\/|$)/.test(i)))).toEqual([]);
  });

  it('a package imports itself, lemus-shared and what api.json lists; the part loaded at start no view', () => {
    const all = new Set(files);
    const local = (from: string, to: string) => ['.ts', '.tsx', '/index.ts'].map((end) => join(dirname(from), to).replaceAll('\\', '/') + end).find((f) => all.has(f));
    const folder = (f: string) => f.split('/')[1];
    const wrong: string[] = [];
    const check = (file: string, allowed: readonly string[], seen: Set<string>): void => {
      if (seen.has(file)) return;
      seen.add(file);
      for (const [, , target] of codeOf(SRC, file).matchAll(/(\bfrom\s*|\bimport\s+)['"]([^'"]+)['"]/g)) {
        const next = target.startsWith('.') ? local(file, target) : undefined;
        if (!next && !allowed.includes(target)) wrong.push(`${file} imports ${target}`);
        if (next && file !== 'packages/index.ts' && ![folder(file), 'lemus-shared'].includes(folder(next))) wrong.push(`${file} imports ${target}`);
        if (next) check(next, allowed, seen);
      }
    };
    const start = new Set<string>();
    check('packages/index.ts', api.start, start);
    // `import type` counts as an import here: the list is what a package is built against
    for (const file of files.filter((f) => f.startsWith('packages/') && !start.has(f))) check(file, [...api.start, ...api.views], new Set(start));
    expect([...new Set(wrong)]).toEqual([]);
  });
});

describe('the synths that are not packages yet', () => {
  it('are named no more often than synthNames.json says, file by file', () => {
    // A migration of old songs has to name what a song says and what plays it now
    const now = countNames(SRC, coreSynthNames(SRC), core.filter((f) => !f.startsWith('lib/persistence/migrations/')));
    let allowed = JSON.parse(readFileSync(BASELINE, 'utf8')) as Record<string, number>;
    if (process.env.LOWER_SYNTH_NAMES === '1') {
      allowed = Object.fromEntries(Object.entries(allowed).map(([file, n]) => [file, Math.min(n, now[file] ?? 0)] as const).filter(([, n]) => n > 0));
      writeFileSync(BASELINE, `${JSON.stringify(allowed, null, 1)}\n`);
    }
    const sum = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);
    console.log(`[MEASURED] ${sum(now)} mentions of synth names in ${Object.keys(now).length} files outside the packages`);
    const differing = (test: (a: number, b: number) => boolean) => [...new Set([...Object.keys(now), ...Object.keys(allowed)])]
      .filter((f) => test(now[f] ?? 0, allowed[f] ?? 0)).map((f) => `${f}: ${now[f] ?? 0}, was ${allowed[f] ?? 0}`);
    expect(differing((a, b) => a > b), 'new mentions: ask SynthRegistry instead, or make the synth a package').toEqual([]);
    expect(differing((a, b) => a < b), 'fewer mentions: lower the baseline (see the top of this file)').toEqual([]);
  });
});
