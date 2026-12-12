// Runs tools/editability-census.ts rows inside the vitest happy-dom env (Tone/DOM-bound exporters fail under bare tsx).
// Opt-in: does nothing unless CENSUS_ONLY is set (comma list of path substrings). Records into test-data/editability-census.json.
import path from 'node:path';
import { it } from 'vitest';
import { installRealWebAudio, resolveWorkletsFromPublic } from '../../../test/audio/realWebAudio';
import { PUBLIC, publicFile, servePublicWasm } from '../../../test/servePublicWasm';

it.runIf(!!process.env.CENSUS_ONLY)('census rows', async () => {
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
  const { main } = await import('../../../../tools/editability-census');
  await main();
}, 1_800_000);
