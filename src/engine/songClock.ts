/** Where the song is in its bar, told at every row the replayer starts: for instruments that keep their own loops on the song's beat. */
import { useTransportStore } from '@/stores/useTransportStore';
import { TICKS_PER_QUARTER } from '@/lib/dub/musicalClock';

/** `beat` is the place in the bar, `time` its audio context seconds. `sure`: the row begins a beat; swing may have moved any other row. */
export interface SongRow { time: number; beat: number; sure: boolean; bpm: number; beatsPerBar: number }

const listeners = new Set<(row: SongRow) => void>();
let last = { row: -2, ticks: 0 };

export function onSongRow(listener: (row: SongRow) => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** A pattern starts a bar. Ticks are counted row by row, so a change of speed inside a pattern does not move the beat. */
export function songRow(row: number, time: number): void {
  const { speed, bpm, timeSignature } = useTransportStore.getState(), beatsPerBar = timeSignature[0];
  const ticks = row === last.row + 1 && row > 0 ? last.ticks + speed : row === last.row ? last.ticks : row * speed;
  last = { row, ticks };
  const at: SongRow = { time, beat: (ticks / TICKS_PER_QUARTER) % beatsPerBar, sure: ticks % TICKS_PER_QUARTER === 0, bpm, beatsPerBar };
  listeners.forEach((listener) => listener(at));
}
