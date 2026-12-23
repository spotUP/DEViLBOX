/**
 * The X/Y effect pad: one insert that is dry until the pad is touched.
 *
 *   input -> dry -------------------------------------------> output
 *   input -> send -> slot 1 .. slot 4 -> limiter -> return --> output
 *
 * Down opens the send and closes the dry path; up does the reverse, and the return stays open for
 * TAIL seconds so echoes ring out, then closes: from then on the output is the input, sample for
 * sample. An off slot holds no node. The limiter sits on the pad's own path only.
 *
 * Mixing rule: a slot whose program `adds` lays its effect over all that reaches the slot; any other
 * slot replaces it. Depth is how much. So an echo behind a filter plays over the filtered music.
 *
 * The nodes come from `deps`, so a test renders the engine offline with plain nodes.
 * Gains move with linear ramps on the audio clock (no timers: an offline render has none).
 */
import { connectAudio } from '../tone/connectAudio';
import { getPadProgram, padValues, type PadProgram, type PadSlot } from '../../lib/xypad/padPrograms';

/** One slot's effect. `input` and `output` are anything connectAudio takes. */
export interface PadSlotNode {
  input: unknown;
  output: unknown;
  /** Values for the pad position; `on` is true from down until release. */
  apply(values: Record<string, number>, bpm: number, on: boolean): void;
  dispose(): void;
}

export interface XyPadDeps {
  ctx: BaseAudioContext;
  /** `recordFeed` carries the target's sound ahead of the touch gate (the looper records it). */
  createSlotNode(program: PadProgram, recordFeed: AudioNode): Promise<PadSlotNode>;
  createLimiter(): { node: AudioNode; dispose(): void };
  onError?(message: string): void;
}

export const PAD_FADE_SECONDS = 0.03;
export const PAD_TAIL_SECONDS = 6;

interface Live {
  slot: PadSlot;
  program: PadProgram;
  node: PadSlotNode;
  inlet: GainNode;
  outlet: GainNode;
  wet: GainNode;
  dry: GainNode;
}

export class XyPadEngine {
  readonly input: GainNode;
  readonly output: GainNode;
  private readonly dry: GainNode;
  private readonly send: GainNode;
  private readonly ret: GainNode;
  private readonly limiter: { node: AudioNode; dispose(): void };
  private live: (Live | null)[] = [];
  /** Goes up on dispose, so a build that was waiting on a node drops it. */
  private generation = 0;
  private queue: Promise<void> = Promise.resolve();
  private wetOpen = false;
  private disposed = false;
  private touched = false;
  private hold = false;
  private x = 0.5;
  private y = 0.5;
  private bpm = 120;

  private readonly deps: XyPadDeps;

  constructor(deps: XyPadDeps) {
    this.deps = deps;
    const { ctx } = deps;
    this.input = ctx.createGain();
    this.output = ctx.createGain();
    this.dry = ctx.createGain();
    this.send = ctx.createGain();
    this.ret = ctx.createGain();
    this.send.gain.value = 0;
    this.ret.gain.value = 0;
    this.limiter = deps.createLimiter();
    this.input.connect(this.dry).connect(this.output);
    this.input.connect(this.send);
    this.limiter.node.connect(this.ret).connect(this.output);
    this.wire();
  }

  /** True from down until the release (with Hold: until Hold goes off). */
  get engaged(): boolean { return this.wetOpen; }

  /** The slots in playing order. Nodes are kept where the program at a position is unchanged. */
  setSlots(slots: PadSlot[]): Promise<void> {
    // One build at a time: a second call waits, so no half-built slot is lost.
    this.queue = this.queue.then(() => this.build(slots));
    return this.queue;
  }

