import * as Tone from 'tone';

/** Length of the fades when the delay comes in and leaves, seconds. */
const FADE_SEC = 0.005;
/** The page's clock runs behind the sound thread by a device buffer or more; a fade that starts "now" is partly over and jumps. */
const LEAD_SEC = 0.1;

/**
 * A `from -> to` connection that can hold the signal back. At 0 seconds it is a plain wire: a DelayNode at 0 passes the
 * signal unchanged but costs seven times a gain (1.7 us a block in Chrome, 2026-12-30), and every channel strip had one
 * for a pitch shifter only the DJ pitch slider brings in.
 *
 * `delayTime` reads and writes like the parameter of a Tone.Delay. When the delay comes in, the direct signal plays on
 * until the first delayed samples arrive, and the two cross in 5 ms; they cross again when it leaves. So neither edge
 * clicks or leaves a gap.
 * The wire itself is never cut: Chrome may render a block between two connect calls, and a rewired path would lose or
 * double it. A copy of the signal, turned over, takes the direct sound away.
 */
export class RestingDelay {
  readonly delayTime: { value: number };
  private readonly from: Tone.ToneAudioNode;
  private readonly to: Tone.ToneAudioNode;
  private readonly maxSeconds: number;
  private seconds = 0;
  /** The signal turned over: at -1 it cancels the wire, at 0 it is not there. Made for the first delay, then kept. */
  private cancel: Tone.Gain | null = null;
  private held: { delay: Tone.Delay; out: Tone.Gain } | null = null;
  private readonly leaving = new Map<ReturnType<typeof setTimeout>, () => void>();

  constructor(from: Tone.ToneAudioNode, to: Tone.ToneAudioNode, seconds: number, maxSeconds: number) {
    this.from = from;
    this.to = to;
    this.maxSeconds = maxSeconds;
    from.connect(to);
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const self = this;
    this.delayTime = { get value() { return self.seconds; }, set value(s: number) { self.set(s); } };
    if (seconds > 0) this.set(seconds, false);
  }

  private set(seconds: number, sounding = this.from.context.currentTime > 0): void {
    const next = Math.min(Math.max(seconds, 0), this.maxSeconds);
    if (next === this.seconds) return;
    this.seconds = next;
    if (next === 0) { this.release(sounding); return; }
    if (this.held) { this.held.delay.delayTime.value = next; return; }

    const now = this.from.context.currentTime;
    const start = now + LEAD_SEC + next;
    const delay = new Tone.Delay({ delayTime: next, maxDelay: this.maxSeconds });
    const out = new Tone.Gain(sounding ? 0 : 1);
    if (sounding) {
      out.gain.setValueAtTime(0, start);
      out.gain.linearRampToValueAtTime(1, start + FADE_SEC);
    }
    if (!this.cancel) {
      this.cancel = new Tone.Gain(0);
      this.cancel.connect(this.to);
      this.from.connect(this.cancel);
    }
    if (sounding) this.fade(this.cancel, -1, now, start);
    else this.cancel.gain.value = -1;
    out.connect(this.to);
    delay.connect(out);
    this.from.connect(delay);
    this.held = { delay, out };
  }

  private release(sounding: boolean): void {
    const held = this.held;
    if (!held || !this.cancel) return;
    this.held = null;
    const drop = () => { this.from.disconnect(held.delay); held.delay.dispose(); held.out.dispose(); };
    if (!sounding) { this.cancel.gain.value = 0; drop(); return; }
    const now = this.from.context.currentTime;
    this.fade(this.cancel, 0, now, now + LEAD_SEC);
    this.fade(held.out, 0, now, now + LEAD_SEC);
    const timer = setTimeout(() => { this.leaving.delete(timer); drop(); }, (LEAD_SEC + FADE_SEC) * 1000 + 100);
    this.leaving.set(timer, drop);
  }

  /** From where the gain stands to `target`; a second fade may cut into the first. */
  private fade(node: Tone.Gain, target: number, now: number, start: number): void {
    const level = node.gain.getValueAtTime(now);
    node.gain.cancelScheduledValues(now);
    node.gain.setValueAtTime(level, now);
    node.gain.setValueAtTime(level, start);
    node.gain.linearRampToValueAtTime(target, start + FADE_SEC);
  }

  dispose(): void {
    for (const [timer, drop] of this.leaving) { clearTimeout(timer); drop(); }
    this.leaving.clear();
    this.held?.delay.dispose();
    this.held?.out.dispose();
    this.cancel?.dispose();
    this.held = null;
    this.cancel = null;
  }
}
