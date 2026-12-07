/**
 * The sidwizard wasm (SID-Wizard's own SID-Maker on a 6502 core) turns each
 * .swm into the PSID that SID-Wizard 1.8 exported for it, byte for byte.
 * Oracles: third-party/sid-wizard/reference-sid-exports/.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { parseSIDHeader, sidPlaybackModel } from '@/lib/sid/SIDHeaderParser';

interface SIDWizardWasmModule {
  _malloc(n: number): number;
  _free(p: number): void;
  _swm_to_sid(p: number, n: number): number;
  _swm_result_ptr(): number;
  HEAPU8: Uint8Array;
}

const root = process.cwd();
const read = (p: string) => new Uint8Array(readFileSync(join(root, p)));

async function loadModule(): Promise<SIDWizardWasmModule> {
  const jsText = readFileSync(join(root, 'public/sidwizard/SIDWizard.js'), 'utf8');
  const factory = new Function(jsText + '; return createSIDWizard;')() as
    (opts?: Record<string, unknown>) => Promise<SIDWizardWasmModule>;
  return factory({ wasmBinary: read('public/sidwizard/SIDWizard.wasm'), print: () => {}, printErr: () => {} });
}

describe('SID-Wizard wasm .swm -> PSID', () => {
  for (const name of ['bronkosaurus', 'euphoria', 'rain8580']) {
    it(`${name} matches the SID-Wizard export`, async () => {
      const m = await loadModule();
      const swm = read(`public/data/songs/sid-wizard/${name}.swm`);
      const p = m._malloc(swm.length);
      m.HEAPU8.set(swm, p);
      const len = m._swm_to_sid(p, swm.length);
      m._free(p);
      expect(len).toBeGreaterThan(0);
      const out = m.HEAPU8.slice(m._swm_result_ptr(), m._swm_result_ptr() + len);
      expect(Buffer.from(out).equals(Buffer.from(read(`third-party/sid-wizard/reference-sid-exports/${name}.sid`)))).toBe(true);
      // The header says 8580; the SID Settings Chip Model Override (live store setting) picks the model the engine plays.
      const header = parseSIDHeader(out);
      expect(header?.chipModel).toBe('8580');
      expect(sidPlaybackModel(header, 'auto')).toBe('8580');
      expect(sidPlaybackModel(header, '6581')).toBe('6581');
    });
  }
});
