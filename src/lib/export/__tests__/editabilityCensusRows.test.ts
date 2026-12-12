// Runs tools/editability-census.ts rows inside the vitest happy-dom env (Tone/DOM-bound exporters fail under bare tsx).
// Opt-in: does nothing unless CENSUS_ONLY is set (comma list of path substrings). Records into test-data/editability-census.json.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { it, vi } from 'vitest';
import { installRealWebAudio, resolveWorkletsFromPublic } from '../../../test/audio/realWebAudio';

const PUBLIC = path.resolve(__dirname, '../../../../public');

/** The public/ file a browser URL names (served path, BASE_URL-prefixed path or file: URL), or null. */
function publicFile(url: string): string | null {
  const u = new URL(url, 'http://localhost:3000/');
  const p = u.protocol === 'file:' ? fileURLToPath(u) : decodeURIComponent(u.pathname);
  const f = p.startsWith(PUBLIC) ? p : path.join(PUBLIC, p);
  return existsSync(f) ? f : null;
}

// One loader for every public/ WASM module, the three ways the product loads them in the browser:
// `import(`${BASE_URL}x/X.js`)` (BASE_URL -> public/ on disk), fetch of glue/.wasm, and a <script> tag (glue evaluated here).
function servePublicWasm(): void {
  vi.stubEnv('BASE_URL', `${pathToFileURL(PUBLIC).href}/`);
  // Emscripten glue takes the web path (fetch, served below) as in the page; its Node path would fs-read the http URL
  // vite rewrites `new URL('X.wasm', import.meta.url)` to, and has no `require` in ESM.
  (process as unknown as { type?: string }).type = 'renderer';
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const f = publicFile(input instanceof Request ? input.url : String(input));
    if (!f) return realFetch(input, init);
    return new Response(readFileSync(f), { headers: { 'Content-Type': f.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream' } });
  }) as typeof fetch;
  const realAppend = document.head.appendChild.bind(document.head);
  document.head.appendChild = (<T extends Node>(node: T): T => {
    const f = node instanceof HTMLScriptElement && node.src ? publicFile(node.src) : null;
    if (!f) return realAppend(node);
    // classic-script glue: its `var createX` lands on globalThis and it finds its .wasm beside currentScript, as in the page
    Object.defineProperty(document, 'currentScript', { value: node, configurable: true });
    try { (0, eval)(readFileSync(f, 'utf8')); } finally { delete (document as { currentScript?: unknown }).currentScript; }
    queueMicrotask(() => (node as unknown as HTMLScriptElement).onload?.(new Event('load')));
    return node;
  }) as typeof document.head.appendChild;
}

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
