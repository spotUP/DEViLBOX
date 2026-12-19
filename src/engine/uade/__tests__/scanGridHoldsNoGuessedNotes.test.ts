/**
 * A UADE import that only has the Paula scan keeps no guessed cells.
 *
 * Owner 2026-12-17: "guessing pattern data is totally forbidden". parseUADEFile
 * used to turn the Paula register scan (and, for compiled players, CIA tick
 * snapshots) into notes; anthrox.fc showed ~1580 of them. Every scan exit now
 * empties the cells and records why (dropScanCells); the pattern order and
 * the sample memory the scan read stay. Drives the real worklet and WASM
 * through parseUADEFile; only UADEEngine.getInstance is a shim that forwards
 * to the worklet the way UADEEngine does.
 */
import { describe, it, expect, vi } from 'vitest';
import { startWorklet, songBuffer } from '@/engine/__tests__/workletHarness';
import { existsSync } from 'node:fs';
import { UADEEngine } from '@engine/uade/UADEEngine';
import { parseModuleToSong } from '@lib/import/parseModuleToSong';
import { prepareModuleImport } from '@lib/import/prepareModuleImport';
import { parseUADEFile, POKEYNOISE_GRID_REASON, SCAN_GRID_REASON } from '@lib/import/formats/UADEParser';

describe('generic UADE scan grid', { timeout: 300_000 }, () => {
  it.each([
    ['future-composer-1.4', 'anthrox.fc', SCAN_GRID_REASON],
    ['pokeynoise/Adam Gilmore', 'pn.draconus', POKEYNOISE_GRID_REASON],
  ])('%s/%s imports with no guessed notes, an honest reason, and its scanned samples', async (dir, name, reason) => {
    const { send, posted } = await startWorklet('uade', 'UADE', async (c) => (await import('@/engine/uade/UADEEngine')).uadeTransform(c));
    // The tune's icon (pn.draconus.info) carries the song range: the companion resolver hands it over in the app.
    const path = `public/data/songs/${dir}/${name}`;
    const companions = existsSync(`${path}.info`) ? [{ filename: `${name}.info`, buffer: songBuffer(`${path}.info`) }] : [];
    const engine = {
      ready: async () => {}, addCompanionFile: async () => {},
      enableTickSnapshots: (enable: boolean) => { void send({ type: 'enableTickSnapshots', enable }); },
      resetTickSnapshots: () => { void send({ type: 'resetTickSnapshots' }); },
      getTickSnapshots: async () => [],
      load: async (buffer: ArrayBuffer, filenameHint: string, skipScan: boolean, subsong: number, scanTimeoutSec?: number) => {
        await send({ type: 'load', buffer, filenameHint, skipScan, subsong, scanTimeoutSec, companions });
        const d = posted.find((m) => m.type === 'loaded') as Record<string, unknown>;
        return { ...d, startSubsong: d.startSubsong ?? 0 };
      },
    };
    const spy = vi.spyOn(UADEEngine, 'getInstance').mockReturnValue(engine as unknown as UADEEngine);
    try {
      const song = await parseUADEFile(songBuffer(path), name);
      expect(song.gridEstimated).toBe(true);
      expect(song.gridUnmatchedReason).toBe(reason);
      let notes = 0, cells = 0;
      for (const p of song.patterns) for (const c of p.channels) for (const r of c.rows) {
        cells++;
        if (r.note !== 0 || r.instrument !== 0 || r.volume !== 0 || r.effTyp !== 0 || r.eff !== 0) notes++;
      }
      expect(notes, 'cells guessed from the Paula scan').toBe(0);
      // The order stays for the row clock, and the samples the scan read stay as instruments.
      expect(cells).toBeGreaterThan(64);
      expect(song.instruments.some((i) => i.synthType === 'Sampler' && i.sample?.audioBuffer)).toBe(true);
      expect(song.uadeEditableFileData?.byteLength).toBeGreaterThan(0);
    } finally {
      spy.mockRestore();
    }
  });

  it.each([
    ['opened alone shows the Pokeynoise notice', [], null],
    ['with its .info still reports a load error', [new File([new ArrayBuffer(4)], 'pn.draconus.info')], /refused/],
  ])('a pn.* file the player refuses, %s', async (_what, companions, error) => {
    const { send, posted } = await startWorklet('uade', 'UADE', async (c) => (await import('@/engine/uade/UADEEngine')).uadeTransform(c));
    const engine = {
      ready: async () => {}, reinitIfNeeded: async () => {}, onInitProgress: () => () => {}, enableTickSnapshots: () => {}, resetTickSnapshots: () => {},
      load: async (buffer: ArrayBuffer, filenameHint: string, skipScan: boolean, subsong: number, scanTimeoutSec?: number) => {
        await send({ type: 'load', buffer: buffer.slice(0), filenameHint, skipScan, subsong, scanTimeoutSec, companions: [] });
        const failed = posted.find((m) => m.type === 'error');
        expect(failed, 'the player needs the .info').toBeDefined();
        throw new Error(`refused: ${String(failed!.message)}`);
      },
    };
    const spy = vi.spyOn(UADEEngine, 'getInstance').mockReturnValue(engine as unknown as UADEEngine);
    try {
      const raw = songBuffer('public/data/songs/pokeynoise/Adam Gilmore/pn.draconus');
      const file = new File([raw], 'pn.draconus');
      const companionMap = new Map(await Promise.all(companions.map(async (c) => [c.name, await c.arrayBuffer()] as const)));
      // Both steps of an open: the dialog reads the file, then the import parses it.
      const prepare = prepareModuleImport(file, companions);
      const parse = (): ReturnType<typeof parseModuleToSong> => parseModuleToSong(file, 0, undefined, undefined, companionMap);
      if (error) {
        await expect(prepare).rejects.toThrow(error);
        await expect(parse()).rejects.toThrow(error);
        return;
      }
      expect((await prepare).uadeMetadata).toBeUndefined();
      const song = await parse();
      expect(song.gridUnmatchedReason).toContain(POKEYNOISE_GRID_REASON);
      expect(song.gridUnmatchedReason).toContain('pn.draconus.info');
      expect(song.patterns.flatMap((p) => p.channels.flatMap((c) => c.rows)).every((r) => r.note === 0 && r.instrument === 0)).toBe(true);
    } finally {
      spy.mockRestore();
    }
  });
});
