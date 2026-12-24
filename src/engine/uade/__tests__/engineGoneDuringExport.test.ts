/** Stop pressed while a cell edit is being exported: the edit is dropped quietly, no new UADE engine is made. */
import { expect, it, vi } from 'vitest';
import type { TrackerSong } from '@/engine/TrackerReplayer';

const uade = vi.hoisted(() => ({ alive: true, getInstance: vi.fn() }));
vi.mock('../UADEEngine', () => ({ UADEEngine: { hasInstance: () => uade.alive, getInstance: uade.getInstance } }));
vi.mock('@/lib/export/nativeExportRouter', () => ({
  exportNativeSong: async () => { uade.alive = false; return { data: new Uint8Array(4), warnings: [] }; },
}));

it('a UADE engine that goes away during the export of an edit is not started again', async () => {
  const { applyEditedModuleToChipRam } = await import('../liveModuleEdits');
  await expect(applyEditedModuleToChipRam({} as TrackerSong)).resolves.toBeNull();
  expect(uade.getInstance).not.toHaveBeenCalled();
});
