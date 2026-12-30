/**
 * The first strikes of a slow machine at its default settings, rendered once by tools/render-lemus-hits.ts and shipped, so that a
 * new kit plays at once. public/lemus/hits/<machine>-<rate>.flac holds them one after the other (16 bits, each at full level),
 * the .json beside it says which strike is where.
 *
 * A strike is used for exactly the job it was rendered from and the wasm that rendered it. Anything else (a moved control, a
 * rebuilt engine, another sample rate, a file that is missing or broken) gives null, and the hit is rendered as always.
 */
import { fetchFile } from '@engine/audio/loadOnce';
import type { HitJob, HitPlan, RenderedHit } from './plan';
import type { LemusMachine } from '../machine';

export interface ShippedStrike { job: string; at: number; length: number; scale: number; gains: number[]; loudness: number }
/** `engine` and `sound`: the marks of the wasm and of the .flac file */
export interface ShippedIndex { engine: string; sound: string; rate: number; length: number; strikes: ShippedStrike[] }

/** FNV-1a over a file */
export function fileMark(file: ArrayBuffer): string {
  let hash = 0x811c9dc5;
  for (const byte of new Uint8Array(file)) hash = Math.imul(hash ^ byte, 0x01000193);
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export const jobMark = ({ values, notes, bits, velocity, seconds, stereo }: HitJob): string => JSON.stringify([values, notes, bits, velocity, seconds, !!stereo]);

/** What is shipped: the strikes a song waits for, at the defaults. Never one made of a user's ROM. */
export function shippedJobs(machine: LemusMachine, plan: HitPlan): HitJob[] {
  const values = machine.params.map((p) => p.def);
  return plan.hits.filter((hit) => hit.rom === undefined).flatMap((hit) => [...plan.velocities.entries()]
    .filter(([layer]) => plan.first?.includes(layer) ?? true)
    .map(([, velocity]) => ({ values, notes: hit.notes, bits: hit.bits, velocity, seconds: hit.seconds, stereo: plan.stereo })));
}

/** The rates that audio devices run at; at any other the hits are rendered */
export const SHIPPED_RATES: readonly number[] = [44100, 48000];

interface Pack { index: ShippedIndex; samples: Float32Array }
export type Shipped = (machine: string, wasm: ArrayBuffer, rate: number, job: HitJob) => Promise<RenderedHit | null>;

/** Decoded files are let go this long after their last use: a kit keeps its own copies */
const KEEP_MS = 30_000;
const PATIENCE_MS = 10_000;
const packs = new Map<string, { pack: Promise<Pack | null>; mark: string; end?: ReturnType<typeof setTimeout> }>();

async function open(machine: string, mark: string, rate: number): Promise<Pack | null> {
  const base = `${import.meta.env.BASE_URL || '/'}lemus/hits/${machine}-${rate}`;
  try {
    // A server that hangs must not hold the song: after this the hits are rendered
    const signal = AbortSignal.timeout(PATIENCE_MS);
    const index = await (await fetchFile(`${base}.json`, { signal })).json() as ShippedIndex;
    if (index.engine !== mark || index.rate !== rate) return null;
    const file = await (await fetchFile(`${base}.flac`, { signal })).arrayBuffer();
    // The browser may still hold the other half of an older pair
    if (fileMark(file) !== index.sound) throw new Error(`${base}.flac is not the one of its index`);
    const { FLACDecoder, FLACDecoderWebWorker } = await import('@wasm-audio-decoders/flac');
    const decoder = typeof Worker === 'undefined' ? new FLACDecoder() : new FLACDecoderWebWorker();
    try {
      await decoder.ready;
      const { channelData } = await decoder.decodeFile(new Uint8Array(file));
      if (channelData[0]?.length !== index.length) throw new Error(`${base}.flac does not decode`);
      return { index, samples: channelData[0] };
    } finally { void decoder.free(); }
  } catch (error) {
    console.warn('[DrumHits] no shipped hits, they are rendered:', error);
    return null;
  }
}

export const shippedHit: Shipped = async (machine, wasm, rate, job) => {
  if (!SHIPPED_RATES.includes(rate)) return null;
  const key = `${machine}@${rate}`;
  let entry = packs.get(key);
  if (!entry) {
    const mark = fileMark(wasm);
    packs.set(key, entry = { mark, pack: open(machine, mark, rate) });
  }
  const mine = entry;
  clearTimeout(mine.end);
  mine.end = setTimeout(() => { if (packs.get(key) === mine) packs.delete(key); }, KEEP_MS);
  const pack = await mine.pack, mark = jobMark(job);
  const strike = pack?.index.strikes.find((s) => s.job === mark);
  if (!pack || !strike) return null;
  // The kit gives its samples away to the audio thread: a copy each
  const samples = new Float32Array(strike.length);
  for (let i = 0; i < strike.length; i++) samples[i] = pack.samples[strike.at + i] * strike.scale;
  return { samples, gains: [...strike.gains], loudness: strike.loudness };
};
