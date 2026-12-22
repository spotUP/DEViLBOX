/**
 * A stand-in for a Tone synth that owns no audio-thread work while it sounds nothing.
 *
 * Every Tone.Signal is a running ConstantSource and every oscillator of a Tone voice runs from construction, so an idle
 * Tone synth costs as much as a sounding one. The stand-in keeps the settings and builds the real synth on the first
 * note; the synth is disposed once the last note has rung out (sleepingGraph.ts).
 *
 * Consumers treat it as the Tone node: triggers, `set`, `volume`, `detune` and `filter` work at any time (an edit while
 * asleep reaches the next note), and the voice internals (`oscillator`, `envelope`, `voice0`, `_activeVoices`...) are
 * the live ones while awake and absent while asleep.
 */
import * as Tone from 'tone';
import { createSleepingGraph, type SleepingGraph } from './sleepingGraph';
import { midiOf } from './toneVoiceProbe';

type Options = Record<string, unknown>;

const isPlain = (v: unknown): v is Options => typeof v === 'object' && v !== null && Object.getPrototypeOf(v) === Object.prototype;

const cloned = (v: unknown): unknown => (isPlain(v) ? mergeInto({}, v) : Array.isArray(v) ? [...v] : v);

/** Merge a `set()` call into stored constructor options, so that a synth built from them equals one that was edited live. */
function mergeInto(target: Options, next: Options): Options {
  for (const [key, value] of Object.entries(next)) {
    if (value === undefined) continue;
    const current = target[key];
    // A new oscillator type leaves the old type's options (partials, harmonicity) behind; a rig is always given whole.
    const replaced = key === 'rig' || ((key === 'oscillator' || key === 'modulation') && isPlain(value) && 'type' in value);
    if (!replaced && isPlain(value) && isPlain(current)) mergeInto(current, value);
    else target[key] = cloned(value);
  }
  return target;
}

type LiveParam = Tone.Param<'decibels'> | Tone.Signal<'cents'> | Tone.Signal<'frequency'>;

/** A Tone Param that outlives its node: writes are kept for the next build and forwarded while the node lives. */
export class HeldParam {
  private readonly live: () => unknown;
  private readonly read: () => number;
  private readonly keep: (value: number) => void;

  constructor(live: () => unknown, read: () => number, keep: (value: number) => void) {
    this.live = live;
    this.read = read;
    this.keep = keep;
  }

  private get param(): LiveParam | undefined { return this.live() as LiveParam | undefined; }

  private write(value: unknown, forward: (param: LiveParam) => unknown): this {
    if (typeof value === 'number') this.keep(value);
    const param = this.param;
    if (param) forward(param);
    return this;
  }

  get value(): number { return Number(this.param?.value ?? this.read()); }
  set value(v: number) { this.write(v, (p) => { p.value = v; }); }

  setValueAtTime(v: number, time: Tone.Unit.Time): this { return this.write(v, (p) => p.setValueAtTime(v, time)); }
  linearRampToValueAtTime(v: number, time: Tone.Unit.Time): this { return this.write(v, (p) => p.linearRampToValueAtTime(v, time)); }
  exponentialRampToValueAtTime(v: number, time: Tone.Unit.Time): this { return this.write(v, (p) => p.exponentialRampToValueAtTime(v, time)); }
  setTargetAtTime(v: number, start: Tone.Unit.Time, constant: number): this { return this.write(v, (p) => p.setTargetAtTime(v, start, constant)); }
  rampTo(v: number, ramp: Tone.Unit.Time, start?: Tone.Unit.Time): this { return this.write(v, (p) => p.rampTo(v, ramp, start)); }
  linearRampTo(v: number, ramp: Tone.Unit.Time, start?: Tone.Unit.Time): this { return this.write(v, (p) => p.linearRampTo(v, ramp, start)); }
  exponentialRampTo(v: number, ramp: Tone.Unit.Time, start?: Tone.Unit.Time): this { return this.write(v, (p) => p.exponentialRampTo(v, ramp, start)); }
  cancelScheduledValues(time: Tone.Unit.Time): this { this.param?.cancelScheduledValues(time); return this; }
  cancelAndHoldAtTime(time: Tone.Unit.Time): this { this.param?.cancelAndHoldAtTime(time); return this; }
}

/** An effect or filter behind a sleeping synth: `options` build the next node, `set` also reaches the live one. */
export class HeldNode {
  readonly options: Options;
  private readonly live: () => object | undefined;

  constructor(options: Options, live: () => object | undefined) {
    this.options = options;
    this.live = live;
  }

