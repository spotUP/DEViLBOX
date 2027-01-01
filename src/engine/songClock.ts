/** Where the song is in its bar, told at every row the replayer starts: for instruments that keep their own loops on the song's beat. */
import { useTransportStore } from '@/stores/useTransportStore';
import { TICKS_PER_QUARTER } from '@/lib/dub/musicalClock';

/** `beat` is the place in the bar, `time` its audio context seconds. `sure`: the row begins a beat; swing may have moved any other row.
 * `bpm` is the tempo the beats really have: a song that alternates its speed (12 and 7 ticks a row) has shorter beats than its BPM says. */
export interface SongRow { time: number; beat: number; sure: boolean; bpm: number; beatsPerBar: number }

const listeners = new Set<(row: SongRow) => void>();
let last = { row: -2, ticks: 0 };
/** The last row that began a beat, and the ticks counted since. `real`: the ticks a beat takes by the clock, `seen`: those of the newest beat. */
const beat = { time: NaN, since: 0, real: TICKS_PER_QUARTER, seen: TICKS_PER_QUARTER };

/** Row times come a few milliseconds early or late, so a beat is measured in whole ticks, and a new length counts when two beats in a row have it. */
function measureBeat(time: number, bpm: number): void {
  const ticks = Math.round((time - beat.time) / (2.5 / bpm));
  if (beat.since === TICKS_PER_QUARTER && ticks >= TICKS_PER_QUARTER / 4 && ticks <= TICKS_PER_QUARTER * 4) {
    if (ticks === beat.seen) {
      beat.real = ticks;
      // Only a measured beat goes to the effects: a jump in the song must not move an echo.
      if (ticks !== useTransportStore.getState().beatTicks) useTransportStore.setState({ beatTicks: ticks });
    }
    beat.seen = ticks;
  } else if (beat.since > 0) beat.real = beat.seen = TICKS_PER_QUARTER; // a jump, or Play after Stop: maybe another song
  beat.time = time;
  beat.since = 0;
}

/** The tempo the beats of the song really have, for effects that follow it. */
export const songBeatBpm = (bpm: number, beatTicks = useTransportStore.getState().beatTicks): number => (bpm * TICKS_PER_QUARTER) / beatTicks;

/**
 * Tells the tempo of the song's beats now and at every change of it (the BPM, or the ticks a beat takes). The one way
 * a synth with tempo-synced parts of its own (LFO, arpeggiator, step sequencer, delay) learns the tempo; effects get
 * the same number through ToneEngine.updateBpmSyncedEffects. The returned function ends it.
 */
export function followSongTempo(tell: (bpm: number) => void): () => void {
  const { bpm, beatTicks } = useTransportStore.getState();
  tell(songBeatBpm(bpm, beatTicks));
  return useTransportStore.subscribe((state, prev) => {
    if (state.bpm !== prev.bpm || state.beatTicks !== prev.beatTicks) tell(songBeatBpm(state.bpm, state.beatTicks));
  });
}

export function onSongRow(listener: (row: SongRow) => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** A pattern starts a bar. Ticks are counted row by row, so a change of speed inside a pattern does not move the beat. */
export function songRow(row: number, time: number): void {
  const { speed, bpm, timeSignature } = useTransportStore.getState(), beatsPerBar = timeSignature[0];
  const ticks = row === last.row + 1 && row > 0 ? last.ticks + speed : row === last.row ? last.ticks : row * speed;
  if (row !== last.row) beat.since += row === last.row + 1 || row === 0 ? speed : NaN; // row 0 also follows the end of a pattern
  last = { row, ticks };
  const sure = ticks % TICKS_PER_QUARTER === 0;
  if (sure) measureBeat(time, bpm);
  const at: SongRow = { time, beat: (ticks / TICKS_PER_QUARTER) % beatsPerBar, sure, bpm: (bpm * TICKS_PER_QUARTER) / beat.real, beatsPerBar };
  listeners.forEach((listener) => listener(at));
}
