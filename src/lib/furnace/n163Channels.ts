import type { FurnaceN163Config } from '@/types/instrument/furnace';

/** Furnace's own places for the eight channels (engine/instrument.h); a length of 0 would play no wave. */
const POSITIONS = [0, 32, 64, 96, 0, 32, 64, 96];
const LENGTHS = Array<number>(8).fill(32);

/** Wave position and length of each of the eight N163 channels, with Furnace's defaults where the instrument has none. */
export function n163ChannelWaves(n163: Pick<FurnaceN163Config, 'chPos' | 'chLen'>): { chPos: number[]; chLen: number[] } {
  return { chPos: POSITIONS.map((v, i) => n163.chPos?.[i] ?? v), chLen: LENGTHS.map((v, i) => n163.chLen?.[i] ?? v) };
}