  set(options: Options): this {
    mergeInto(this.options, options);
    (this.live() as { set(o: Options): unknown } | undefined)?.set(options);
    return this;
  }

  param(key: string): HeldParam {
    return new HeldParam(
      () => (this.live() as Options | undefined)?.[key],
      () => Number(this.options[key] ?? 0),
      (v) => { this.options[key] = v; },
    );
  }
}

/** A Tone.Filter behind a sleeping synth. */
export class HeldFilter extends HeldNode {
  readonly frequency = this.param('frequency');
  readonly Q = this.param('Q');
  get type(): BiquadFilterType { return (this.options.type ?? 'lowpass') as BiquadFilterType; }
  set type(type: BiquadFilterType) { this.set({ type }); }
}

/** The Tone synth a build made. Its class differs per type, so the shared part is typed and the rest is looked up. */
interface ToneVoiceNode {
  set(options: Options): unknown;
  triggerAttack(...args: unknown[]): unknown;
  triggerRelease(...args: unknown[]): unknown;
  releaseAll?(time?: unknown): unknown;
  toSeconds(time?: unknown): number;
  connect(destination: Tone.InputNode): unknown;
  dispose(): unknown;
}

interface EnvelopeLike { attack: unknown; decay: unknown; sustain: number; release: unknown }
interface VoiceLike { envelope?: EnvelopeLike; voice0?: VoiceLike; voice1?: VoiceLike }

interface BuiltVoice {
  synth: object;
  /** The nodes the synth sounds through, in order; a key is the name `holdNode` was given. */
  chain?: Record<string, Tone.ToneAudioNode>;
}

interface AwakeGraph { synth: ToneVoiceNode; chain: Record<string, Tone.ToneAudioNode>; since: number; dispose(): void }

export interface SleepingSynthSpec {
  /** Argument layout: poly attack(notes, time, velocity) / release(notes, time); mono attack(note, time, velocity) / release(time); noise attack(time, velocity) / release(time). */
  kind: 'poly' | 'mono' | 'noise';
  /** Constructor options of the synth (of its voices when poly), without `volume`. */
  options: Options;
  volume: number;
  /** Builds the synth from `voice.options` and `voice.volume.value`. */
  build: (voice: SleepingSynth) => BuiltVoice;
  /** The synth is a Tone.MonoSynth, whose own filter is public. */
  monoFilter?: boolean;
}

/** Filter ring and effect delay after the envelopes close. */
const RING_S = 0.5;

const LIVE_KEYS = [
  'oscillator', 'frequency', 'voice0', 'voice1', 'envelope', 'modulationEnvelope', 'modulation', 'modulationIndex',
  'harmonicity', 'vibratoRate', 'vibratoAmount', '_carrier', '_modulator', 'noise',
] as const;

/** Run `build` with `context` as Tone's global context: an export swaps that while a live instrument still wakes. */
export function inContext<T>(context: Tone.BaseContext, build: () => T): T {
  const globalContext = Tone.getContext();
  if (globalContext === context) return build();
  Tone.setContext(context as Tone.Context);
  try {
    return build();
  } finally {
    Tone.setContext(globalContext as Tone.Context);
  }
}

export class SleepingSynth {
  readonly kind: 'poly' | 'mono' | 'noise';
  readonly output: Tone.Gain;
  readonly context: Tone.BaseContext;
  readonly options: Options;
  readonly volume: HeldParam;
  /** Monophonic synths only, like Tone: a PolySynth has no `detune` param. */
  readonly detune?: HeldParam;
  /** Tone.MonoSynth only. */
  readonly filter?: HeldFilter;
  readonly filterEnvelope?: object;
  /** Polyphonic synths only, like Tone. */
  readonly releaseAll?: (time?: Tone.Unit.Time) => this;

  private readonly graph: SleepingGraph<AwakeGraph>;
  private readonly heldNotes = new Map<unknown, number>();
  private volumeDb: number;
  private detuneCents: number | undefined;
  private filterHz: number | undefined;
  private ended = false;

