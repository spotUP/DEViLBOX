/**
 * The metronome during playback: a click on each beat row, at the audio time of that row, through the same synth
 * as the count-in. The tracker's replayer calls it for every row it starts (`onRowAudio`), whichever engine plays.
 */
import { getToneEngine } from './ToneEngine';
import { useTransportStore } from '@/stores/useTransportStore';
import { TICKS_PER_QUARTER } from '@/lib/dub/musicalClock';

let last = { row: -1, time: -1 };

/** Click when `row` of the pattern starts a beat. `time` is in audio context seconds. */
export function clickOnBeat(row: number, time: number): void {
  const { metronomeEnabled, metronomeVolume, speed, bpm, timeSignature } = useTransportStore.getState();
  if (!metronomeEnabled) return;
  // Whole ticks, not rows: at speed 5 or 7 a beat falls inside a row, and the first row after it clicks.
  const tick = row * speed;
  if (tick % TICKS_PER_QUARTER >= speed) return;
  // A seek and an engine's first report can name the same row twice; a second click would flam. The synth has one
  // voice and refuses a start before its last one, which a seek back over an already scheduled click would ask for.
  const since = time - last.time;
  if (since > -0.5 && since < (row === last.row ? 30 / bpm : 0.03)) return;
  last = { row, time };
  const beat = Math.floor(tick / TICKS_PER_QUARTER);
  const engine = getToneEngine();
  engine.setMetronomeEnabled(true);
  engine.setMetronomeVolume(metronomeVolume);
  engine.triggerMetronomeClick(time, beat % timeSignature[0] === 0);
}
