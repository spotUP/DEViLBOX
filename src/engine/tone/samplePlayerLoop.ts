/**
 * The loop of a sample-backed Tone.Player, from the instrument's sample config.
 *
 * One place turns the config's loop (frames of the sample, at its own rate) into the
 * Player's loop (seconds of the decoded buffer): the Player built for a note and the
 * live update of a Player that is already sounding both come here, so a loop edit
 * and a fresh voice cannot disagree.
 */
import type { EnvelopePoints } from '@typedefs/tracker';
import { TrackerEnvelope } from '../TrackerEnvelope';
import * as Tone from 'tone';
import type { InstrumentConfig, SampleConfig } from '@typedefs/instrument';
import { buildPingPongCycle } from '@/utils/audio/sampleLoopView';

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

/** Buffers this module unrolled for a ping-pong loop: a Player holding one is rebuilt, not patched, on a loop edit. */
const pingPongBuffers = new WeakSet<AudioBuffer>();

/** The Player plays an unrolled ping-pong buffer (its loop points are not the config's). */
export function playsPingPong(player: Tone.Player): boolean {
  const buf = player.buffer.get();
  return !!buf && pingPongBuffers.has(buf);
}

/**
 * Web Audio loops forward only: a ping-pong loop becomes source[0, loopEnd) followed by one ping-pong
 * period (buildPingPongCycle, the editor preview's builder), looped forward, so the note reverses the
 * first time it reaches the loop end. Null when the loop is too short to reverse.
 */
function unrollPingPong(source: AudioBuffer, loopStart: number, loopEnd: number): { buffer: AudioBuffer; loopStart: number; loopEnd: number } | null {
  const rate = source.sampleRate;
  const start = Math.round(loopStart * rate);
  const end = Math.min(source.length, Math.round(loopEnd * rate));
  if (end - start < 2) return null;
  const length = end + 2 * (end - start) - 2;
  const buffer = new AudioBuffer({ numberOfChannels: source.numberOfChannels, length, sampleRate: rate });
  for (let ch = 0; ch < source.numberOfChannels; ch++) {
    const src = source.getChannelData(ch);
    const out = new Float32Array(length);
    out.set(src.subarray(0, end));
    out.set(buildPingPongCycle(src, start, end), end);
    buffer.copyToChannel(out, ch);
  }
  pingPongBuffers.add(buffer);
  return { buffer, loopStart: end / rate, loopEnd: length / rate };
}

/**
 * Put the sample's loop on a Player whose buffer is the decoded `source`; a Player that is playing follows
 * at once (Tone forwards the loop to its sources). A ping-pong loop swaps in the unrolled buffer.
 */
export function applyLoopToPlayer(player: Tone.Player, sample: SampleConfig | undefined, source: AudioBuffer): void {
  const loops = sampleLoops(sample);
  if (loops && source.duration > 0) {
    const { loopStart, loopEnd } = loopSeconds(sample, source.duration);
    const unrolled = sample?.loopType === 'pingpong' ? unrollPingPong(source, loopStart, loopEnd) : null;
    if (unrolled) player.buffer.set(unrolled.buffer);
    player.loopStart = unrolled?.loopStart ?? loopStart;
    player.loopEnd = unrolled?.loopEnd ?? loopEnd;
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

type SampleNoteConfig = Pick<InstrumentConfig, 'volume' | 'envelope' | 'metadata'>;

/** Below this a volume is silence, as everywhere else in the app. */
const SILENT_DB = -60;

/**
 * How far (dB) the user moved a sample instrument from the volume it loaded with.
 * An untouched instrument has no trim, so its notes keep the level the format gives
 * them. At most 12 dB: an Amiga sample stored at volume 0 loads at -60.
 */
export function volumeTrimDb(volume: number, loaded: number | undefined): number {
  if (loaded === undefined) return 0;
  if (volume <= SILENT_DB && loaded > SILENT_DB) return -Infinity;
  return Math.min(volume - loaded, 12);
}

/** The fades (seconds) the user set on a sample instrument; null while they are untouched. */
export function sampleFades(config: Pick<InstrumentConfig, 'envelope' | 'metadata'>): { attack: number; release: number } | null {
  if (!config.metadata?.keyEnvelope || !config.envelope) return null;
  return { attack: config.envelope.attack / 1000, release: config.envelope.release / 1000 };
}

const _playedNotes = new WeakMap<object, { velocityDb: number; loaded: number }>();

/** Set level and fades of a sample player before its note starts. */
export function setSampleNote(player: Tone.Player | Tone.GrainPlayer, config: SampleNoteConfig, velocity: number): void {
  const velocityDb = velocity > 0 ? Tone.gainToDb(velocity) : -Infinity;
  const loaded = config.metadata?.loadedVolume;
  player.volume.value = velocityDb + volumeTrimDb(config.volume, loaded);
  _playedNotes.set(player, { velocityDb, loaded: loaded ?? config.volume });
  if ('fadeIn' in player) {
    const fades = sampleFades(config);
    player.fadeIn = fades?.attack ?? 0;
    player.fadeOut = fades?.release ?? 0;
  }
}

/** An envelope tick at tempo 125, the tempo FastTracker 2 plays a key at when no song sets another. */
const KEY_ENVELOPE_TICK_SECONDS = 0.02;
const KEY_ENVELOPE_TICKS = 500;

/**
 * Run the instrument's volume envelope over a key's note; call it after setSampleNote, whose next call clears the ramps.
 * shortcut: ends after 10 seconds and a released key stops at once (no release part); a song plays the whole envelope.
 */
export function playKeyEnvelope(player: Tone.Player, points: EnvelopePoints | undefined, time: number): void {
  if (!points?.enabled || points.points.length === 0) return;
  const env = new TrackerEnvelope(points);
  const level = Tone.dbToGain(player.volume.value);
  let last = -1;
  for (let i = 0; i < KEY_ENVELOPE_TICKS && !env.isFinished(); i++) {
    const gain = level * env.tickNext() / 64;
    const at = time + i * KEY_ENVELOPE_TICK_SECONDS;
    if (i === 0) player.volume.setValueAtTime(Tone.gainToDb(gain), at);
    else if (gain !== last) player.volume.linearRampToValueAtTime(Tone.gainToDb(gain), at);
    // A flat stretch needs its end marked, or the next ramp would start from the last change.
    else player.volume.setValueAtTime(Tone.gainToDb(gain), at);
    last = gain;
  }
}

/** The level of a player's note after its instrument moved to `volumeDb`; null for anything else. */
export function movedNoteLevel(player: object, volumeDb: number): number | null {
  const note = _playedNotes.get(player);
  return note ? note.velocityDb + volumeTrimDb(volumeDb, note.loaded) : null;
}
