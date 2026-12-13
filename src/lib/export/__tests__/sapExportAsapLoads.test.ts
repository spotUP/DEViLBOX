/**
 * SAP export of a real POKEY song loads and plays in ASAP (the player DEViLBOX itself opens .sap with).
 *
 * Owner test 2026-12-13: combat_vehicle_pokey.fur exported to SAP and loaded back gave
 * "asap_wasm_load failed": the writer said TYPE R, which ASAP does not have. Now TYPE B with a 6502 player.
 */
import { describe, it, expect, vi, beforeAll } from 'vitest';
import { join } from 'node:path';
import { setupDispatchCapture, captureBatches } from './dispatchCaptureHarness';
import { batchesToRegisterWrites, dispatchCaptureToLog } from '../dispatchRegCapture';
import { exportChipMusic } from '../ChipExporter';
import { nativePokeyNtsc } from '../../furnace/ayClock';
import { loadWebBundle } from '@/test/wasm/webBundle';

vi.mock('@/engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: () => () => Promise.resolve() });
  return { getToneEngine: () => engine };
});
vi.mock('@/stores/useNotificationStore', () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock('@utils/audio-context', () => ({
  getDevilboxAudioContext: () => { throw new Error('no audio context under test'); },
  getNativeAudioNode: () => null,
}));

interface AsapModule {
  _malloc: (n: number) => number;
  _free: (p: number) => void;
  _asap_wasm_init: (sampleRate: number) => void;
  _asap_wasm_load: (ptr: number, len: number, namePtr: number) => number;
  _asap_wasm_play_song: (song: number) => number;
  _asap_wasm_render: (ptr: number, frames: number) => number;
  _asap_wasm_stop: () => void;
}

beforeAll(setupDispatchCapture, 120000);

describe('SAP export loads in ASAP', { timeout: 240000 }, () => {
  it('combat_vehicle_pokey.fur: export, asap_wasm_load accepts it, and it renders sound', async () => {
    const { batches, native } = await captureBatches('furnace/misc/combat_vehicle_pokey.fur', 4);
    const log = dispatchCaptureToLog(batchesToRegisterWrites(batches), 44100);
    const ntsc = nativePokeyNtsc(native);
    const { data, filename } = await exportChipMusic(log, {
      format: 'sap', title: 'Combat Vehicle', author: 'Unknown',
      ...(ntsc === undefined ? {} : { sap: { ntsc, tickHz: native.subsongs[native.activeSubsong]?.hz } }),
    });
    expect(filename.endsWith('.sap')).toBe(true);
    const sap = new Uint8Array(await data.arrayBuffer());
    expect(new TextDecoder().decode(sap.subarray(0, 120))).toContain('TYPE B');

    const root = process.cwd();
    const b = await loadWebBundle<AsapModule>(join(root, 'public/asap/Asap.js'), join(root, 'public/asap/Asap.wasm'), 'createAsap');
    const m = b.module;
    m._asap_wasm_init(44100);
    const ptr = m._malloc(sap.length);
    b.heap().set(sap, ptr);
    const name = new TextEncoder().encode('Combat.sap\0');
    const namePtr = m._malloc(name.length);
    b.heap().set(name, namePtr);
    expect(m._asap_wasm_load(ptr, sap.length, namePtr)).toBeTruthy();
    m._free(ptr);
    m._free(namePtr);
    expect(m._asap_wasm_play_song(0)).toBeTruthy();
    const frames = 1024;
    const buf = m._malloc(frames * 4);
    let peak = 0;
    for (let done = 0; done < 44100 * 2;) {
      const got = m._asap_wasm_render(buf, frames);
      if (got <= 0) break;
      const h = new Int16Array(b.heap().buffer, buf, got * 2);
      for (let i = 0; i < got * 2; i++) peak = Math.max(peak, Math.abs(h[i]) / 32768);
      done += got;
    }
    m._free(buf);
    m._asap_wasm_stop();
    expect(peak).toBeGreaterThan(0.01);
  });
});
