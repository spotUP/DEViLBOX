/**
 * The worklet scope has no TextEncoder/TextDecoder. Engine worklets that call
 * them (ASAP, the eagleplayer runner...) played silence unless UADE's worklet
 * had installed a substitute first (2026-10-05/06). worklets/text-codec.js is
 * loaded by WASMSingletonBase before every engine worklet.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { createWASMAssetsCache, loadWASMAssets } from '../wasm/WASMSingletonBase';

const ROOT = join(__dirname, '../../..');

describe('worklet text codec prelude', () => {
  it('defines TextEncoder/TextDecoder in a scope that lacks them, round-tripping UTF-8', () => {
    const scope: Record<string, unknown> = { Uint8Array, String };
    scope.globalThis = scope;
    runInNewContext(readFileSync(join(ROOT, 'public/worklets/text-codec.js'), 'utf8'), scope);
    const TE = scope.TextEncoder as new () => { encode(s: string): Uint8Array };
    const TD = scope.TextDecoder as new () => { decode(b: Uint8Array): string };
    for (const text of ['chop suey.sap', 'Schumann - Träumerei.eup', 'ふるさと', 'emoji \u{1F3B5} tune']) {
      const bytes = new TE().encode(text);
      expect(Array.from(bytes)).toEqual(Array.from(new TextEncoder().encode(text)));
      expect(new TD().decode(bytes)).toBe(text);
    }
  });

  it('is added before the engine worklet in WASMSingletonBase', async () => {
    const urls: string[] = [];
    const context = { audioWorklet: { addModule: async (url: string) => { urls.push(url); } } } as unknown as AudioContext;
    await loadWASMAssets(context, createWASMAssetsCache(), { dir: 'x', workletFile: 'X.worklet.js' });
    expect(urls[0]).toContain('worklets/text-codec.js');
    expect(urls.at(-1)).toContain('x/X.worklet.js');
  });
});
