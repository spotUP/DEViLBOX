/** Commodore 64 PRG export wiring: availability gate follows the SID chip id, the dialog mode is registered, and the exporter module runs the GoatTracker converter and relocator. */
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { c64PrgExportAvailable, c64PrgFromGoatTrackerAvailable, packGoatTrackerSng } from '../c64/c64Export';
import { buildC64Prg } from '../c64/c64Prg';
import { gtUltraTimingOf, parseGoatTrackerSng, writeGoatTrackerSng } from '../../import/formats/GoatTrackerSid';
import { setGTUltraModuleLoader } from '../../../engine/gtultra/gtUltraModule';
import { loadGTUltraNode } from '../../import/formats/sidTraceScore';
import { FurnaceDispatchPlatform } from '../../../engine/furnace-dispatch/platforms';

const root = join(__dirname, '../../../..');
describe('Commodore 64 PRG export wiring', () => {
  it('is available only for songs whose only chip is one SID', () => {
    expect(c64PrgExportAvailable([FurnaceDispatchPlatform.C64_6581])).toBe(true);
    expect(c64PrgExportAvailable([FurnaceDispatchPlatform.C64_8580])).toBe(true);
    expect(c64PrgExportAvailable([FurnaceDispatchPlatform.C64_8580, FurnaceDispatchPlatform.C64_8580])).toBe(false);
    expect(c64PrgExportAvailable([FurnaceDispatchPlatform.GB])).toBe(false);
    expect(c64PrgExportAvailable(undefined)).toBe(false);
  });
  it('is available for a GoatTracker Ultra song on one SID, not on two', () => {
    expect(c64PrgFromGoatTrackerAvailable('goattracker', 1)).toBe(true);
    expect(c64PrgFromGoatTrackerAvailable('goattracker', 2)).toBe(false);
    expect(c64PrgFromGoatTrackerAvailable('furnace', 1)).toBe(false);
  });
  it('dialog mode, handler and tile are connected to the converter', () => {
    const hook = readFileSync(join(root, 'src/hooks/dialogs/useExportDialog.ts'), 'utf8');
    const dlg = readFileSync(join(root, 'src/lib/export/ExportDialog.tsx'), 'utf8');
    expect(hook).toMatch(/ExportMode = .*'c64Prg'/);
    expect(hook).toContain("c64Prg: '.prg'");
    expect(hook).toContain('exportC64Prg()');
    expect(hook).toContain('exportC64PrgFromGoatTracker()');
    expect(dlg).toContain("case 'c64Prg':");
    expect(dlg).toContain("setExportMode('c64Prg')");
    const mod = readFileSync(join(root, 'src/lib/export/c64/c64Export.ts'), 'utf8');
    expect(mod).toContain('furnaceToGoatTracker(');
    expect(mod).toContain("'gt_export_prg'");
    expect(readdirSync(join(root, 'public/gtultra'))).toEqual(expect.arrayContaining(['GTUltra.js', 'GTUltra.wasm']));
  });
});

describe('GoatTracker Ultra songs to a Commodore 64 program', () => {
  const dir = join(root, 'public/data/songs/goat-tracker-ultra');
  const sng = (rel: string): Uint8Array => new Uint8Array(readFileSync(join(dir, rel)));
  let gt: ReturnType<typeof loadGTUltraNode> | null = null;
  setGTUltraModuleLoader(() => (gt ??= loadGTUltraNode()));

  it('reads tick rate from the settings block the engine writes, none from a plain GoatTracker 2 song', () => {
    const song = parseGoatTrackerSng(sng('Linus/$3Space_Beer.sng'));
    if (!song) throw new Error('Space_Beer did not parse');
    expect(gtUltraTimingOf(writeGoatTrackerSng(song, { multiplier: 2, ntsc: true, adparam: 0x0f00 }))).toEqual({ ntsc: true, multiplier: 2 });
    expect(gtUltraTimingOf(writeGoatTrackerSng(song, { multiplier: 0, ntsc: false, adparam: 0x0f00 }))).toEqual({ ntsc: false, multiplier: 0 });
    expect(gtUltraTimingOf(sng('Mibri/$3Mibri - I Can\'t Go On I\'ll Go On [2x speed 8580].sng'))).toBeNull();
  });

  it('packs every single-SID song at $1000 and refuses a two-SID song', async () => {
    const single = readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).flatMap((a) => readdirSync(join(dir, a)).filter((f) => f.startsWith('$3')).map((f) => `${a}/${f}`));
    expect(single.length).toBeGreaterThan(15);
    for (const rel of single) {
      const b = sng(rel);
      const player = await packGoatTrackerSng(b);
      expect(player[0] | (player[1] << 8), rel).toBe(0x1000);
      const t = gtUltraTimingOf(b) ?? { ntsc: false, multiplier: 1 };
      const prg = buildC64Prg(player, parseGoatTrackerSng(b)?.name ?? '', '', undefined, { hz: (t.ntsc ? 60 : 50) * (t.multiplier || 0.5), ntsc: t.ntsc });
      expect(prg.length, rel).toBeGreaterThan(player.length);
    }
    await expect(packGoatTrackerSng(sng('Jammer/$6Boileroom_2SID.sng'))).rejects.toThrow(/two/);
  }, 120_000);
});
