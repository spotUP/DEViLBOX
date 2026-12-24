import { connectKeepalive } from '@engine/audio/workletKeepalive';
import { addWorkletModuleOnce, fetchFile, loadOnce } from '@engine/audio/loadOnce';
/**
 * Shared WASM loading helpers for MAME chip synths.
 *
 * All MAME chip synths follow the same pattern:
 *  1. Main thread fetches .wasm binary + .js Emscripten glue
 *  2. JS is preprocessed for AudioWorklet compatibility
 *  3. Both are sent to the worklet via postMessage
 *  4. Worklet evaluates JS via new Function() and initializes WASM
 */


// Cache fetched WASM+JS per chip name so multiple instances share one fetch
const moduleCache = new Map<string, Promise<{ wasmBinary: ArrayBuffer; jsCode: string }>>();

// Cache-bust worklet module URLs to ensure latest code is loaded.
// Worklet files in /public/mame/ aren't processed by Vite's asset pipeline,
// so browsers may aggressively cache them. Fresh timestamp per page load.
const WORKLET_CACHE_BUST = `?t=${Date.now()}`;

/**
 * Preprocess Emscripten-generated JS for AudioWorklet compatibility.
 *
 * AudioWorklet scope does not support:
 *  - import.meta.url
 *  - ES module export default
 *  - Node.js dynamic import() blocks
 *  - URL constructor (not available in AudioWorklet global scope)
 *
 * We also expose wasmMemory on the Module object so the worklet can
 * regenerate Float32Array views after WASM memory growth.
 */
export function preprocessEmscriptenJS(jsCode: string, baseUrl: string): string {
  return jsCode
    .replace(/import\.meta\.url/g, `"${baseUrl}"`)
    .replace(/export\s+default\s+\w+;?\s*$/, '')
    .replace(/if\s*\(ENVIRONMENT_IS_NODE\)\s*\{[^}]*await\s+import\([^)]*\)[^}]*\}/g, '')
    .replace(/(wasmMemory\s*=\s*wasmExports\[['"][\w]+['"]\])/, '$1;Module["wasmMemory"]=wasmMemory')
    // Replace new URL(file, base).href with string concatenation.
    // AudioWorklet scope does not have the URL constructor. After the
    // import.meta.url replacement above, these become
    //   new URL("Chip.wasm", "baseUrl").href
    // which we convert to simple string concatenation: "baseUrl" + "Chip.wasm"
    .replace(/new\s+URL\(([^,]+),\s*([^)]+)\)\.href/g, '($2 + $1)');
}

/**
 * Ensure the worklet module JS file is loaded into the AudioContext,
 * then fetch and preprocess the WASM binary + Emscripten JS glue.
 *
 * Results are cached so multiple synth instances don't re-fetch.
 *
 * @returns { wasmBinary, jsCode } ready to send to the worklet
 */
export async function ensureMAMEModuleLoaded(
  context: AudioContext,
  chipName: string,
  workletFile: string
): Promise<{ wasmBinary: ArrayBuffer; jsCode: string }> {
  const baseUrl = import.meta.env.BASE_URL || '/';

  // The shared init helper first (sets globalThis.initMAMEWasmModule); not fatal, the next synth asks for it again
  await addWorkletModuleOnce(context, `${baseUrl}mame/mame-worklet-init.js${WORKLET_CACHE_BUST}`).catch((e: unknown) => {
    console.warn('[MAME] mame-worklet-init.js not found (inline init used instead):', (e as Error).message);
  });

  // Then the chip-specific worklet processor
  try {
    await addWorkletModuleOnce(context, `${baseUrl}mame/${workletFile}${WORKLET_CACHE_BUST}`);
  } catch (e) {
    console.error(`[MAME] Failed to load worklet ${workletFile}:`, e);
    throw e; // Don't silently swallow: this is a real error
  }

  // Fetch WASM + JS (cached across instances)
  return loadOnce(moduleCache, chipName, async () => {
    const [wasmBinary, jsCodeRaw] = await Promise.all([
      fetchFile(`${baseUrl}mame/${chipName}.wasm`).then((r) => r.arrayBuffer()),
      fetchFile(`${baseUrl}mame/${chipName}.js`).then((r) => r.text()),
    ]);
    return { wasmBinary, jsCode: preprocessEmscriptenJS(jsCodeRaw, `${baseUrl}mame/`) };
  });
}

/**
 * Create an AudioWorkletNode for a MAME chip synth, send it the WASM
 * binary + JS code, connect keepalive, and return a ready promise.
 */
export function createMAMEWorkletNode(
  rawContext: AudioContext,
  processorName: string,
  wasmBinary: ArrayBuffer,
  jsCode: string,
  outputNode: AudioNode
): { workletNode: AudioWorkletNode; readyPromise: Promise<void> } {
  const workletNode = new AudioWorkletNode(rawContext, processorName, {
    outputChannelCount: [2],
    processorOptions: {
      sampleRate: rawContext.sampleRate
    }
  });

  const readyPromise = new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error(`${processorName} init timeout`)), 10000);

    const originalOnMessage = workletNode.port.onmessage;
    workletNode.port.onmessage = (event) => {
      if (event.data.type === 'ready') {
        clearTimeout(timeout);
        resolve();
      } else if (event.data.type === 'error') {
        clearTimeout(timeout);
        reject(new Error(event.data.message || `${processorName} init error`));
      }
      // Forward to any handler set later
      if (originalOnMessage) originalOnMessage.call(workletNode.port, event);
    };
  });

  // Send init message with WASM binary and preprocessed JS
  workletNode.port.postMessage({
    type: 'init',
    wasmBinary,
    jsCode,
    sampleRate: rawContext.sampleRate
  });

  // Connect to output
  workletNode.connect(outputNode);

  // CRITICAL: Connect through silent keepalive to destination to force process() calls
  try {
    connectKeepalive(workletNode, rawContext);
  } catch { /* keepalive failed */ }

  return { workletNode, readyPromise };
}
