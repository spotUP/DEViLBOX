/**
 * Load once, forget a failure: concurrent callers share one load, a finished load is kept, and a load that
 * failed (a network hiccup) is dropped, so the next caller loads again instead of getting the old error.
 */

interface LoadMap<K, T> {
  get(key: K): Promise<T> | undefined;
  set(key: K, load: Promise<T>): unknown;
  delete(key: K): boolean;
}

export function loadOnce<K, T>(loads: LoadMap<K, T>, key: K, load: () => Promise<T>): Promise<T> {
  const known = loads.get(key);
  if (known) return known;
  const started = load();
  loads.set(key, started);
  started.catch(() => { loads.delete(key); });
  return started;
}

/** loadOnce for a module that holds one load: `const mod = singleLoad<Engine>()`, then `mod(() => ...)`. */
export function singleLoad<T>(): (load: () => Promise<T>) => Promise<T> {
  const loads = new Map<0, Promise<T>>();
  return (load) => loadOnce(loads, 0, load);
}

/** fetch() resolves on a 404 or 500 too; for an engine file that is a failed load, not a file. */
export async function fetchFile(url: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(url, init);
  if (!response.ok) throw new Error(`${url} did not load (HTTP ${response.status})`);
  return response;
}

/** import() of a file in public/. Tried once more under a new address: a browser may remember a failed module address. */
export async function importFile<M>(url: string): Promise<M> {
  try {
    return await (import(/* @vite-ignore */ url) as Promise<M>);
  } catch (err) {
    console.warn(`[Module] ${url} did not load, trying again:`, err);
    return import(/* @vite-ignore */ `${url}?retry=${Date.now()}`) as Promise<M>;
  }
}

/**
 * Register a worklet module. A failed load is tried once more under a new address, because the worklet scope
 * remembers a failed address; a processor that is already registered counts as loaded. A second failure goes to the
 * caller, which must not swallow it. The one place that calls addModule (gate: everyWorkletLoadIsRetried.test.ts).
 */
export async function addWorkletModule(context: { audioWorklet: Pick<AudioWorklet, 'addModule'> }, url: string): Promise<void> {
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
    if (url.startsWith('blob:')) throw err; // no network in between, and an address of its own takes no query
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
