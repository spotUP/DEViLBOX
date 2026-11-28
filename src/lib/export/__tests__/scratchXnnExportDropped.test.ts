/**
 * SCR-TRACKER P11.4: MOD/XM/IT/S3M cannot hold the tracker scratch command Xnn (effTyp 0x21).
 * Export drops it with one warning, never writes it as extra fine portamento; in an XM-period
 * song X1x/X2x are FT2 extra fine portamento and are still written.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Pattern } from '@/types/tracker';

const cells = vi.hoisted(() => [] as Array<{ row: number; command: number; param: number }>);
vi.mock('@lib/import/wasm/OpenMPTSoundlib', () => ({
  createNewModule: async () => true,
  setInitialSpeed: async () => {},
  setInitialTempo: async () => {},
  resizePattern: async () => {},
  setPatternCell: async (_p: number, row: number, _c: number, cell: { command: number; param: number }) => {
    cells.push({ row, command: cell.command, param: cell.param });
  },
  setOrderPattern: async () => {},
  saveModule: async () => new ArrayBuffer(4),
  destroyModule: async () => {},
}));
vi.mock('@engine/libopenmpt/OpenMPTEditBridge', () => ({ writeSamplerSlot: async () => true }));

import { exportWithOpenMPT } from '../OpenMPTExporter';

const row = (effTyp: number, eff: number) => ({ note: 49, instrument: 1, volume: 0, effTyp, eff, effTyp2: 0, eff2: 0 });
const pattern = { id: 'p0', name: '', length: 3, channels: [{ rows: [row(0x21, 0x07), row(0x21, 0x00), row(0x21, 0x12)] }] } as unknown as Pattern;

beforeEach(() => { cells.length = 0; });

describe('Xnn scratch commands on module export', () => {
  it('a MOD-format song: every X is a scratch command, all dropped, one warning', async () => {
    const res = await exportWithOpenMPT([pattern], [], [0], { format: 'xm', moduleName: 'x', songFormat: 'MOD' });
    expect(cells.every((c) => c.command === 0)).toBe(true);
    expect(res.warnings.filter((w) => w.includes('scratch'))).toEqual(['3 scratch command(s) (effect X) dropped: XM cannot hold them.']);
  });

  it('an XM-period song: X07 / X00 dropped, X12 kept as extra fine portamento', async () => {
    const res = await exportWithOpenMPT([pattern], [], [0], { format: 'xm', moduleName: 'x', songFormat: 'XM' });
    expect(cells.find((c) => c.row === 0)!.command).toBe(0);
    expect(cells.find((c) => c.row === 2)).toEqual({ row: 2, command: 28, param: 0x12 });
    expect(res.warnings.filter((w) => w.includes('scratch')).length).toBe(1);
  });
});
