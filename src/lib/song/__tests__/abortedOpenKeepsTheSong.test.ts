/** An open whose signal ended before it began leaves the open song alone (agent Disconnect, security review 2026-12-22, F3). */
import { expect, it, vi } from 'vitest';

vi.mock('@/lib/song/songBranches', () => ({}));
vi.mock('@/lib/song/applySong', () => ({ applySong: vi.fn() }));
vi.mock('@/lib/song/songLifecycle', () => ({ withSongLoad: vi.fn() }));

it('does not unload the outgoing song', async () => {
  const { openSong } = await import('../openSong');
  const { withSongLoad } = await import('../songLifecycle');
  const r = await openSong({ kind: 'bytes', name: 'a.mod', bytes: new ArrayBuffer(8) }, { origin: 'mcp', signal: AbortSignal.abort() });
  expect(r).toEqual({ ok: false, error: 'Load cancelled', cancelled: true });
  expect(withSongLoad).not.toHaveBeenCalled();
});
