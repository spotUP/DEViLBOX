/**
 * Render to sample: record the live output while the song plays a span of rows, cut on the audio
 * clock where those rows start and end, and put the take in a sample slot (a new instrument, the
 * current one, or mixed onto the current one).
 *
 * The rows come from the replayer's onRowStart, so every engine that moves the playhead can be
 * recorded; the sound is what enters the master effects: the channels' own effects are in it, the
 * master's are not, because they process the sample again when it plays.
 */
import type { RowStart } from '@engine/PlaybackCoordinator';
import type { RelayBatch } from '@/lib/audio/loudnessSession';
import { playbackStatsOf } from '@engine/audio/playbackSilenceReader';
import { DamagedTakeError, TakeGuard } from './takeGuard';
import type { SampleKeyLevel } from '@engine/tone/sampleKeyLevel';
import type { InstrumentConfig } from '@typedefs/instrument';
import type { BlockSelection } from '@typedefs/tracker';

export interface RowSpan {
  position: number;
  startRow: number;
  endRow: number;
}

interface LoopCell { effTyp: number; eff: number; effTyp2: number; eff2: number }

/** Row -> how many times an E6x on it jumps back. */
export function patternLoopRows(channels: readonly { rows: readonly LoopCell[] }[]): Map<number, number> {
  const loops = new Map<number, number>();
  for (const channel of channels) {
    channel.rows.forEach((cell, row) => {
      for (const [typ, param] of [[cell.effTyp, cell.eff], [cell.effTyp2, cell.eff2]]) {
        if (typ === 0x0e && param > 0x60 && param <= 0x6f) loops.set(row, Math.max(loops.get(row) ?? 0, param & 0x0f));
      }
    });
  }
  return loops;
}

/** Context seconds a take runs between. */
export interface TakeTimes { start: number; end: number }

/** Report jitter against the nominal row lengths: about two render blocks, or message latency when the engine gives no time. */
const CLOCK_JITTER_SEC = 0.006;
const ARRIVAL_JITTER_SEC = 0.03;

/**
 * Turns row starts into the take's start and end. The take starts at the first report of the span's
 * first row and ends at the first later report that leaves the span; a jump back inside the
 * position ends it too, except the jumps the span's own E6x commands make.
 */
export class RowSpanTracker {
  startTime: number | null = null;
  times: TakeTimes | null = null;
  /** The last row reported inside the span. */
  lastRow: number | null = null;
  private lastStart: RowStart | null = null;
  private nominalSec = 0;
  private readonly span: RowSpan;
  private readonly jumpsLeft: Map<number, number>;

  constructor(span: RowSpan, loops: ReadonlyMap<number, number> = new Map()) {
    this.span = span;
    this.jumpsLeft = new Map(loops);
  }

  rowStarted(at: RowStart): void {
    if (this.times) return;
    const { position, startRow, endRow } = this.span;
    const last = this.lastStart;
    if (!last) {
      if (at.position !== position || at.row !== startRow) return;
      this.startTime = at.audioTime;
    } else {
      const inside = at.position === position && at.row >= startRow && at.row <= endRow;
      let leaves = !inside;
      if (inside && at.row <= last.row) {
        const jumps = this.jumpsLeft.get(last.row) ?? 0;
        if (jumps > 0) this.jumpsLeft.set(last.row, jumps - 1);
        else leaves = true;
      }
      if (leaves) { this.finish(at.audioTime, at.onAudioClock && last.onAudioClock); return; }
    }
    this.lastStart = at;
    this.lastRow = at.row;
    this.nominalSec += at.durationSec;
  }

  /** Playback ended by itself: the take is whole when it was on the span's last row, which then lasts its own length. */
  playbackEnded(): boolean {
    const last = this.lastStart;
    if (!this.times && last && last.row === this.span.endRow) this.finish(last.audioTime + last.durationSec, last.onAudioClock);
    return this.times !== null;
  }

  private finish(measuredEnd: number, onAudioClock: boolean): void {
    const start = this.startTime!;
    // The nominal length is exact where the reports only have render-block (or message) resolution. A tempo change,
    // swing or pattern delay moves the measured length away from it: then what was heard counts.
    const jitter = onAudioClock ? CLOCK_JITTER_SEC : ARRIVAL_JITTER_SEC;
    const nominalEnd = start + this.nominalSec;
    this.times = { start, end: Math.abs(nominalEnd - measuredEnd) <= jitter ? nominalEnd : measuredEnd };
  }
}

