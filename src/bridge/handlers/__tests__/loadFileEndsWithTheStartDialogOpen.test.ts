/**
 * load_file hung for 900 s with the start dialog open in a hidden tab (MCP-LOAD-FILE-HANGS): openSong waits for
 * the startup jingle, the jingle waits for a person to close the dialog, and nobody was there.
 */
import { it, expect, vi } from 'vitest';

// The import sits inside the call: in the factory it would wait for a module that waits for this mock.
vi.mock('@/lib/song/openSong', () => ({
  openSong: vi.fn(async () => {
    const { whenStartupJingleDone } = await import('@/lib/startup/startupSequence');
    await whenStartupJingleDone();
    return { ok: true, engine: 'x', editorMode: 'classic' };
  }),
}));

it.each(['awaiting-gesture', 'playing'] as const)('load_file ends while the startup jingle is %s', { timeout: 60000 }, async (stage) => {
  const { loadFile } = await import('../writeHandlers');
  const { useUIStore } = await import('@/stores/useUIStore');
  useUIStore.getState().openModal('tips');
  useUIStore.getState().setStartupJingleStage(stage);
  const outcome = await Promise.race([
    loadFile({ filename: 'tune.sng', data: Buffer.from('GTS5' + '\0'.repeat(64), 'latin1').toString('base64') }),
    new Promise((resolve) => setTimeout(() => resolve('hangs'), 5000)),
  ]);
  expect(outcome).toMatchObject({ ok: true });
});
