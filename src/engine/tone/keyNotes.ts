/**
 * The keys that sound on tracker samples: each one runs its instrument's envelopes, fadeout and auto-vibrato
 * (keyNoteLaws) tick by tick at the song's tempo, on gains of its own between the sample and the voice's output.
 *
 * The ticks are written a little ahead on the audio clock by the audio context's own ticker, so nothing depends on
 * the frame rate. A key-up or an edit goes back to the state before the first tick it can still reach. The ticker is
 * let go with the sound: at its end, at Stop and when the voice is rebuilt.
 */
import * as Tone from 'tone';
import type { InstrumentConfig } from '@typedefs/instrument';
import { getInstrumentStoreRefOrNull } from '@/stores/storeAccess';
import {
  editKeyNote, envelopeRanOut, keyNoteLaws, keyOffNote, panGains, releaseEnds, startKeyNote, tickKeyNote, type KeyNoteLaws, type KeyNoteState,
} from './keyNoteLaws';

/** How far ahead of the clock ticks are written. */
const AHEAD_SECONDS = 0.3;
/** FastTracker 2's volume ramp where a sound starts or ends (Sndmix.cpp ProcessRamping). */
const RAMP_SECONDS = 0.005;
/** Clears a tick's own events but not the ramp that ends on it. */
const JUST_AFTER = 1e-5;
/** A linear period step is a 64th of a semitone. */
const LINEAR_STEPS_PER_OCTAVE = 768;
/** The period of 1 Hz in FastTracker 2's Amiga table (CSoundFile::GetFreqFromPeriod). */
const XM_AMIGA_CLOCK = 8363 * 1712;

type KeyConfig = Pick<InstrumentConfig, 'metadata' | 'pan' | 'sample'>;
export type KeyVoice = Tone.Player | Tone.Sampler;

interface Written { at: number; state: KeyNoteState; gains: [number, number]; factor: number }

const tickSeconds = (): number => 2.5 / (Tone.getTransport().bpm.value || 125);

class KeyNote {
  private laws: KeyNoteLaws;
  private state: KeyNoteState;
  private gains: [number, number] = [1, 1];
  private factor = 1;
  private nextAt: number;
  private written: Written[] = [];
  private releaseAt = Infinity;
  private ending = false;
  private readonly rate: number;
  private readonly input: GainNode;
  private readonly split: ChannelSplitterNode;
  private readonly sides: [GainNode, GainNode];
  private readonly merge: ChannelMergerNode;
  private readonly onTick = (): void => this.pump();

  readonly voice: KeyVoice;
  readonly note: string;
  private readonly source: Tone.ToneBufferSource;
  private readonly start: number;
  private config: KeyConfig;
  /** Set while the store holds the instrument this key plays: an edit there reaches the held note. */
  private readonly storeId: number | null;
  private readonly linear: boolean;

  constructor(voice: KeyVoice, source: Tone.ToneBufferSource, note: string, instrumentId: number, config: KeyConfig, start: number, linear: boolean) {
    this.voice = voice;
    this.source = source;
    this.note = note;
    this.start = start;
    this.config = config;
    this.linear = linear;
    this.laws = keyNoteLaws(config);
    this.state = startKeyNote(this.laws);
    this.nextAt = start;
    this.rate = source.playbackRate.value;
    const inStore = storedInstrument(instrumentId);
    this.storeId = inStore && sameSettings(inStore, config) ? instrumentId : null;

    const ctx = voice.context;
    this.input = ctx.createGain();
    this.input.channelCount = 2; // a mono sample sounds on both sides
    this.input.channelCountMode = 'explicit';
    this.split = ctx.createChannelSplitter(2);
    this.sides = [ctx.createGain(), ctx.createGain()];
    this.merge = ctx.createChannelMerger(2);
    source.disconnect();
    Tone.connect(source, this.input);
    this.input.connect(this.split);
    this.sides.forEach((side, i) => { this.split.connect(side, i); side.connect(this.merge, 0, i); });
    Tone.connect(this.merge, voice.output);

    // Tone ends an unlooped sample after its length at the start speed; vibrato can make it last a little longer.
    if (this.laws.vibrato && !source.loop && source.buffer.duration > 0 && !(voice instanceof Tone.Player && Number(voice.fadeOut) > 0)) {
      source.stop(start + source.buffer.duration / (this.rate * this.pitchFactor(this.laws.vibrato.depth)));
    }
    live.add(this);
    ctx.on('tick', this.onTick);
    this.pump();
  }

  get held(): boolean { return this.releaseAt === Infinity; }

  /** Key-up. False: nothing in the instrument shapes the end of this note, or it would sound for ever, so the caller stops it. */
  release(at: number): boolean {
    if (!this.laws.volume && !(this.laws.it && this.laws.fadeStep > 0)) return false;
    if (this.source.loop && releaseEnds(this.laws) === 'never') return false;
    this.releaseAt = at;
    this.rewind(at);
    this.pump();
    return true;
  }

  /** Forget the ticks written from `at` on. */
  private rewind(at: number): void {
    const i = this.written.findIndex((w) => w.at >= at);
    if (i < 0) return;
    const back = this.written[i];
    this.written.length = i;
    ({ state: this.state, gains: this.gains, factor: this.factor, at: this.nextAt } = back);
    for (const side of this.sides) side.gain.cancelScheduledValues(back.at + JUST_AFTER);
    this.source.playbackRate.cancelScheduledValues(back.at + JUST_AFTER);
  }

