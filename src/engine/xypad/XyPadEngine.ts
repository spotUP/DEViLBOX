/**
 * The X/Y effect pad: one insert that is dry until the pad is touched.
 *
 *   input -> dry ------------------------------------------> sum (music) -> output
 *   input -> send -> slot 1 .. slot 4 -> limiter -> return -> sum (pad)
 *   dry + return -> sample banks (they record this) --------> sum (pad), the banks that play
 *                    each slot's effect -> space (echo, reverb) -> limiter
 *
 * Down opens the send and closes the dry path; up does the reverse, and the return stays open for
 * TAIL seconds so echoes ring out, fading over the last two, then is closed: from then on the output
 * is the input, sample for sample. An off slot holds no node. The limiter sits on the pad's own path; the
 * sum keeps the returning music plus the tail or the banks under full scale, and never touches the music alone.
 *
 * Space: one echo and one reverb shared by the slots. Each slot sends its effect only (never the
 * music that passes it) by the amounts of its program, times the Space setting and shared out
 * between the slots that are on. At Space 0 nothing reaches it.
 *
 * Mixing rule: a slot whose program `adds` lays its effect over all that reaches the slot; any other
 * slot replaces it. Depth is how much. So an echo behind a filter plays over the filtered music.
 *
 * The nodes come from `deps`, so a test renders the engine offline with plain nodes.
 * Gains move with linear ramps on the audio clock (no timers: an offline render has none).
 */
import { connectAudio } from '../tone/connectAudio';
import { getPadProgram, padValues, type PadBankState, type PadProgram, type PadSlot } from '../../lib/xypad/padPrograms';

/** One slot's effect. `input` and `output` are anything connectAudio takes. */
export interface PadSlotNode {
  input: unknown;
  output: unknown;
  /** Values for the pad position; `on` is true from down until release. */
  apply(values: Record<string, number>, bpm: number, on: boolean): void;
  dispose(): void;
}

/** The pad's four sample banks: one node that records what leaves the pad and plays the banks. */
export interface PadBanks {
  node: AudioNode;
  /** Names this pad's bank memory to the bank programs' own nodes. */
  key: number;
  /** `{ type: 'bank', bank, do: 'record' | 'finish' | 'play' | 'stop' | 'cancel' | 'clear', now? }` or `{ type: 'set', bpm?, levels?, loops?, song? }`. */
  post(message: Record<string, unknown>): void;
  onStates(listener: (states: PadBankState[]) => void): void;
  dispose(): void;
}

export interface XyPadDeps {
  ctx: BaseAudioContext;
  /** `recordFeed` carries the target's sound ahead of the touch gate (the looper records it). */
  createSlotNode(program: PadProgram, recordFeed: AudioNode, banks?: PadBanks): Promise<PadSlotNode>;
  /** Left out: the pad has no sample banks. */
  createBanks?(): PadBanks;
  createLimiter(): { node: AudioNode; dispose(): void };
  /** Adds the pad (input 1) to the music (input 0) without passing full scale. Left out: a plain sum. */
  createSum?(): { node: AudioNode; dispose(): void };
  /** The shared echo (input 0) and reverb (input 1). Left out: the pad has no Space. */
  createSpace?(): { node: AudioNode; setSeconds(seconds: number): void; dispose(): void };
  onError?(message: string): void;
}

export const PAD_FADE_SECONDS = 0.03;
/** Letting go is slower than pressing: the effect fades, it is not switched off. */
export const PAD_RELEASE_SECONDS = 0.1;
export const PAD_TAIL_SECONDS = 6;
const TAIL_FADE_SECONDS = 2;
/** The echo repeats every dotted eighth; halved until it fits the echo's memory. */
export function padEchoSeconds(bpm: number): number {
  let seconds = 45 / (bpm > 0 ? bpm : 120);
  while (seconds > 1) seconds /= 2;
  return seconds;
}

interface Live {
  slot: PadSlot;
  program: PadProgram;
  node: PadSlotNode;
  inlet: GainNode;
  outlet: GainNode;
  wet: GainNode;
  dry: GainNode;
  echo: GainNode;
  reverb: GainNode;
}