/** The frames [start, start + length) of the relayed batches; frames no batch holds are silence. */
export function cutBatches(batches: readonly RelayBatch[], start: number, length: number): [Float32Array, Float32Array] {
  const left = new Float32Array(length);
  const right = new Float32Array(length);
  for (const b of batches) {
    const from = Math.max(0, start - b.frame);
    const to = Math.min(b.l.length, start + length - b.frame);
    if (to <= from) continue;
    left.set(b.l.subarray(from, to), b.frame + from - start);
    right.set(b.r.subarray(from, to), b.frame + from - start);
  }
  return [left, right];
}

/** Sums the take onto the sample from its start; the longer one sets the length. A sum over full scale is turned down to fit. */
export function overdubBuffers(base: AudioBuffer, take: AudioBuffer): { buffer: AudioBuffer; gain: number } {
  if (base.sampleRate !== take.sampleRate) throw new Error('Overdub needs both sounds at one sample rate');
  const channels = Math.max(base.numberOfChannels, take.numberOfChannels);
  const buffer = new AudioBuffer({ numberOfChannels: channels, length: Math.max(base.length, take.length), sampleRate: take.sampleRate });
  let peak = 0;
  for (let c = 0; c < channels; c++) {
    const out = buffer.getChannelData(c);
    for (const part of [base, take]) {
      const data = part.getChannelData(Math.min(c, part.numberOfChannels - 1));
      for (let i = 0; i < data.length; i++) out[i] += data[i];
    }
    for (let i = 0; i < out.length; i++) peak = Math.max(peak, Math.abs(out[i]));
  }
  const gain = peak > 1 ? 1 / peak : 1;
  if (gain < 1) for (let c = 0; c < channels; c++) buffer.getChannelData(c).forEach((v, i, d) => { d[i] = v * gain; });
  return { buffer, gain };
}

/**
 * The take scaled to fit a sample, and the instrument volume (dB) at which a key plays it as loud as it was recorded.
 * What the key takes off by itself (a tracker sample's default volume) is put into the sample as far as it reaches.
 */
function fitTake(take: AudioBuffer, key: SampleKeyLevel): { buffer: AudioBuffer; volume: number } {
  let peak = 0;
  for (let c = 0; c < take.numberOfChannels; c++) for (const v of take.getChannelData(c)) peak = Math.max(peak, Math.abs(v));
  const gain = Math.min(Math.max(1, 1 / key.base), 1 / (peak || 1));
  return { buffer: gain === 1 ? take : scaled(take, gain), volume: key.volumeFor(1 / (gain * key.base)) };
}

function scaled(sound: AudioBuffer, gain: number): AudioBuffer {
  const out = new AudioBuffer({ numberOfChannels: sound.numberOfChannels, length: sound.length, sampleRate: sound.sampleRate });
  for (let c = 0; c < sound.numberOfChannels; c++) out.getChannelData(c).set(sound.getChannelData(c).map((v) => v * gain));
  return out;
}

function toMono(take: AudioBuffer): AudioBuffer {
  const mono = new AudioBuffer({ numberOfChannels: 1, length: take.length, sampleRate: take.sampleRate });
  const [l, r, out] = [take.getChannelData(0), take.getChannelData(1), mono.getChannelData(0)];
  for (let i = 0; i < out.length; i++) out[i] = (l[i] + r[i]) / 2;
  return mono;
}

export interface RenderTarget extends RowSpan {
  patternIndex: number;
  startChannel: number;
  endChannel: number;
  channelCount: number;
}

/** Where the song plays the pattern, the current position first; -1 when it never does. */
export function positionOfPattern(patternIndex: number, patternOrder: readonly number[], currentPosition: number): number {
  return patternOrder[currentPosition] === patternIndex ? currentPosition : patternOrder.indexOf(patternIndex);
}
export const PATTERN_NOT_IN_ORDER = 'This pattern is not in the song order, so the song never plays it. Add it to the order first.';

