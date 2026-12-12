/** ZX Spectrum 128 PT3 tape wiring: a .pt3 song opens the ZX Spectrum 128 tile, and every .pt3 song in the corpus packs onto a tape with Bulba's PT3 player and the module carried byte for byte. */
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { packPt3Tap, zxPt3TapAvailable } from '../zx/zxPt3Export';
import type { Pt3Player } from '../zx/pt3Song';

const root = join(__dirname, '../../../..');
const player: Pt3Player = { ...JSON.parse(readFileSync(join(root, 'public/zx/pt3player.json'), 'utf8')), bytes: new Uint8Array(readFileSync(join(root, 'public/zx/pt3player.bin'))) };
const pt3Files = readdirSync(join(root, 'public/data/songs'), { recursive: true, encoding: 'utf8' }).filter((f) => f.toLowerCase().endsWith('.pt3'));

/** Data blocks of a .tap (flag 0xFF), in order. */
function tapData(tap: Uint8Array): Uint8Array[] {
  const out: Uint8Array[] = [];
  for (let o = 0; o < tap.length;) {
    const len = tap[o] | (tap[o + 1] << 8);
    if (tap[o + 2] === 0xff) out.push(tap.subarray(o + 3, o + 1 + len));
    o += 2 + len;
  }
  return out;
}

describe('ZX Spectrum 128 PT3 tape export wiring', () => {
  it('dialog tile, handler and gate are connected to the PT3 player route', () => {
    const hook = readFileSync(join(root, 'src/hooks/dialogs/useExportDialog.ts'), 'utf8');
    const opts = readFileSync(join(root, 'src/lib/export/validExportOptions.ts'), 'utf8');
    expect(hook).toContain('zxPt3TapAvailable(useFormatStore((s) => s.zxtuneFileData))');
    expect(hook).toContain('exportZxPt3Tap(');
    expect(hook).toContain('zxPt3: zxPt3Available');
    expect(opts).toContain("add(i.furnaceAyAvailable.zx128 || i.zxPt3, 'zxTap')");
    expect(readFileSync(join(root, 'src/lib/export/ExportDialog.tsx'), 'utf8')).toContain("case 'zxTap':");
  });

  it('is available for a .pt3 module only', () => {
    expect(zxPt3TapAvailable(null)).toBe(false);
    expect(zxPt3TapAvailable(new TextEncoder().encode('Vortex Tracker II 1.0 module').buffer)).toBe(true);
    expect(zxPt3TapAvailable(new Uint8Array([0x1a, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]).buffer)).toBe(false);
  });

  it('packs every .pt3 song with the player and the module unchanged', () => {
    expect(pt3Files.length).toBeGreaterThanOrEqual(5);
    for (const rel of pt3Files) {
      const mod = new Uint8Array(readFileSync(join(root, 'public/data/songs', rel)));
      const blocks = tapData(packPt3Tap(mod, player, 'test'));
      expect(blocks.length, rel).toBe(3); // BASIC loader, player, song
      expect(blocks[1].length, rel).toBe(player.bytes.length);
      expect(blocks[1][player.bankOffset], rel).toBe(0x10); // bank 0 paged at 49152
      expect(Buffer.from(blocks[2]).equals(Buffer.from(mod)), rel).toBe(true);
    }
  });

  it('refuses a TurboSound module and one larger than a bank', () => {
    const head = new TextEncoder().encode('ProTracker 3.6 compilation of');
    const ts = new Uint8Array(200); ts.set(head); ts.set(new TextEncoder().encode('02TS'), 196);
    expect(() => packPt3Tap(ts, player, 'x')).toThrow(/TurboSound/);
    const big = new Uint8Array(0x4001); big.set(head);
    expect(() => packPt3Tap(big, player, 'x')).toThrow(/16 KB/);
  });
});
