/** Starts the measuring worker (public/virus-check/worker.js) for one ROM. The ROM is handed to the worker and nowhere else. */

export type Phase = 'loading' | 'starting' | 'settling' | 'measuring';
const PHASES: Phase[] = ['loading', 'starting', 'settling', 'measuring'];

export interface Progress {
  phase: Phase;
  /** seconds of sound measured so far */
  sound: number;
  instructions: number;
}

export interface Outcome {
  stats: number[];
  measureMs: number;
  totalMs: number;
}

export interface Run {
  /** Resolves with the counts, rejects with the reason as an Error */
  done: Promise<Outcome>;
  /** Ends the worker at once; `done` then never settles */
  stop: () => void;
}

export const SECONDS = 5;

/** Raise it with every change of the files in public/virus-check: they have no hash in their names */
const PROGRAM_VERSION = 2;

export function runCheck(
  rom: Uint8Array,
  model: number,
  onProgress: (p: Progress) => void,
  makeWorker: () => Worker = () => new Worker(`${import.meta.env.BASE_URL}virus-check/worker.js?v=${PROGRAM_VERSION}`),
  seconds = SECONDS,
): Run {
  const worker = makeWorker();
  const done = new Promise<Outcome>((resolve, reject) => {
    worker.onmessage = (e: MessageEvent) => {
      const m = e.data;
      if (m.type === 'progress') {
        onProgress({ phase: PHASES[m.phase] ?? 'measuring', sound: m.sound, instructions: m.instructions });
        return;
      }
      worker.terminate();
      if (m.type === 'done') resolve({ stats: m.stats, measureMs: m.measureMs, totalMs: m.totalMs });
      else reject(new Error(m.message));
    };
    worker.onerror = (e: ErrorEvent) => {
      worker.terminate();
      reject(new Error(`The measuring program could not start: ${e.message || 'the browser gave no reason'}.`));
    };
  });
  worker.postMessage({ rom, model, seconds });
  return { done, stop: () => worker.terminate() };
}
