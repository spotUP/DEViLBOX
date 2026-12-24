/**
 * Load once, forget a failure: concurrent callers share one load, a finished load is kept, and a load that
 * failed (a network hiccup) is dropped, so the next caller loads again instead of getting the old error.
 */

interface LoadMap<K> {
  get(key: K): Promise<void> | undefined;
  set(key: K, load: Promise<void>): unknown;
  delete(key: K): boolean;
}

export function loadOnce<K>(loads: LoadMap<K>, key: K, load: () => Promise<void>): Promise<void> {
  const known = loads.get(key);
  if (known) return known;
  const started = load();
  loads.set(key, started);
  started.catch(() => { loads.delete(key); });
  return started;
}

/** fetch() resolves on a 404 or 500 too; for an engine file that is a failed load, not a file. */
export async function fetchFile(url: string): Promise<Response> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} did not load (HTTP ${response.status})`);
  return response;
}

/**
 * Register a worklet module. A failed load is tried once more under a new address, because the worklet scope
 * remembers a failed address; a processor that is already registered counts as loaded.
 * Same rule as addWorkletModule in wasm/WASMSingletonBase.ts.
 */
export async function addWorkletModule(context: BaseAudioContext, url: string): Promise<void> {
  const add = async (address: string): Promise<void> => {
    try {
      await context.audioWorklet.addModule(address);
    } catch (err) {
      const { name, message } = err as Error;
      if (name !== 'NotSupportedError' && !/already registered/i.test(message)) throw err;
    }
  };
  try {
    await add(url);
  } catch (err) {
    console.warn(`[Worklet] ${url} did not load, trying again:`, err);
    await add(`${url}${url.includes('?') ? '&' : '?'}retry=${Date.now()}`);
  }
}

const workletModules = new WeakMap<BaseAudioContext, Map<string, Promise<void>>>();

/** addWorkletModule, once per context and address. */
export function addWorkletModuleOnce(context: BaseAudioContext, url: string): Promise<void> {
  let modules = workletModules.get(context);
  if (!modules) workletModules.set(context, modules = new Map());
  return loadOnce(modules, url, () => addWorkletModule(context, url));
}