  private followEdits(now: number): void {
    const stored = this.storeId === null ? undefined : storedInstrument(this.storeId);
    if (!stored || sameSettings(stored, this.config)) return;
    // A mapped sample keeps the pan of its own (mappedSampleConfig).
    this.config = { ...this.config, metadata: { ...stored.metadata, mappedSample: this.config.metadata?.mappedSample }, pan: this.config.metadata?.mappedSample ? this.config.pan : stored.pan };
    const laws = keyNoteLaws(this.config);
    this.rewind(now + RAMP_SECONDS);
    this.state = editKeyNote(this.state, this.laws, laws);
    this.laws = laws;
  }

  private pump(): void {
    const now = this.voice.context.currentTime;
    if (this.source.disposed || (now > this.start && this.source.getStateAtTime(now) === 'stopped')) { this.finish(); return; }
    if (this.ending) return;
    this.followEdits(now);
    while (this.written.length > 1 && this.written[1].at < now) this.written.shift();
    while (this.nextAt < now + AHEAD_SECONDS && !this.ending) this.writeTick();
  }

  private writeTick(): void {
    const at = this.nextAt, length = tickSeconds(), { laws, gains: was } = this;
    this.written.push({ at, state: { ...this.state, volume: { ...this.state.volume }, panning: { ...this.state.panning } }, gains: was, factor: this.factor });
    if (at >= this.releaseAt && !this.state.keyOff) keyOffNote(this.state, laws);
    const ranOut = this.state.keyOff && envelopeRanOut(this.state, laws);
    const { level, pan, periodChange } = tickKeyNote(this.state, laws);
    const panned = panGains(pan, laws.it).map((g) => g * level) as [number, number];

    this.sides.forEach(({ gain }, i) => {
      if (at === this.start) { gain.setValueAtTime(panned[i], at); return; }
      if (panned[i] === was[i]) { gain.setValueAtTime(was[i], at); return; }
      // The player's ramp: over the whole tick, short where the note comes from or goes to silence.
      const ramp = level > 0 && (was[0] > 0 || was[1] > 0) ? length : RAMP_SECONDS;
      gain.setValueAtTime(was[i], at);
      gain.linearRampToValueAtTime(panned[i], at + ramp);
    });
    const factor = this.pitchFactor(periodChange);
    if (factor !== this.factor || at === this.start) this.source.playbackRate.setValueAtTime(this.rate * factor, at);
    this.gains = panned;
    this.factor = factor;
    this.nextAt = at + length;

    if (!this.state.keyOff) return;
    const silent = level === 0 && (this.state.fade === 0 || ranOut);
    // A loop with no fadeout drones on in the song until the channel's next note. No next note comes to a key.
    if (silent || (ranOut && this.source.loop && releaseEnds(laws) === 'end')) this.end(this.nextAt);
  }

  private pitchFactor(periodChange: number): number {
    if (periodChange === 0) return 1;
    if (this.linear) return 2 ** (-periodChange / LINEAR_STEPS_PER_OCTAVE);
    const period = XM_AMIGA_CLOCK / (this.rate * (this.config.sample?.sampleRate || 8363));
    return period / Math.max(1, period + periodChange);
  }

  private end(at: number): void {
    this.ending = true;
    // A Player keeps its own state of what it plays; a Sampler's keys are told apart only by their source.
    if (this.voice instanceof Tone.Player) this.voice.stop(at);
    else this.source.stop(at);
  }

  private finish(): void {
    live.delete(this);
    this.voice.context.off('tick', this.onTick);
    for (const node of [this.input, this.split, ...this.sides, this.merge]) node.disconnect();
  }
}

const live = new Set<KeyNote>();
/** How many keys still sound or wait for their end. */
export const liveKeyNotes = (): number => live.size;

const storedInstrument = (id: number): InstrumentConfig | undefined =>
  getInstrumentStoreRefOrNull()?.getState().instruments.find((i) => i.id === id);

const sameSettings = (a: KeyConfig, b: KeyConfig): boolean =>
  a.metadata?.originalEnvelope === b.metadata?.originalEnvelope && a.metadata?.panningEnvelope === b.metadata?.panningEnvelope
  && a.metadata?.autoVibrato === b.metadata?.autoVibrato && a.metadata?.fadeout === b.metadata?.fadeout
  && (a.pan === b.pan || !!a.metadata?.mappedSample || !!b.metadata?.mappedSample);

/** Put a key's note, just started on `voice`, under its instrument's envelopes, fadeout, vibrato and pan. */
export function shapeKeyNote(voice: KeyVoice, source: Tone.ToneBufferSource, note: string, instrumentId: number, config: KeyConfig, start: number, linear: boolean): void {
  new KeyNote(voice, source, note, instrumentId, config, start, linear);
}

/**
 * The key-up of `note` on `voice`, for every release route. True: the note ends by its envelope and fadeout as in the
 * song, or the voice (a Player holds one note) has gone on to another key. False: the caller stops it.
 */
export function releaseKeyNote(voice: unknown, note: string, at: number): boolean {
  let held: KeyNote | undefined, other = false;
  for (const key of live) {
    if (key.voice !== voice || !key.held) continue;
    if (key.note === note) held = key;
    else other = true;
  }
  if (held) return held.release(at);
  return other && voice instanceof Tone.Player;
}
