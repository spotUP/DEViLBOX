/** A fresh main-thread GTUltra wasm instance (not the worklet engine): the GT packer and the SID-to-.sng converter. */
export interface GTUltraModule {
  cwrap: (n: string, r: string | null, a: string[]) => (...a: number[]) => number;
  _malloc: (n: number) => number;
  _free: (p: number) => void;
  /** The live heap, read per call (memory can grow). */
  heap: () => Uint8Array;
}

let override: (() => Promise<GTUltraModule>) | null = null;
/** Tests (node, no fetch): load the bundle another way. */
export function setGTUltraModuleLoader(load: () => Promise<GTUltraModule>): void { override = load; }

export async function loadGTUltraModule(): Promise<GTUltraModule> {
  if (override) return override();
  const base = import.meta.env.BASE_URL || '/';
  const [jsText, wasmBinary] = await Promise.all([
    fetch(`${base}gtultra/GTUltra.js`).then((r) => r.text()),
    fetch(`${base}gtultra/GTUltra.wasm`).then((r) => r.arrayBuffer()),
  ]);
  const factory = new Function(`${jsText}; return createGTUltra;`)() as (o: object) => Promise<Omit<GTUltraModule, 'heap'> & { HEAPU8: Uint8Array }>;
  const w = await factory({ wasmBinary, print: () => {}, printErr: () => {} });
  return Object.assign(w, { heap: () => w.HEAPU8 });
}
