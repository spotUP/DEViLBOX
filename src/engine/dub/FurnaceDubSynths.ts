/**
 * Dub deck sounds on the loaded song's chip (every family in chipDubSynths.ts), through Furnace's chip
 * emulation in WASM. The counterpart of SIDDubSynths for every chip that is not a SID.
 *
 * It runs its own dispatch node, so it never takes a voice from the song. The chip exists only while
 * sounds play: the worklet does no work without one.
 */
import { DivCmd, FurnaceDispatchEngine } from '@/engine/furnace-dispatch/FurnaceDispatchEngine';
import {
  CHIP_DUB_FAMILIES, heldCommands, heldNote, midiOfNoteByte, shotCommands,
  type ChipCommand, type ChipDubFamily, type ChipDubSynths, type HeldSound, type ShotSound,
} from './chipDubSynths';
import { SID_SIREN_PRESETS } from './SIDDubSynths';
import { generatedPeak } from './programmeReference';

/** The programme-level entry each sound is measured against. */
const MOVE_OF: Record<HeldSound | ShotSound, string> = {
  siren: 'siren', oscBass: 'oscBass', crushBass: 'crushBass', ping: 'sonarPing', snare: 'noiseBurst',
  subSwell: 'subSwell', radioRiser: 'radioRiser', subBooster: 'subHarmonic', slam: 'springSlam',
};

const IDLE_MS = 10_000;
const SIREN_STEP_MS = 50;

export class FurnaceDubSynths implements ChipDubSynths {
  static readonly sirenPresets = SID_SIREN_PRESETS;

  private readonly engine = FurnaceDispatchEngine.createDetached();
  private family: ChipDubFamily | null = null;
  /** Chips that were loaded once without an error. */
  private readonly proven = new Set<number>();
  private failed = false;
  private disposed = false;
  private chipLoad: Promise<void> | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  /** The stop of the sound held on each channel. */
  private readonly held = new Map<number, () => void>();
  private preset = SID_SIREN_PRESETS[0];

  get isReady(): boolean { return !this.failed && !this.disposed && this.family !== null && this.proven.has(this.family.platform); }
  get output(): AudioNode | null { return this.engine.getOrCreateSharedGain(); }
  get sirenPresetId(): string { return this.preset.id; }

  setSirenPreset(id: string): void {
    this.preset = SID_SIREN_PRESETS.find((p) => p.id === id) ?? this.preset;
  }

  async init(context: AudioContext, platform: number): Promise<void> {
    this.setPlatform(platform);
    try {
      await this.engine.init(context as unknown as Record<string, unknown>);
      if (this.disposed) { this.engine.dispose(); return; }
      await this.loadChip();
      this.restartIdleTimer();
    } catch (err) {
      this.failed = true;
      throw err;
    }
  }

  /** Follow the loaded song to another chip. */
  setPlatform(platform: number): void {
    if (this.family?.platform === platform) return;
    this.unloadChip();
    this.family = CHIP_DUB_FAMILIES.get(platform) ?? null;
    if (this.engine.isInitialized) {
      this.loadChip().then(() => this.restartIdleTimer(), (err: unknown) => this.fail(err));
    }
  }

  startSiren(baseNote = this.preset.baseNote, range = this.preset.range, rateHz = this.preset.rateHz): () => void {
    const base = midiOfNoteByte(baseNote);
    return this.hold('siren', base, (f, seconds) => heldNote(f, 'siren', base + Math.sin(2 * Math.PI * rateHz * seconds) * range));
  }

  startOscBass(note = 0x60): () => void { return this.hold('oscBass', midiOfNoteByte(note)); }
  startCrushBass(note = 0x60): () => void { return this.hold('crushBass', midiOfNoteByte(note)); }

  firePing(note = 0x90, durationMs = 200): void { this.shot('ping', durationMs, note); }
  fireSnare(durationMs = 80): void { this.shot('snare', durationMs); }
  fireSubSwell(note = 0x5d, durationMs = 400): void { this.shot('subSwell', durationMs, note); }
  fireRadioRiser(durationMs = 1200): void { this.shot('radioRiser', durationMs); }
  fireSubBooster(note = 0x50, durationMs = 120): void { this.shot('subBooster', durationMs, note); }
  fireSlam(durationMs = 250): void { this.shot('slam', durationMs, 0x5d); }