/** What Render to Sample records now: the selected block, else the whole current pattern. A string says why it cannot. */
export async function currentRenderTarget(): Promise<RenderTarget | string> {
  const { useTrackerStore } = await import('@/stores/useTrackerStore');
  const { useCursorStore } = await import('@/stores/useCursorStore');
  const { patterns, patternOrder, currentPatternIndex, currentPositionIndex } = useTrackerStore.getState();
  const pattern = patterns[currentPatternIndex];
  if (!pattern || pattern.channels.length === 0) return 'There is no pattern to record.';
  const position = positionOfPattern(currentPatternIndex, patternOrder, currentPositionIndex);
  if (position < 0) return PATTERN_NOT_IN_ORDER;
  const sel: BlockSelection | null = useCursorStore.getState().selection;
  const lastRow = pattern.length - 1;
  const lastChannel = pattern.channels.length - 1;
  const whole = { startRow: 0, endRow: lastRow, startChannel: 0, endChannel: lastChannel };
  const block = sel ? {
    startRow: Math.min(sel.startRow, sel.endRow), endRow: Math.min(lastRow, Math.max(sel.startRow, sel.endRow)),
    startChannel: Math.min(sel.startChannel, sel.endChannel), endChannel: Math.min(lastChannel, Math.max(sel.startChannel, sel.endChannel)),
  } : whole;
  return { ...block, position, patternIndex: currentPatternIndex, channelCount: pattern.channels.length };
}

/** No row at all in this time: the engine that plays the song does not report its rows. */
const FIRST_ROW_TIMEOUT_MS = 10000;
const POLL_MS = 20;

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

async function until(done: () => boolean, timeoutMs: number, signal?: AbortSignal): Promise<void> {
  const end = performance.now() + timeoutMs;
  while (!done() && performance.now() < end) {
    signal?.throwIfAborted();
    await sleep(POLL_MS);
  }
}

/**
 * Plays the span once through the transport and returns its sound. Playback, position, loop, mutes and metronome go back after.
 * `tap`: record this node, which hears the rows `delaySec` late, instead of what enters the master effects (a pattern
 * export). A take that lost sound is rejected (TakeGuard).
 */
