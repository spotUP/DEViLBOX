/**
 * Gate: every worklet module loads through addWorkletModule (loadOnce.ts), which tries a failed load again and hands a
 * second failure to the caller. An engine that calls addModule itself has no second try, and several swallowed the
 * failure: the synth was silent and nothing said why (V2Synth, 2026-12-28).
 */
import { describe, expect, it, vi } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { addWorkletModule } from '../loadOnce';

const SRC = join(process.cwd(), 'src');
/** loadOnce.ts holds the call; idleGate.ts replaces the context's addModule and loads its own module through loadOnce. */
const MAY = ['engine/audio/idleGate.ts', 'engine/audio/loadOnce.ts'];
/** `ctx.audioWorklet.addModule(`, also over lines, with ! or ?., taken from an alias, or handed on unbound. */
const DIRECT = /worklet\s*(?:!|\?)?\s*\.\s*addModule\b(?!\s*:)/i;

const code = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' || path === join(SRC, 'test') ? [] : files(path);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) && entry.name !== 'test-runner.ts' ? [path] : [];
  });
}

describe('worklet modules load through the shared loader', () => {
  it('no other file calls audioWorklet.addModule', () => {
    const found = files(SRC).filter((path) => DIRECT.test(code(readFileSync(path, 'utf8')))).map((path) => relative(SRC, path)).sort();
    expect(found, 'use addWorkletModule or addWorkletModuleOnce of src/engine/audio/loadOnce.ts').toEqual(MAY);
  });

  it('the search finds the ways the call was written', () => {
    for (const call of ['await ctx.audioWorklet.addModule(url)', '(raw as AudioContext).audioWorklet\n  .addModule(url)', 'return audioWorklet.addModule(url)', 'ctx.audioWorklet!.addModule(url)', 'ctx.audioWorklet?.addModule(url)']) {
      expect(DIRECT.test(code(call)), call).toBe(true);
    }
    for (const other of ['voice.addModule(module)', '// ctx.audioWorklet.addModule(url)', 'await addWorkletModule(ctx, url)']) expect(DIRECT.test(code(other)), other).toBe(false);
  });
});

describe('addWorkletModule', () => {
  const context = (addModule: (url: string) => Promise<void>) => ({ audioWorklet: { addModule: vi.fn(addModule) } });

  it('tries a failed load again under a new address, and throws the second failure', async () => {
    let calls = 0;
    const once = context(async () => { if (calls++ === 0) throw new Error('network'); });
    await addWorkletModule(once, '/a.js');
    expect(once.audioWorklet.addModule.mock.calls.map(([url]) => url)).toEqual(['/a.js', expect.stringMatching(/^\/a\.js\?retry=\d+$/)]);
    await expect(addWorkletModule(context(async () => { throw new Error('gone'); }), '/a.js')).rejects.toThrow('gone');
  });

  it('a processor that is registered already counts as loaded', async () => {
    const twice = context(async () => { throw Object.assign(new Error('x'), { name: 'NotSupportedError' }); });
    await addWorkletModule(twice, '/a.js');
    expect(twice.audioWorklet.addModule).toHaveBeenCalledTimes(1);
  });

  it('a blob address is not asked for again: with a query it names nothing', async () => {
    const blob = context(async () => { throw new Error('syntax'); });
    await expect(addWorkletModule(blob, 'blob:http://localhost/1')).rejects.toThrow('syntax');
    expect(blob.audioWorklet.addModule).toHaveBeenCalledTimes(1);
  });
});
