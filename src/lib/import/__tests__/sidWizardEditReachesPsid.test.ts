/**
 * A SID-Wizard grid edit reaches the PSID that plays: swm_decode reads the
 * stored patterns, editSwm writes one cell back (swm_set_cell + swm_encode),
 * and SID-Maker exports the edited .swm. Unedited songs re-encode byte for byte.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { decodeSwm, editSwm, psidOfSwm, type SIDWizardWasmModule } from '@/lib/import/formats/SIDWizardParser';

const root = process.cwd();
const read = (p: string) => new Uint8Array(readFileSync(join(root, p)));

async function loadModule(): Promise<SIDWizardWasmModule> {
  const jsText = readFileSync(join(root, 'public/sidwizard/SIDWizard.js'), 'utf8');
  const factory = new Function(jsText + '; return createSIDWizard;')() as
    (opts?: Record<string, unknown>) => Promise<SIDWizardWasmModule>;
  return factory({ wasmBinary: read('public/sidwizard/SIDWizard.wasm'), print: () => {}, printErr: () => {} });
}

describe('SID-Wizard grid edit -> .swm -> PSID', () => {
  for (const name of ['bronkosaurus', 'euphoria', 'rain8580']) {
    it(`${name}: decode, re-encode unchanged, edit one note`, async () => {
      const m = await loadModule();
      const swm = read(`public/data/songs/sid-wizard/${name}.swm`);
      const d = decodeSwm(m, swm);
      expect(d.orders).toHaveLength(3);
      expect(d.patterns.length).toBeGreaterThan(0);
      expect(d.orders[0].length).toBeGreaterThan(0);

      const len = m._swm_encode();
      expect(Buffer.from(m.HEAPU8.slice(m._swm_result_ptr(), m._swm_result_ptr() + len)).equals(Buffer.from(swm))).toBe(true);

      // first played note of voice 1
      let pos = -1, row = -1;
      for (let p = 0; p < d.orders[0].length && pos < 0; p++) {
        const cells = d.patterns[d.orders[0][p][0] - 1].cells;
        const r = cells.findIndex((c) => c[0] >= 1 && c[0] <= 0x5f);
        if (r >= 0) { pos = p; row = r; }
      }
      expect(pos).toBeGreaterThanOrEqual(0);
      const pat = d.orders[0][pos][0];
      const before = d.patterns[pat - 1].cells[row];
      const newNote = before[0] === 0x30 ? 0x31 : 0x30;

      const original = psidOfSwm(m, swm);
      const edited = editSwm(m, swm, [{ pattern: pos, row, channel: 0, note: newNote, instrument: Math.max(before[1], 0) }]);
      expect(edited).not.toBeNull();
      const swm2 = edited!.slice();
      const after = decodeSwm(m, swm2).patterns[pat - 1].cells[row];
      expect(after[0]).toBe(newNote);
      expect(after.slice(1)).toEqual(before.slice(1));

      const psid = psidOfSwm(m, swm2);
      expect(Buffer.from(psid).equals(Buffer.from(original))).toBe(false);
      // the export carries the edited pattern: the new note byte sits where the old one was,
      const diffs = [...psid].map((b, i) => (b !== original[i] ? i : -1)).filter((i) => i >= 0);
      expect(diffs.length).toBeGreaterThan(0);
      // exactly the edited note byte changes; bit 7 is the "instrument follows" flag of the row
      expect(diffs).toHaveLength(1);
      expect(psid[diffs[0]] & 0x7f).toBe(newNote);
      expect(original[diffs[0]] & 0x7f).toBe(before[0]);
    });
  }
});
