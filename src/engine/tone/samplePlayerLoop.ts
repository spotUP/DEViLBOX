/**
 * The loop of a sample-backed Tone.Player, from the instrument's sample config.
 *
 * One place turns the config's loop (frames of the sample, at its own rate) into the
 * Player's loop (seconds of the decoded buffer): the Player built for a note and the
 * live update of a Player that is already sounding both come here, so a loop edit
 * and a fresh voice cannot disagree.
 */
import * as Tone from 'tone';
import type { SampleConfig } from '@typedefs/instrument';

/** The sample is a looping one: the Player plays it as a loop. */
export function sampleLoops(sample: SampleConfig | undefined): boolean {
  return sample?.loop === true;
}

/** Loop start / end in seconds of a buffer `duration` long (the config's frames at its sample rate, clamped inside the buffer). */
export function loopSeconds(sample: SampleConfig | undefined, duration: number): { loopStart: number; loopEnd: number } {
  const rate = sample?.sampleRate || 8363;
  const loopStart = Math.min((sample?.loopStart || 0) / rate, duration - 0.0001);
  let loopEnd = Math.min((sample?.loopEnd || 0) / rate, duration);
  if (loopEnd <= loopStart) loopEnd = duration;
  return { loopStart, loopEnd };
}

/** Put the sample's loop on a Player; a Player that is playing follows at once (Tone forwards the loop to its sources). */
export function applyLoopToPlayer(player: Tone.Player, sample: SampleConfig | undefined, duration: number): void {
  const loops = sampleLoops(sample);
  if (loops && duration > 0) {
    const { loopStart, loopEnd } = loopSeconds(sample, duration);
    player.loopStart = loopStart;
    player.loopEnd = loopEnd;
  }
  player.loop = loops;
}

/**
 * Stop a Player and leave its loop alone. stop() ends a looping source too. The engine caches
 * one Player per looping sample, so clearing `loop` here made every later note a one-shot
 * that went silent where the loop should wrap.
 */
export function stopPlayerKeepLoop(player: { readonly state: string; stop: (time?: number) => unknown }, time?: number): void {
  if (player.state === 'started') player.stop(time);
}

/**
 * Start a Player's note at `offset` seconds of the sample (default: its first frame). Tone starts a
 * looping Player at its loopStart when no offset is given, so a keyboard note skipped everything
 * before the loop start marker and the heard loop did not match the markers.
 */
export function startPlayerNote(player: { start: (time?: number, offset?: number) => unknown }, time?: number, offset = 0): void {
  player.start(time, offset);
}

/**
 * The instrument's sample is still decoding: a rebuilt Player / GrainPlayer / Sampler (any sample edit,
 * undo, preset change) loads its buffer asynchronously, so a key right after it finds nothing to play.
 */
export function sampleVoiceLoading(voice: unknown): boolean {
  if (voice instanceof Tone.Player || voice instanceof Tone.GrainPlayer) return !voice.buffer?.loaded;
  return voice instanceof Tone.Sampler && !voice.loaded;
}