  private async build(slots: PadSlot[]): Promise<void> {
    if (this.disposed) return;
    const generation = this.generation;
    const next: (Live | null)[] = [];
    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i];
      const old = this.live[i] ?? null;
      const program = slot.on ? getPadProgram(slot.program) : undefined;
      if (!program) { next.push(null); continue; }
      if (old && old.program === program) { old.slot = slot; next.push(old); continue; }
      try {
        const node = await this.deps.createSlotNode(program, this.input);
        if (generation !== this.generation) { node.dispose(); return; }
        const { ctx } = this.deps;
        const made: Live = { slot, program, node, inlet: ctx.createGain(), outlet: ctx.createGain(), wet: ctx.createGain(), dry: ctx.createGain() };
        made.inlet.connect(made.dry).connect(made.outlet);
        connectAudio(made.inlet, node.input);
        connectAudio(node.output, made.wet);
        made.wet.connect(made.outlet);
        next.push(made);
      } catch (error) {
        // A slot that cannot start is left out; the pad goes back to dry.
        if (generation !== this.generation) return;
        next.push(null);
        this.release();
        this.deps.onError?.(`${program.label}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    for (const old of this.live) if (old && !next.includes(old)) this.drop(old);
    this.live = next;
    this.wire();
    this.applyAll();
  }

  down(x: number, y: number): void {
    if (this.disposed) return;
    this.x = x; this.y = y;
    this.touched = true;
    this.wetOpen = true;
    const now = this.deps.ctx.currentTime;
    this.ramp(this.send.gain, 1, now);
    this.ramp(this.dry.gain, 0, now);
    this.ret.gain.cancelScheduledValues(now);
    this.ret.gain.setValueAtTime(1, now);
    this.applyAll();
  }

  move(x: number, y: number): void {
    if (!this.wetOpen) return;
    this.x = x; this.y = y;
    this.applyAll();
  }

  /** The pointer or key let go. With Hold on the effect stays. */
  up(): void {
    this.touched = false;
    if (!this.hold) this.release();
  }

  setHold(on: boolean): void {
    this.hold = on;
    if (!on && !this.touched) this.release();
  }

  setBpm(bpm: number): void {
    if (!(bpm > 0) || bpm === this.bpm) return;
    this.bpm = bpm;
    this.applyAll();
  }

  /** Back to dry now, whatever Hold says: closing, a lost target, a song load, an error. */
  release(): void {
    this.touched = false;
    if (!this.wetOpen) return;
    this.wetOpen = false;
    const now = this.deps.ctx.currentTime;
    this.ramp(this.send.gain, 0, now);
    this.ramp(this.dry.gain, 1, now);
    this.ret.gain.cancelScheduledValues(now);
    this.ret.gain.setValueAtTime(1, now);
    this.ret.gain.setValueAtTime(1, now + PAD_TAIL_SECONDS);
    this.ret.gain.linearRampToValueAtTime(0, now + PAD_TAIL_SECONDS + PAD_FADE_SECONDS);
    this.applyAll();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.generation++;
    for (const live of this.live) if (live) this.drop(live);
    this.live = [];
    this.limiter.dispose();
    for (const node of [this.input, this.output, this.dry, this.send, this.ret]) node.disconnect();
  }

  private ramp(param: AudioParam, to: number, now: number): void {
    param.cancelScheduledValues(now);
    param.setValueAtTime(param.value, now);
    param.linearRampToValueAtTime(to, now + PAD_FADE_SECONDS);
  }

  private drop(live: Live): void {
    try { live.node.dispose(); } catch { /* already gone */ }
    for (const node of [live.inlet, live.outlet, live.wet, live.dry]) node.disconnect();
  }

  /** send -> every live slot in order -> limiter. */
  private wire(): void {
    this.send.disconnect();
    let from: AudioNode = this.send;
    for (const live of this.live) {
      if (!live) continue;
      live.outlet.disconnect();
      from.connect(live.inlet);
      from = live.outlet;
    }
    from.connect(this.limiter.node);
  }

  private applyAll(): void {
    for (const live of this.live) {
      if (!live) continue;
      const depth = Math.min(1, Math.max(0, live.slot.depth));
      const values = padValues(live.program, live.slot.axes, this.x, this.y);
      live.wet.gain.value = depth * (values.level ?? 1);
      live.dry.gain.value = live.program.adds ? 1 : 1 - depth;
      try {
        live.node.apply(values, this.bpm, this.wetOpen);
      } catch (error) {
        this.deps.onError?.(`${live.program.label}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }
}
