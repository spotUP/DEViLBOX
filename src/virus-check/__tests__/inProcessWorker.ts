/**
 * The real worker file and the real WebAssembly module, run inside the test: Node has no importScripts worker.
 * What the page posts goes to the worker's onmessage, what the worker posts comes back to the page's.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const dir = resolve(__dirname, '../../../public/virus-check');
const wasmBinary = readFileSync(resolve(dir, 'VirusCheck.wasm'));
const engineSource = readFileSync(resolve(dir, 'VirusCheck.js'), 'utf8');
const workerSource = readFileSync(resolve(dir, 'worker.js'), 'utf8');

export interface WorkerLike {
  onmessage: ((e: MessageEvent) => void) | null;
  onerror: ((e: ErrorEvent) => void) | null;
  postMessage: (message: unknown) => void;
  terminate: () => void;
  terminated: boolean;
}

export function inProcessWorker(): WorkerLike {
  const self: { onmessage: ((e: { data: unknown }) => Promise<void>) | null; postMessage: (m: unknown) => void } = {
    onmessage: null,
    postMessage: (m) => { if (!page.terminated) page.onmessage?.({ data: m } as MessageEvent); },
  };
  const factory = new Function(`${engineSource}\nreturn createVirusCheck;`)() as (o: object) => Promise<unknown>;
  const scope = { createVirusCheck: (o: object) => factory({ ...o, wasmBinary }) };
  new Function('self', 'importScripts', 'createVirusCheck', workerSource)(self, () => undefined, scope.createVirusCheck);
  const page: WorkerLike = {
    onmessage: null,
    onerror: null,
    terminated: false,
    postMessage: (message) => { void self.onmessage?.({ data: message }); },
    terminate: () => { page.terminated = true; },
  };
  return page;
}
