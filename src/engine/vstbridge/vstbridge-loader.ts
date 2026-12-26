/**
 * vstbridge-loader.ts - WASM loading utilities for VSTBridge synths
 *
 * Reuses patterns from mame-wasm-loader.ts:
 *  - preprocessEmscriptenJS() for AudioWorklet compatibility
 *  - Module cache per synth ID (no duplicate fetches)
 *  - Worklet dedup (register VSTBridge.worklet.js once per AudioContext)
 *  - Keepalive node to force process() calls
 */

import { preprocessEmscriptenJS } from '../mame/mame-wasm-loader';
import { addWorkletModuleOnce, fetchFile, loadOnce } from '@engine/audio/loadOnce';
import type { VSTBridgeDescriptor } from './synth-registry';
import { connectKeepalive } from '@engine/audio/workletKeepalive';

// Cache fetched WASM+JS per synth ID so multiple instances share one fetch
const moduleCache = new Map<string, Promise<{ wasmBinary: ArrayBuffer; jsCode: string }>>();

/**
 * Ensure the VSTBridge worklet module is registered in the AudioContext,
 * then fetch and preprocess the WASM binary + Emscripten JS glue for the
 * given synth descriptor.
 *
 * Results are cached so multiple instances of the same synth don't re-fetch.
 */
export async function ensureVSTBridgeLoaded(
  context: AudioContext,
  descriptor: VSTBridgeDescriptor
): Promise<{ wasmBinary: ArrayBuffer; jsCode: string }> {
  const baseUrl = import.meta.env.BASE_URL || '/';

  // Register the VSTBridge worklet processor (once per AudioContext)
  await addWorkletModuleOnce(context, `${baseUrl}vstbridge/VSTBridge.worklet.js`);

  // Fetch WASM + JS for this synth (cached across instances)
  return loadOnce(moduleCache, descriptor.id, async () => {
    const dir = `${baseUrl}${descriptor.wasmDir}/`;
    const [wasmBinary, jsCodeRaw] = await Promise.all([
      fetchFile(`${dir}${descriptor.wasmFile}.wasm`).then((r) => r.arrayBuffer()),
      fetchFile(`${dir}${descriptor.wasmFile}.js`).then((r) => r.text()),
    ]);
    return { wasmBinary, jsCode: preprocessEmscriptenJS(jsCodeRaw, dir) };
  });
}

/**
 * Create an AudioWorkletNode for a VSTBridge synth, send it the WASM
 * binary + JS code, connect keepalive, and return a ready promise.
 */
export function createVSTBridgeNode(
  rawContext: AudioContext,
  descriptor: VSTBridgeDescriptor,
  wasmBinary: ArrayBuffer,
  jsCode: string,
  outputNode: AudioNode
): { workletNode: AudioWorkletNode; readyPromise: Promise<void> } {
  const workletNode = new AudioWorkletNode(rawContext, 'vstbridge-processor', {
    outputChannelCount: [2],
    processorOptions: {
      sampleRate: rawContext.sampleRate,
      synthClassName: descriptor.synthClassName,
      moduleFactoryName: descriptor.moduleFactoryName,
      bend: descriptor.bend,
    },
  });

  const readyPromise = new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(
      () => reject(new Error('Its audio engine did not start within 10 seconds.')),
      10000
    );

    const originalOnMessage = workletNode.port.onmessage;
    workletNode.port.onmessage = (event) => {
      if (event.data.type === 'ready') {
        clearTimeout(timeout);
        resolve();
      } else if (event.data.type === 'error') {
        clearTimeout(timeout);
        reject(new Error(event.data.error || `VSTBridge ${descriptor.id} init error`));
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
    sampleRate: rawContext.sampleRate,
  });

  // Connect to output
  workletNode.connect(outputNode);

  // CRITICAL: Connect through silent keepalive to destination to force process() calls
  try {
    connectKeepalive(workletNode, rawContext);
  } catch {
    /* keepalive failed */
  }

  return { workletNode, readyPromise };
}
