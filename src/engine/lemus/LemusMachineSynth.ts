/**
 * LemusMachineSynth.ts - the voice of the lemus machines that are not packages yet (lemusMachines.ts): the shared LemusSynth, and
 * for the SH-101 and the TB-303 the tracker's 303 steps, its pitch effects, the user's CPU ROM and the song's clock.
 */
import { td3Articulation, td3Velocity } from '@engine/td3Step';
import { loadROM } from '@engine/mame/MAMEROMStore';
import { useTransportStore } from '@/stores/useTransportStore';
import { LemusSynth, toMidi } from '@/packages/lemus-shared/LemusSynth';
import { LEMUS_MACHINES, type LemusConfig, type LemusMachine, type LemusSynthType } from './lemusMachines';
import { lemusRomKey } from './lemusRom';

/** Every voice in use: a ROM the user loads goes to all of its machine */
const live = new Set<LemusMachineSynth>();

export class LemusMachineSynth extends LemusSynth {
  /** A machine that takes the 303 steps gets accent, slide and hammer from the tracker (td3Step.ts isTd3Voice) */
  readonly td3StepCommands: boolean;
  private readonly own: LemusMachine;
  private rom: Uint8Array | null = null;
  private note = 60;
  private unsubscribe?: () => void;

  constructor(config: Partial<LemusConfig> = {}, synthType: LemusSynthType = 'LemusSH101') {
    super(LEMUS_MACHINES[synthType], config);
    this.own = LEMUS_MACHINES[synthType];
    this.td3StepCommands = this.own.steps === true;
    live.add(this);
    if (this.own.rom) {
      // Nobody waits for it: without the ROM the machine plays its voice
      void loadROM(lemusRomKey(this.own)).then((data) => { if (data) this.takeRom(data); }).catch(() => { /* no store, no ROM */ });
      this.unsubscribe = useTransportStore.subscribe((now, before) => {
        if (now.isPlaying !== before.isPlaying || now.bpm !== before.bpm) this.sendTransport();
      });
    }
  }

  protected override started(): void {
    if (this.rom) this.takeRom(this.rom);
    if (this.own.rom) this.sendTransport();
  }

  private takeRom(data: Uint8Array): void {
    this.rom = data;
    if (this.isInitialized) this._worklet?.port.postMessage({ type: 'rom', index: 0, data });
  }

  /** A ROM from the upload dialog: every voice of this machine takes it */
  loadROM(_bank: number, data: Uint8Array): void {
    for (const synth of live) if (synth.own.id === this.own.id) synth.takeRom(data);
  }

  /** The machine's own sequencer runs from the song when it is synced */
  private sendTransport(): void {
    const { bpm, isPlaying } = useTransportStore.getState();
    if (this.isInitialized) this._worklet?.port.postMessage({ type: 'transport', bpm, playing: isPlaying });
  }

  override triggerAttack(frequency: number | string, time?: number, velocity?: number, accent = false, slide = false, hammer = false): this {
    if (!this.own.steps) return super.triggerAttack(frequency, time, velocity);
    const note = toMidi(frequency);
    this.note = note;
    const { accentVelocity } = this.own;
    const vel = accentVelocity === undefined ? Math.round((velocity ?? 0.8) * 127) : td3Velocity(velocity ?? 0.8, accent, accentVelocity);
    const message = { type: 'noteOn' as const, note, velocity: vel, mode: td3Articulation(slide, hammer) };
    if (!this.isInitialized || !this._worklet) this.pendingNotes.push(message);
    else this._worklet.port.postMessage({ ...message, time });
    return this;
  }

  /** Tracker pitch effects: the pitch over that of the note, no new attack. The processor sends the note's own pitch at a new note. */
  setFrequency(hz: number, _rampTime?: number, noteHz?: number): void {
    if (!this.own.steps || !this.isInitialized || !(hz > 0)) return;
    this._worklet?.port.postMessage({ type: 'bend', semitones: 12 * Math.log2(hz / (noteHz ?? 440 * 2 ** ((this.note - 69) / 12))) });
  }

  override dispose(): void {
    live.delete(this);
    this.unsubscribe?.();
    super.dispose();
  }
}
