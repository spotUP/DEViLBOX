/**
 * The workers that render drum hits, shared by every machine and instrument. They start with the first job and end when
 * nothing was asked of them for a while.
 */
import type { HitJob, RenderedHit } from './plan';
import type { HitAnswer, HitRequest } from './hits.worker';

export interface EngineFiles { js: string; wasm: ArrayBuffer }
/** The ROMs the hits are made of, by their index; a new set is a new object */
export type HitRoms = ReadonlyArray<readonly [number, Uint8Array]>;
/** `wanted` is asked when the job's turn comes: false drops it (the control moved on, the instrument is gone) */
export interface PoolJob { machine: string; files: EngineFiles; rate: number; roms?: HitRoms; job: HitJob; wanted: () => boolean; done: (hit: RenderedHit | null) => void }
export type RenderPool = (job: PoolJob, urgent: boolean) => void;

const IDLE_MS = 30_000;
const size = (): number => Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 2) - 1));

interface Hand { worker: Worker; machines: Map<string, HitRoms | undefined>; busy: PoolJob | null }

const hands: Hand[] = [];
const first: PoolJob[] = [];
const later: PoolJob[] = [];
let ids = 0;
let idle: ReturnType<typeof setTimeout> | undefined;

function hire(): Hand {
  const worker = new Worker(new URL('./hits.worker.ts', import.meta.url), { type: 'module' });
  const hand: Hand = { worker, machines: new Map(), busy: null };
  const finish = (hit: RenderedHit | null) => {
    const job = hand.busy;
    hand.busy = null;
    job?.done(hit);
    next();
  };
  worker.onmessage = ({ data }: MessageEvent<HitAnswer>) => {
    if (data.error) console.error('[DrumHits] a hit did not render:', data.error);
    finish(data.samples && data.gains ? { samples: data.samples, gains: data.gains, loudness: data.loudness ?? 0 } : null);
  };
  worker.onerror = (event) => {
    console.error('[DrumHits] worker failed:', event.message);
    worker.terminate();
    hands.splice(hands.indexOf(hand), 1);
    finish(null);
  };
  hands.push(hand);
  return hand;
}

function next(): void {
  clearTimeout(idle);
  for (;;) {
    const queue = first.length > 0 ? first : later;
    if (queue.length === 0) break;
    const hand = hands.find((h) => !h.busy) ?? (hands.length < size() ? hire() : null);
    if (!hand) return;
    const job = queue.shift()!;
    if (!job.wanted()) { job.done(null); continue; }
    const engine = `${job.machine}@${job.rate}`;
    const files = hand.machines.has(engine) ? undefined : job.files;
    const roms = job.roms === hand.machines.get(engine) ? undefined : job.roms;
    hand.machines.set(engine, job.roms);
    hand.busy = job;
    hand.worker.postMessage({ id: ids++, machine: engine, files, rate: job.rate, roms, job: job.job } satisfies HitRequest);
  }
  if (hands.every((h) => !h.busy)) {
    idle = setTimeout(() => {
      for (const hand of hands.splice(0)) hand.worker.terminate();
    }, IDLE_MS);
  }
}

export const renderInPool: RenderPool = (job, urgent) => {
  (urgent ? first : later).push(job);
  next();
};
