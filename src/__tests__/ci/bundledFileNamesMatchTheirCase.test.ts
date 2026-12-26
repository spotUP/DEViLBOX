// @vitest-environment node
/**
 * AMSynth was silent on the live site: the code asked for AMSynth.wasm, git holds Amsynth.wasm. A Mac disk opens
 * either name; the Linux server answers the wrong one with the start page.
 */
import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(__dirname, '../../..');
// The names git stores, not the disk's. The pre-commit copy of the tree has no git: nothing to compare there.
const git = spawnSync('git', ['ls-files', '-z', 'public'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 });
const tracked = new Set(git.status === 0 ? git.stdout.split('\0').filter(Boolean) : []);

describe.skipIf(tracked.size === 0)('engine files are asked for by the exact name git stores', () => {
  it('no name differs only in upper and lower case', () => {
    const byLower = new Map([...tracked].map((f) => [f.toLowerCase(), f]));
    const wrong: string[] = [];
    let found = 0;
    for (const entry of readdirSync(join(ROOT, 'src'), { recursive: true, encoding: 'utf8' })) {
      if (!/\.tsx?$/.test(entry) || entry.includes('__tests__')) continue;
      const code = readFileSync(join(ROOT, 'src', entry), 'utf8');
      const asked = [...code.matchAll(/[`'"/}]((?:[\w.-]+\/)+[\w.-]+\.(?:js|wasm|json|data))[`'"?]/g)].map((m) => m[1]);
      for (const [, dir, rest] of code.matchAll(/dir:\s*'([^']+)'([^}]*)\}/g)) {
        for (const [, file] of rest.matchAll(/(?:workletFile|wasmFile|jsFile):\s*'([^']+)'/g)) asked.push(`${dir}/${file}`);
      }
      for (const file of asked.map((f) => `public/${f}`)) {
        const stored = byLower.get(file.toLowerCase());
        if (stored) found++;
        if (stored && stored !== file) wrong.push(`${entry} asks for ${file}, git holds ${stored}`);
      }
    }
    expect(found).toBeGreaterThan(400);
    expect(wrong).toEqual([]);
  });

  // Amsynth.wasm lay beside AMSynth.worklet.js: one name for both files opened on a Mac and not on Linux.
  it('the files of an engine share one spelling', () => {
    const spellings = new Map<string, Set<string>>();
    for (const file of tracked) {
      if (file.startsWith('public/data/')) continue;
      const stem = file.replace(/([^/.]+)\.[^/]*$/, '$1');
      spellings.set(stem.toLowerCase(), (spellings.get(stem.toLowerCase()) ?? new Set()).add(stem));
    }
    // Older engines whose code spells each file as git does; the test above holds them to it.
    const known = ['public/dectalk/dectalk', 'public/pretracker/pretracker', 'public/pumatracker/pumatracker'];
    expect([...spellings].filter(([key, names]) => names.size > 1 && !known.includes(key)).map(([, names]) => [...names])).toEqual([]);
  });
});
