// BugMon editor saves are labelled BugMon and the SidMon 1 WASM replayer
// sounds them (owner 2026-12-08: "bugmon imports as sidmon and plays silent").
import { describe, it, expect } from 'vitest';
import { loadSharedWorkletScripts, startWorklet, songBuffer } from '@/engine/__tests__/workletHarness';
import { parseSidMon1File } from '@lib/import/formats/SidMon1Parser';

interface Mod {
  _malloc(n: number): number;
  _player_render(ptr: number, frames: number): number;
  _player_is_finished(): number;
  wasmMemory: WebAssembly.Memory;
}

describe('BugMon songs play', () => {
  for (const name of ['BOOM', 'MIN F0RSTE', 'SLETTER', 'SOLDIER']) {
    it(`${name}: labelled BugMon, the replayer loads and sounds it`, async () => {
      loadSharedWorkletScripts();
      const song = parseSidMon1File(songBuffer(`public/data/songs/bugmon/${name}`), name);
      expect(song.name).toContain('[BugMon]');
      const { proc, send, posted } = await startWorklet('sidmon1', 'SidMon1Replayer');
      await send({ type: 'loadModule', moduleData: (song as unknown as { sidmon1WasmFileData: ArrayBuffer }).sidmon1WasmFileData });
      expect(posted.map((p) => p.type)).toContain('moduleLoaded');
      await send({ type: 'resume' });
      const m = proc.module as unknown as Mod;
      const out = m._malloc(960 * 2 * 4);
      let peak = 0;
      for (let tick = 0; tick < 500 && !m._player_is_finished(); tick++) {
        m._player_render(out, 960);
        const f = new Float32Array(m.wasmMemory.buffer, out, 960 * 2);
        for (let i = 0; i < f.length; i++) peak = Math.max(peak, Math.abs(f[i]));
      }
      // SLETTER is an empty save (no track or pattern bytes): it loads and stays silent.
      if (name === 'SLETTER') expect(peak).toBe(0);
      else expect(peak).toBeGreaterThan(0.01);
    }, 60000);
  }
});