  constructor(spec: SleepingSynthSpec) {
    this.kind = spec.kind;
    this.options = mergeInto({}, spec.options);
    this.volumeDb = spec.volume;
    this.output = new Tone.Gain(1);
    this.context = this.output.context;
    this.volume = new HeldParam(() => this.live('volume'), () => this.volumeDb, (v) => { this.volumeDb = v; });
    this.graph = createSleepingGraph<AwakeGraph>({
      context: this.context,
      build: () => this.buildGraph(spec),
      tail: () => this.releaseSeconds() + RING_S,
      held: () => this.heldNotes.size > 0,
    });

    for (const key of LIVE_KEYS) Object.defineProperty(this, key, { get: () => this.live(key), configurable: true });
    if (spec.kind === 'poly') {
      // Empty lists while asleep: the pitch, cut and probe code reads "no voice sounds".
      for (const key of ['_activeVoices', '_voices', '_availableVoices']) Object.defineProperty(this, key, { get: () => this.live(key) ?? [], configurable: true });
      // The engine finds the instruments to rebuild after a polyphony change by this property.
      Object.defineProperty(this, 'maxPolyphony', { get: () => this.live('maxPolyphony') ?? 32, configurable: true });
      Object.defineProperty(this, '_dummyVoice', { get: () => this.live('_dummyVoice'), configurable: true });
      this.releaseAll = (time) => {
        this.heldNotes.clear();
        const synth = this.graph.current?.synth;
        if (synth) {
          synth.releaseAll?.(time);
          this.graph.sleepAfter(this.soundTime(synth, time));
        }
        return this;
      };
    } else if (spec.kind === 'mono') {
      this.detune = new HeldParam(() => this.live('detune'), () => this.detuneCents ?? 0, (v) => { this.detuneCents = v; });
    }
    if (spec.monoFilter) {
      const filterOptions = (this.options.filter ??= {}) as Options;
      this.filter = new HeldFilter(filterOptions, () => this.live('filter') as object | undefined);
      Object.defineProperty(this.filter, 'frequency', {
        value: new HeldParam(
          () => (this.live('filter') as Tone.Filter | undefined)?.frequency,
          () => this.filterHz ?? 0,
          (v) => { this.filterHz = v; },
        ),
      });
      Object.defineProperty(this, 'filterEnvelope', { get: () => this.live('filterEnvelope') ?? this.options.filterEnvelope ?? {}, configurable: true });
    }
  }

  /** The Tone synth while awake, null while asleep. */
  get awakeVoice(): object | null { return this.graph.current?.synth ?? null; }

  /** Context time the current graph was built: the phase origin of its free-running LFOs. */
  get awakeSince(): number { return this.graph.current?.since ?? this.context.currentTime; }

  /** Settings of a node of the build's `chain`, editable at any time. */
  holdNode(name: string, options: Options): HeldNode { return new HeldNode(mergeInto({}, options), () => this.graph.current?.chain[name]); }
  holdFilter(name: string, options: Options): HeldFilter { return new HeldFilter(mergeInto({}, options), () => this.graph.current?.chain[name]); }

  now(): number { return this.output.now(); }

  connect(destination: Tone.InputNode, output?: number, input?: number): this { this.output.connect(destination, output, input); return this; }
  disconnect(destination?: Tone.InputNode, output?: number, input?: number): this { this.output.disconnect(destination, output, input); return this; }

  set(options: Options): this {
    const { volume, detune, ...rest } = options;
    if (typeof volume === 'number') this.volumeDb = volume;
    if (this.kind === 'poly') mergeInto(this.options, detune === undefined ? rest : { ...rest, detune });
    else {
      if (typeof detune === 'number') this.detuneCents = detune;
      mergeInto(this.options, rest);
    }
    const cutoff = this.filter && (rest.filter as Options | undefined)?.frequency;
    if (typeof cutoff === 'number') this.filterHz = cutoff;
    this.graph.current?.synth.set(options);
    return this;
  }

  /** Build the synth now, so that code about to shape the next note (a slide's start pitch) finds its params. */
  wake(): this {
    if (!this.ended) this.graph.wake();
    return this;
  }

  triggerAttack(...args: unknown[]): this {
    if (this.ended) return this;
    const { synth } = this.graph.wake();
    synth.triggerAttack(...args);
    const at = this.soundTime(synth, this.kind === 'noise' ? args[0] : args[1]);
    if (this.percussive()) {
      // The voice ends by itself; many callers never release it.
      this.heldNotes.clear();
      this.graph.sleepAfter(at + Math.max(...this.envelopes().map((e) => synth.toSeconds(e.attack) + synth.toSeconds(e.decay))));
      return this;
    }
    for (const key of this.noteKeys(args[0])) this.heldNotes.set(key, this.kind === 'poly' ? (this.heldNotes.get(key) ?? 0) + 1 : 1);
    return this;
  }