export async function recordRows(
  target: RenderTarget, { signal, onRow, tap: given, delaySec = 0 }: { signal: AbortSignal; onRow?: (row: number) => void; tap?: AudioNode; delaySec?: number },
): Promise<AudioBuffer> {
  const [{ useTransportStore }, { useTrackerStore }, { useMixerStore }, { getTrackerReplayer }, { getToneEngine },
    { getNativeAudioNode }, { createFrameRelay }, { endWorklet }, { startTransportForCapture }] = await Promise.all([
    import('@/stores/useTransportStore'), import('@/stores/useTrackerStore'), import('@/stores/useMixerStore'),
    import('@engine/TrackerReplayer'), import('@engine/ToneEngine'), import('@utils/audio-context'),
    import('@/lib/audio/loudnessSession'), import('@engine/audio/endWorklet'), import('./audioExport'),
  ]);
  const tap = given ?? getNativeAudioNode(getToneEngine().masterEffectsInput);
  if (!tap) throw new Error('The audio engine is not running.');
  const ctx = tap.context;
  const batches: RelayBatch[] = [];
  const guard = new TakeGuard();
  const relay = await createFrameRelay(ctx, (b) => { guard.block(b.frame, b.l.length); batches.push(b); });
  const underrunBefore = playbackStatsOf(ctx)?.underrunDuration ?? 0;
  const replayer = getTrackerReplayer();
  const song = useTrackerStore.getState();
  const tracker = new RowSpanTracker(target, patternLoopRows(song.patterns[target.patternIndex].channels));
  const was = { playing: useTransportStore.getState().isPlaying, row: useTransportStore.getState().currentRow, position: song.currentPositionIndex, pattern: song.currentPatternIndex };
  const seek = (position: number, pattern: number, row: number): void => {
    const store = useTrackerStore.getState();
    store.setCurrentPosition(position);
    store.setCurrentPattern(pattern);
    useTransportStore.getState().setCurrentRow(row);
  };
  // The engine stops after the transport does, and moves the row until then.
  const engineStopped = (): Promise<void> => until(() => !replayer.isPlaying(), 1000);
  // shortcut: an effect on single channels that delays them (a compressor: 6 ms) is not made up for; measure per channel if such takes must start tighter.
  const muted: number[] = [];
  let anyRow = false;
  let restore: (() => void) | null = null;
  try {
    signal.throwIfAborted();
    tap.connect(relay);
    if (was.playing) useTransportStore.getState().stop();
    await engineStopped();
    restore = startTransportForCapture(useTransportStore.getState, () => seek(target.position, target.patternIndex, target.startRow));
    // Only the selected channels sound; a mute wins over a solo, so the solos stay as they are.
    useMixerStore.getState().channels.forEach((channel, i) => {
      if (i >= target.channelCount || channel.muted || (i >= target.startChannel && i <= target.endChannel)) return;
      useMixerStore.getState().setChannelMute(i, true);
      muted.push(i);
    });
    replayer.onRowStart = (at) => {
      anyRow = true;
      tracker.rowStarted(at);
      if (tracker.lastRow !== null) onRow?.(tracker.lastRow);
    };
    await useTransportStore.getState().play({ countIn: false });
    const givenUpAt = performance.now() + FIRST_ROW_TIMEOUT_MS;
    let sounded = false;
    for (;;) {
      signal.throwIfAborted();
      const { isPlaying } = useTransportStore.getState();
      sounded ||= isPlaying && anyRow;
      if (!tracker.times && sounded && !isPlaying && !tracker.playbackEnded()) throw new Error('Playback stopped before the last row, so nothing was kept.');
      if (!anyRow && performance.now() > givenUpAt) throw new Error('This song\'s player does not report its rows, so the take cannot be cut on them.');
      if (tracker.times) {
        // The row that ends the take is reported ahead of its sound.
        const endFrame = Math.round((tracker.times.end + delaySec) * ctx.sampleRate);
        const last = batches[batches.length - 1];
        if ((last && last.frame + last.l.length >= endFrame) || ctx.currentTime * ctx.sampleRate > endFrame + ctx.sampleRate / 4) break;
      }
      await sleep(POLL_MS);
    }
    const { start, end } = tracker.times!;
    useTransportStore.getState().stop();
    await engineStopped();
    const length = Math.max(1, Math.round((end - start) * ctx.sampleRate));
    const fault = guard.verdict(ctx.sampleRate, end - start, (playbackStatsOf(ctx)?.underrunDuration ?? 0) - underrunBefore);
    if (fault) throw new DamagedTakeError(fault);
    const [left, right] = cutBatches(batches, Math.round((start + delaySec) * ctx.sampleRate), length);
    const take = new AudioBuffer({ numberOfChannels: 2, length, sampleRate: ctx.sampleRate });
    take.getChannelData(0).set(left);
    take.getChannelData(1).set(right);
    return take;
  } finally {
    replayer.onRowStart = null;
    try { tap.disconnect(relay); } catch { /* never connected */ }
    relay.port.onmessage = null;
    endWorklet(relay);
    restore?.();
    for (const i of muted) useMixerStore.getState().setChannelMute(i, false);
    await engineStopped();
    seek(was.position, was.pattern, was.row);
    if (was.playing) void useTransportStore.getState().play({ countIn: false });
  }
}

export type TakeDestination = 'new' | 'replace' | 'overdub';

/** Why the take cannot go onto this instrument, or null. */
export function currentSlotRefusal(instrument: InstrumentConfig | null, destination: TakeDestination): string | null {
  if (destination === 'new') return null;
  if (!instrument) return 'No instrument is selected.';
  if (instrument.synthType !== 'Sampler' && instrument.synthType !== 'Player') return 'The current instrument is a synthesizer, not a sample.';
  if (destination === 'overdub' && !instrument.sample?.audioBuffer?.byteLength && !instrument.sample?.url) return 'The current instrument has no sample to mix onto.';
  return null;
}

async function decodeAt(sample: NonNullable<InstrumentConfig['sample']>, sampleRate: number): Promise<AudioBuffer> {
  const data = sample.audioBuffer?.byteLength ? sample.audioBuffer.slice(0) : await (await fetch(sample.url)).arrayBuffer();
  return new OfflineAudioContext(1, 1, sampleRate).decodeAudioData(data);
}