  dispose(): void {
    this.disposed = true;
    this.unloadChip();
    this.engine.dispose();
  }

  // ── Internals ─────────────────────────────────────────────────────────────

  private shot(sound: ShotSound, durationMs: number, note = 0x60): void {
    this.withChip((f) => {
      this.setLevel(f, sound);
      this.send(f, shotCommands(f, sound, durationMs, midiOfNoteByte(note)));
    });
  }

  private hold(sound: HeldSound, midi: number, sweep?: (f: ChipDubFamily, seconds: number) => number): () => void {
    let stopped = false;
    let release: () => void = () => { stopped = true; };
    this.withChip((f) => {
      if (stopped) return;
      const { chan } = f[sound];
      this.held.get(chan)?.();
      this.setLevel(f, sound);
      this.send(f, heldCommands(f, sound, midi));
      let seconds = 0;
      const timer = sweep && setInterval(() => {
        seconds += SIREN_STEP_MS / 1000;
        this.engine.dispatch(DivCmd.LEGATO, chan, sweep(f, seconds), 0, f.platform);
      }, SIREN_STEP_MS);
      release = () => {
        if (stopped) return;
        stopped = true;
        if (timer) clearInterval(timer);
        if (this.held.get(chan) === release) this.held.delete(chan);
        this.engine.dispatch(DivCmd.NOTE_OFF, chan, 0, 0, f.platform);
        this.restartIdleTimer();
      };
      this.held.set(chan, release);
    });
    return () => release();
  }

  /**
   * One output gain for the chip, set for the sound that starts.
   * shortcut: a sound still held follows the newest sound's gain, split the chip's channels to separate
   * gains (the worklet's isolation outputs) if that jump is ever heard.
   */
  private setLevel(f: ChipDubFamily, sound: HeldSound | ShotSound): void {
    const out = this.engine.getOrCreateSharedGain();
    const ctx = this.engine.getNativeCtx();
    if (out && ctx) out.gain.setTargetAtTime(generatedPeak(MOVE_OF[sound]) / f.peaks[sound], ctx.currentTime, 0.005);
  }

  /** Send a sound's commands; whatever was still queued on its channels is dropped first. */
  private send(f: ChipDubFamily, commands: ChipCommand[]): void {
    const now = this.engine.getNativeCtx()?.currentTime ?? 0;
    for (const chan of new Set(commands.map((c) => c.chan))) this.engine.cancelScheduled(f.platform, chan);
    for (const c of commands) {
      this.engine.dispatch(c.cmd, c.chan, c.v1, c.v2, f.platform, c.at > 0 ? now + c.at : undefined);
    }
    this.restartIdleTimer();
  }

  /** Run on the loaded chip: at once when it is there, else as soon as it is. */
  private withChip(play: (f: ChipDubFamily) => void): void {
    const f = this.family;
    if (!f || !this.isReady) return;
    if (this.engine.hasChip(f.platform) && !this.chipLoad) { play(f); return; }
    this.loadChip().then(() => { if (this.family === f && this.isReady) play(f); }, (err: unknown) => this.fail(err));
  }

  private fail(err: unknown): void {
    this.failed = true;
    console.warn('[FurnaceDubSynths] chip failed, the deck plays its WebAudio sounds:', err);
  }

  private loadChip(): Promise<void> {
    this.chipLoad ??= this.createChip().finally(() => { this.chipLoad = null; });
    return this.chipLoad;
  }

  private async createChip(): Promise<void> {
    // The song can change while the chip is made: finish on the family that is current then.
    for (let f = this.family; f && !this.engine.hasChip(f.platform); f = this.family) {
      await this.engine.createChip(f.platform);
      await this.engine.waitForChipCreated(f.platform);
      if (!this.engine.hasChip(f.platform)) throw new Error(`chip ${f.platform} was not created`);
      f.upload(this.engine, f.platform);
      this.proven.add(f.platform);
      if (f !== this.family) this.engine.destroyChip(f.platform);
    }
  }

  private unloadChip(): void {
    for (const stop of [...this.held.values()]) stop();
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = null;
    if (this.family) {
      this.engine.cancelScheduled(this.family.platform);
      this.engine.destroyChip(this.family.platform);
    }
  }

  private restartIdleTimer(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = this.disposed ? null : setTimeout(() => {
      if (this.held.size > 0) this.restartIdleTimer();
      else this.unloadChip();
    }, IDLE_MS);
  }
}
