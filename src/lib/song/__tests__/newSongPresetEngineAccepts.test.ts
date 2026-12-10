/**
 * Owner, 2026-12-10: "i created a new sidmon ii song now and got: Nuade could not start this song: nuade open failed
 * (-2): not a valid SidMon II module". A New Song from a system preset plays the module its format's exporter writes
 * (editedModuleForPlay: exportNativeSong, then the engine opens those bytes). Every preset whose format has a nuade
 * player must export bytes that player's own open (the C loader in third-party/nuade/players/<id>) accepts and
 * starts. This runs the real nuade WASM on each preset's export.
 */
import { describe, it, expect, vi } from 'vitest';

vi.mock('@/engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: () => vi.fn(async () => {}) });
  return { getToneEngine: () => engine };
});
vi.mock('@engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: () => vi.fn(async () => {}) });
  return { getToneEngine: () => engine };
});
vi.mock('@/engine/TrackerReplayer', () => {
  const r = {
    song: null as unknown,
    stop: () => undefined,
    loadSong(song: unknown) { r.song = song; },
    releaseSong() { r.song = null; },
    getSong: () => r.song,
    hasReplacedInstruments: false,
    replacedInstrumentIds: [] as number[],
  };
  const proxy = new Proxy(r, { get: (t, k) => (k in t ? (t as Record<string | symbol, unknown>)[k] : () => undefined) });
  return { getTrackerReplayer: () => proxy, peekTrackerReplayer: () => proxy };
});
vi.mock('@/lib/modland/ModlandDetector', () => ({ checkModlandFile: vi.fn(async () => ({ found: true })), markKnownSource: vi.fn(), isKnownSource: () => true }));
vi.mock('@stores/useInstrumentTypeStore', () => ({
  useInstrumentTypeStore: { getState: () => ({ resetClassified: () => {}, classifyInstruments: () => {} }) },
}));
vi.mock('@/lib/songdb', () => ({ computeSongDBHash: () => '', lookupSongDB: async () => null }));

import '@stores/useCursorStore';
import { startNewSong } from '@/lib/song/startNewSong';
import { exportNativeSong } from '@lib/export/nativeExportRouter';
import { NuadeHeadless } from '@/engine/nuade/nuadeHeadless';

/** presetId and the nuade player that plays its format. */
const ROWS: ReadonlyArray<readonly [presetId: string, player: string]> = [
  ['uade_sidmon2', 'sidmon2'],
  ['uade_hippelcoso', 'hippel'],
  ['uade_pumatracker', 'pumatracker'],
  ['uade_soundmon', 'soundmon'],
  ['uade_futurecomposer', 'futurecomposer'],
  ['uade_jamcracker', 'jamcracker'],
];

describe('New Song from a system preset: its own nuade player opens and starts the exported module', () => {
  it.each(ROWS)('%s opens in nuade %s', async (presetId, player) => {
    await startNewSong({ kind: 'preset', presetId, loadInstruments: true });
    const out = await exportNativeSong(null);
    expect(out, `${presetId}: router exported nothing`).not.toBeNull();
    const bytes = new Uint8Array(await new Blob([out!.data as BlobPart]).arrayBuffer());
    const nu = await NuadeHeadless.create(48000);
    try {
      nu.open(bytes, out!.filename, player);
      expect(nu.start(0), `${presetId}: nuade ${player} would not start`).toBe(true);
    } finally {
      nu.close();
    }
  }, 60_000);
});