/** Stores a take as one undo step. Returns the instrument it went to and the gain an overdub was turned down by; null when no slot is free. */
export async function storeTake(
  recorded: AudioBuffer, destination: TakeDestination, { name, mono = false }: { name: string; mono?: boolean },
): Promise<{ id: number; gain: number } | null> {
  const { useInstrumentStore } = await import('@/stores/useInstrumentStore');
  const { useTrackerStore } = await import('@/stores/useTrackerStore');
  const { sampleKeyLevel } = await import('@engine/tone/sampleKeyLevel');
  const { amigaPeriodSong } = (await import('@engine/ToneEngine')).getToneEngine();
  const take = mono ? toMono(recorded) : recorded;
  const store = useInstrumentStore.getState();
  const find = (id: number): InstrumentConfig | undefined => useInstrumentStore.getState().instruments.find((inst) => inst.id === id);
  const record = (label: string, id: number, before: InstrumentConfig | undefined): void => useTrackerStore.getState().multiPatternEdit(
    label, () => {}, [{ id, before: before ? structuredClone(before) : null, after: structuredClone(find(id)!) }]);

  if (destination === 'new') {
    const { bufferToDataUrl } = await import('@utils/audio/SampleProcessing');
    const key = sampleKeyLevel({ synthType: 'Sampler', volume: 0 }, amigaPeriodSong);
    const { buffer, volume } = fitTake(take, key);
    const url = await bufferToDataUrl(buffer);
    const { useEditorStore } = await import('@/stores/useEditorStore');
    const prior = new Map(store.instruments.map((inst) => [inst.id, inst]));
    const id = store.addInstrument({
      id: 0, name, type: 'sample', synthType: 'Sampler', effects: [], volume, pan: 0,
      sample: {
        // The Z key plays the take at its recorded speed, whatever octave the song opened the keyboard at.
        url, baseNote: `C${useEditorStore.getState().currentOctave}`, detune: 0, loop: false, loopType: 'off', loopStart: 0, loopEnd: 0,
        sampleRate: take.sampleRate, reverse: false, playbackRate: 1, songLevel: key.base,
      },
      parameters: {
        sampleUrl: url,
        sampleInfo: { name, duration: take.duration, size: Math.round((url.split(',')[1] ?? '').length * 3 / 4), sampleRate: take.sampleRate, channels: take.numberOfChannels },
      },
    });
    if (id === undefined) return null;
    record('Render to sample', id, prior.get(id));
    useInstrumentStore.getState().setCurrentInstrument(id);
    return { id, gain: 1 };
  }

  const before = store.instruments.find((inst) => inst.id === store.currentInstrumentId);
  const refusal = currentSlotRefusal(before ?? null, destination);
  if (!before || refusal) throw new Error(refusal ?? 'No instrument is selected.');
  const { persistSampleBuffer } = await import('@/lib/audio/persistSampleBuffer');
  if (destination === 'overdub') {
    // The loop and the rate stay the sample's own: its start does not move, so its loop still falls on the same sound.
    // The instrument's level comes on top of the sum, so the take goes in without it.
    const key = sampleKeyLevel(before, amigaPeriodSong);
    if (!(key.volume * key.base > 0)) throw new Error('The current instrument is at volume 0, so nothing can be mixed onto it.');
    const { buffer, gain } = overdubBuffers(await decodeAt(before.sample!, take.sampleRate), scaled(take, 1 / (key.volume * key.base)));
    await persistSampleBuffer(before, buffer, 'Overdub');
    record('Overdub onto sample', before.id, before);
    return { id: before.id, gain };
  }
  // The tuning (rate, base note) stays the instrument's; the old loop means nothing for the take.
  const unlooped = before.sample && { ...before.sample, loop: false, loopType: 'off' as const, loopStart: 0, loopEnd: 0 };
  // An empty slot of a MOD often has the default volume 0: a sample put there would be silent.
  const played = before.metadata?.modPlayback;
  const metadata = played?.defaultVolume === 0 ? { ...before.metadata, modPlayback: { ...played, defaultVolume: 64 } } : before.metadata;
  if (metadata !== before.metadata) store.updateInstrument(before.id, { metadata });
  const key = sampleKeyLevel({ ...before, metadata, sample: unlooped }, amigaPeriodSong);
  const { buffer, volume } = fitTake(take, key);
  await persistSampleBuffer({ ...before, sample: unlooped && { ...unlooped, songLevel: key.base } }, buffer, 'Render');
  // The take holds the panning of the channels it was recorded from.
  useInstrumentStore.getState().updateInstrument(before.id, { volume, pan: 0 });
  record('Render to sample', before.id, before);
  return { id: before.id, gain: 1 };
}