  triggerRelease(...args: unknown[]): this {
    const synth = this.graph.current?.synth;
    if (!synth) return this;
    synth.triggerRelease(...args);
    // The attack already set the end; a release given for a far later time must not keep the ended voice awake.
    if (this.heldNotes.size === 0 && this.percussive()) return this;
    for (const key of this.noteKeys(args[0])) {
      const left = (this.heldNotes.get(key) ?? 0) - 1;
      if (left > 0) this.heldNotes.set(key, left);
      else this.heldNotes.delete(key);
    }
    this.graph.sleepAfter(this.soundTime(synth, this.kind === 'poly' ? args[1] : args[0]));
    return this;
  }

  /** Same split into attack and release, and the same argument order, as the Tone class it stands for. */
  triggerAttackRelease(...args: unknown[]): this {
    if (this.ended) return this;
    const { synth } = this.graph.wake();
    if (this.kind === 'noise') {
      const [duration, time, velocity] = args;
      const at = synth.toSeconds(time);
      this.triggerAttack(at, velocity);
      return this.triggerRelease(at + synth.toSeconds(duration));
    }
    const [notes, duration, time, velocity] = args;
    const at = synth.toSeconds(time);
    if (this.kind === 'mono') {
      this.triggerAttack(notes, at, velocity);
      return this.triggerRelease(at + synth.toSeconds(duration));
    }
    const list = Array.isArray(notes) ? notes : [notes];
    list.forEach((note, i) => {
      this.triggerAttack(note, at, Array.isArray(velocity) ? velocity[Math.min(i, velocity.length - 1)] : velocity);
      this.triggerRelease(note, at + synth.toSeconds(Array.isArray(duration) ? duration[Math.min(i, duration.length - 1)] : duration));
    });
    return this;
  }

  dispose(): this {
    this.ended = true;
    this.heldNotes.clear();
    this.graph.dispose();
    this.output.dispose();
    return this;
  }

  private live(key: string): unknown {
    return (this.graph.current?.synth as unknown as Options | undefined)?.[key];
  }

  private noteKeys(notes: unknown): unknown[] {
    if (this.kind !== 'poly') return ['mono'];
    return (Array.isArray(notes) ? notes : [notes]).map((n) => midiOf(n) ?? n);
  }

  /** Context time an event given for `time` sounds; an event in the past sounds now. */
  private soundTime(synth: ToneVoiceNode, time: unknown): number {
    return Math.max(synth.toSeconds(time), this.context.currentTime);
  }

  private envelopes(): EnvelopeLike[] {
    const synth = this.graph.current?.synth as unknown as (VoiceLike & { _dummyVoice?: VoiceLike; _activeVoices?: Array<{ voice: VoiceLike }> }) | undefined;
    if (!synth) return [];
    const voices: VoiceLike[] = this.kind === 'poly' ? [synth._dummyVoice ?? {}, ...(synth._activeVoices ?? []).map((v) => v.voice)] : [synth];
    return voices.flatMap((v) => (v.voice0 ? [v.voice0.envelope, v.voice1?.envelope] : [v.envelope])).filter((e): e is EnvelopeLike => !!e);
  }

  /** A single voice whose envelopes all close without a release. */
  private percussive(): boolean {
    const envelopes = this.envelopes();
    return this.kind !== 'poly' && envelopes.length > 0 && envelopes.every((e) => e.sustain === 0);
  }

  private releaseSeconds(): number {
    const synth = this.graph.current?.synth;
    return synth ? Math.max(0, ...this.envelopes().map((e) => synth.toSeconds(e.release))) : 0;
  }

  private buildGraph(spec: SleepingSynthSpec): AwakeGraph {
    return inContext(this.context, () => {
      const { synth: built, chain = {} } = spec.build(this);
      const synth = built as ToneVoiceNode;
      let last: { connect(destination: Tone.InputNode): unknown } = synth;
      for (const node of Object.values(chain)) { last.connect(node); last = node; }
      last.connect(this.output);
      if (this.detuneCents !== undefined) (built as { detune?: Tone.Signal<'cents'> }).detune?.setValueAtTime(this.detuneCents, 0);
      // The filter envelope of a MonoSynth zeroes the cutoff it is built with; a cutoff set later adds to the envelope.
      if (this.filterHz !== undefined) (built as { filter?: Tone.Filter }).filter?.frequency.setValueAtTime(this.filterHz, 0);
      return {
        synth, chain, since: this.context.currentTime,
        dispose: () => { synth.dispose(); for (const node of Object.values(chain)) node.dispose(); },
      };
    });
  }
}