export class XyPadEngine {
  readonly input: GainNode;
  readonly output: GainNode;
  private readonly dry: GainNode;
  private readonly send: GainNode;
  private readonly ret: GainNode;
  private readonly limiter: { node: AudioNode; dispose(): void };
  private readonly sum: { node: AudioNode; dispose(): void } | null;
  private readonly spaceNode: ReturnType<NonNullable<XyPadDeps['createSpace']>> | null;
  /** The sample banks, for the session to command. */
  readonly banks: PadBanks | null;
  private space = 0; // the session sets it from the store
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
    this.sum = deps.createSum?.() ?? null;
    this.sum?.node.connect(this.output);
    const overMusic = (node: AudioNode): void => { if (this.sum) node.connect(this.sum.node, 0, 1); else node.connect(this.output); };
    this.input.connect(this.dry).connect(this.sum?.node ?? this.output);
    this.input.connect(this.send);
    overMusic(this.limiter.node.connect(this.ret));
    this.spaceNode = deps.createSpace?.() ?? null;
    this.spaceNode?.node.connect(this.limiter.node);
    this.spaceNode?.setSeconds(padEchoSeconds(this.bpm));
    this.banks = deps.createBanks?.() ?? null;
    if (this.banks) {
      // The banks hear what the pad gives out and play beside it: never round in a ring.
      this.dry.connect(this.banks.node);
      this.ret.connect(this.banks.node);
      overMusic(this.banks.node);
      this.banks.post({ type: 'set', bpm: this.bpm });
    }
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
        const node = await this.deps.createSlotNode(program, this.input, this.banks ?? undefined);
        if (generation !== this.generation) { node.dispose(); return; }
        const { ctx } = this.deps;
        const made: Live = { slot, program, node, inlet: ctx.createGain(), outlet: ctx.createGain(), wet: ctx.createGain(), dry: ctx.createGain(),
          echo: ctx.createGain(), reverb: ctx.createGain() };
        made.echo.gain.value = made.reverb.gain.value = 0;
        if (this.spaceNode) {
          made.wet.connect(made.echo).connect(this.spaceNode.node, 0, 0);
          made.wet.connect(made.reverb).connect(this.spaceNode.node, 0, 1);
        }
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
    this.spaceNode?.setSeconds(padEchoSeconds(bpm));
    this.banks?.post({ type: 'set', bpm });
    this.applyAll();
  }

  /** 0 = no echo or reverb behind the slots, 1 = all that the programs ask for. */
  setSpace(space: number): void {
    this.space = Math.min(1, Math.max(0, space));
    this.applyAll();
  }

  /** Back to dry now, whatever Hold says: closing, a lost target, a song load, an error. */
  release(): void {
    this.touched = false;
    if (!this.wetOpen) return;
    this.wetOpen = false;
    const now = this.deps.ctx.currentTime;
    this.ramp(this.send.gain, 0, now, PAD_RELEASE_SECONDS);
    this.ramp(this.dry.gain, 1, now, PAD_RELEASE_SECONDS);
    // An echo that never dies (full feedback) fades out; it is not cut.
    this.ret.gain.cancelScheduledValues(now);
    this.ret.gain.setValueAtTime(1, now);
    this.ret.gain.setValueAtTime(1, now + PAD_TAIL_SECONDS - TAIL_FADE_SECONDS);
    this.ret.gain.linearRampToValueAtTime(0, now + PAD_TAIL_SECONDS);
    this.applyAll();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.generation++;
    for (const live of this.live) if (live) this.drop(live);
    this.live = [];
    this.limiter.dispose();
    this.sum?.dispose();
    this.spaceNode?.dispose();
    this.banks?.dispose();
    for (const node of [this.input, this.output, this.dry, this.send, this.ret]) node.disconnect();
  }

  private ramp(param: AudioParam, to: number, now: number, seconds = PAD_FADE_SECONDS): void {
    param.cancelScheduledValues(now);
    param.setValueAtTime(param.value, now);
    param.linearRampToValueAtTime(to, now + seconds);
  }

  private drop(live: Live): void {
    try { live.node.dispose(); } catch { /* already gone */ }
    for (const node of [live.inlet, live.outlet, live.wet, live.dry, live.echo, live.reverb]) node.disconnect();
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
    const now = this.deps.ctx.currentTime;
    const share = this.space / Math.max(1, this.live.filter(Boolean).length);
    for (const live of this.live) {
      if (!live) continue;
      const depth = Math.min(1, Math.max(0, live.slot.depth));
      const values = padValues(live.program, live.slot.axes, this.x, this.y);
      // Glided: the level follows the pad position, and a step in it is a click.
      // Let go: a slot that hisses by itself steps aside, so the tail holds no noise.
      const aside = !this.wetOpen && live.program.hiss;
      live.wet.gain.setTargetAtTime(aside ? 0 : depth * (values.level ?? 1), now, aside ? 0.03 : 0.01);
      live.dry.gain.setTargetAtTime(aside || live.program.adds ? 1 : 1 - depth, now, aside ? 0.03 : 0.01);
      live.echo.gain.setTargetAtTime(share * (live.program.space?.[0] ?? 0), now, 0.02);
      live.reverb.gain.setTargetAtTime(share * (live.program.space?.[1] ?? 0), now, 0.02);
      try {
        live.node.apply(values, this.bpm, this.wetOpen);
      } catch (error) {
        this.deps.onError?.(`${live.program.label}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }
}
