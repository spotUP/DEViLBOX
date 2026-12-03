/** MD ROM export wiring: availability gate follows the GB chip id, the dialog mode is registered, and the exporter module calls the hUGE builder. */
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { mdRomExportAvailable } from '../md/mdExport';
import { FurnaceDispatchPlatform } from '../../../engine/furnace-dispatch/platforms';

const root = join(__dirname, '../../../..');
describe('MD ROM export wiring', () => {
  it('is available only for songs with a Mega Drive chip', () => {
    expect(mdRomExportAvailable([FurnaceDispatchPlatform.GENESIS])).toBe(true);
    expect(mdRomExportAvailable([FurnaceDispatchPlatform.SMS])).toBe(false);
    expect(mdRomExportAvailable(undefined)).toBe(false);
    expect(mdRomExportAvailable([FurnaceDispatchPlatform.GENESIS_EXT])).toBe(true);
    expect(mdRomExportAvailable([FurnaceDispatchPlatform.YM2612_EXT, FurnaceDispatchPlatform.SMS])).toBe(true);
    expect(mdRomExportAvailable([FurnaceDispatchPlatform.YM2612, FurnaceDispatchPlatform.SMS])).toBe(true);
  });
  it('dialog mode, handler and tile are connected to the builder', () => {
    const hook = readFileSync(join(root, 'src/hooks/dialogs/useExportDialog.ts'), 'utf8');
    const dlg = readFileSync(join(root, 'src/lib/export/ExportDialog.tsx'), 'utf8');
    expect(hook).toMatch(/ExportMode = .*'mdRom'/);
    expect(hook).toContain("mdRom: '.bin'");
    expect(hook).toContain('exportMdRom()');
    expect(dlg).toContain("case 'mdRom':");
    expect(dlg).toContain("setExportMode('mdRom')");
    expect(readFileSync(join(root, 'src/lib/export/md/mdExport.ts'), 'utf8')).toContain('buildMdRom(');
    expect(readdirSync(join(root, 'public/md'))).toContain('player.bin');
  });

  it('ships a player that skips timer polls after a tick (each poll stops the Z80 PCM driver)', () => {
    // mulu.w #37,d0: the skip length (37/64 of the period) in mds_timer_update. Absent = player.bin not rebuilt from the driver source.
    const bin = readFileSync(join(root, 'public/md/player.bin'));
    expect(bin.includes(Buffer.from([0xc0, 0xfc, 0x00, 0x25]))).toBe(true);
    expect(readFileSync(join(root, 'third-party/mdsdrv/src/mdsdrv.68k'), 'utf8')).toContain('subq.b\t#1,w_poll_skip(work)');
  });
});
