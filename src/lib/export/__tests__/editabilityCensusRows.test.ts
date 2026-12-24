// Runs tools/editability-census.ts rows inside the vitest happy-dom env (Tone/DOM-bound exporters fail under bare tsx).
// Opt-in: does nothing unless CENSUS_ONLY (comma list of path substrings) or CENSUS_RUN (set by `tsx tools/editability-census.ts`)
// is set. Records into test-data/editability-census.json. ROW_SURVEY=1 runs tools/row-speed-survey.ts here instead.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { it } from 'vitest';
import { installRealWebAudio, resolveWorkletsFromPublic } from '../../../test/audio/realWebAudio';
import { PUBLIC, publicFile, servePublicWasm } from '../../../test/servePublicWasm';
import type { ScanWorkerLike } from '../../../engine/uade/UadeScanClient';
import type { UadeWorkletHost } from '../../../engine/uade/uadeWorkletHost';

it.runIf(!!(process.env.CENSUS_ONLY || process.env.CENSUS_RUN || process.env.ROW_SURVEY))('census rows', async () => {
  // openSong (sunvox, v2m, td-3, GoatTracker, project rows) and the UADE scan need Web Audio + worklets: the real
  // node-web-audio-api, realtime contexts silenced (no speaker), before Tone loads.
  installRealWebAudio();
  resolveWorkletsFromPublic(path.resolve(PUBLIC, '..'));
  // BASE_URL is public/ as a file: URL here; hand worklets to the public/ loader by their site path, as the page names them.
  const worklet = (globalThis as unknown as { AudioWorklet: { prototype: { addModule(url: string): Promise<void> } } }).AudioWorklet.prototype;
  const addModule = worklet.addModule;
  worklet.addModule = function (this: unknown, url: string) {
    const f = typeof url === 'string' && url.startsWith('file:') ? publicFile(url) : null;
    return addModule.call(this, f ? `/${path.relative(PUBLIC, f)}` : url);
  };
  servePublicWasm();
  // The page builds ToneEngine (the owned AudioContext) before any song loads; UADE-routed rows (tss, MIDI.*) read it.
  (await import('../../../engine/ToneEngine')).getToneEngine();
  // The UADE scan runs in a Web Worker in the page; node has none, so the worker's body runs in-process here:
  // the same host (createUadeWorkletHost on public/uade's worklet, glue and binary) answering the same messages.
  const { UadeScanClient } = await import('../../../engine/uade/UadeScanClient');
  const { createUadeWorkletHost } = await import('../../../engine/uade/uadeWorkletHost');
  const { uadeTransform } = await import('../../../engine/uade/uadeGlue');
  const uade = (f: string) => readFileSync(path.join(PUBLIC, 'uade', f));
  UadeScanClient.workerFactory = () => {
    const w: ScanWorkerLike = { onmessage: null, onerror: null, terminate() {}, postMessage(msg: unknown) {
      const m = msg as { id: number; sampleRate: number; request: Parameters<UadeWorkletHost['scan']>[0] };
      void createUadeWorkletHost({ workletSource: uade('UADE.worklet.js').toString('utf8'), wasmBinary: uade('UADE.wasm'),
        jsCode: uadeTransform(uade('UADE.js').toString('utf8')), sampleRate: m.sampleRate })
        .then((h) => h.scan(m.request))
        .then((result) => w.onmessage?.({ data: { type: 'scanned', id: m.id, result } } as MessageEvent),
          (e: Error) => w.onmessage?.({ data: { type: 'scanError', id: m.id, error: e.message } } as MessageEvent));
    } };
    return w;
  };
  const { main } = await (process.env.ROW_SURVEY ? import('../../../../tools/row-speed-survey') : import('../../../../tools/editability-census'));
  await main();
}, 1_800_000);
