/**
 * MAMEBaseSynth - Abstract Base Class for MAME-Emulated Synths
 *
 * Provides Furnace-level features for all MAME chip synths:
 * - Macro system (volume, arpeggio, duty, pitch, panning, phase reset)
 * - Tracker effects (0x00-0x0F and extended Exy)
 * - Per-operator control (for FM chips)
 * - Velocity scaling
 * - Oscilloscope data
 * - Gate enforcement
 */

import type { DevilboxSynth } from '@/types/synth';
import { getDevilboxAudioContext, timeToSeconds } from '@/utils/audio-context';
import { ensureMAMEModuleLoaded, createMAMEWorkletNode } from './mame-wasm-loader';
import type {
  MacroState,
  OperatorMacroState,
  MAMEChipCapabilities,
} from './MAMEMacroTypes';
import {
  MacroType,
  getChipCapabilities,
} from './MAMEMacroTypes';
import type { MAMEEffectTarget, EffectFlowControl } from './MAMEEffectRouter';
import { MAMEEffectRouter } from './MAMEEffectRouter';
import {
  midiToFreq,
  noteNameToMidi,
  applyPitchOffset,
} from './MAMEPitchUtils';
import { endWorklet } from '@engine/audio/endWorklet';

/**
 * Oscilloscope data callback
 */
export type OscDataCallback = (data: Float32Array) => void;

/**
 * Macro configuration for instruments
 */
export interface MAMEMacroConfig {
  type: MacroType;
  data: number[];
  loop?: number;
  release?: number;
}

/** Note name, MIDI number, or (above 127) a frequency */
function toMidiNote(note: string | number): number {
  if (typeof note === 'string') return noteNameToMidi(note);
  return note > 127 ? Math.round(12 * Math.log2(note / 440) + 69) : note;
}

/**
 * Abstract base class for all MAME synths
 */
export abstract class MAMEBaseSynth implements DevilboxSynth, MAMEEffectTarget {
  abstract readonly name: string;
  readonly output: GainNode;

  // WASM worklet
  protected workletNode: AudioWorkletNode | null = null;
  protected _initPromise!: Promise<void>;
  protected _pendingCalls: Array<{ method: string; args: unknown[] }> = [];
  /** Where the next note starts in its sample, in samples (9xx); each note uses it up. */
  private nextSampleOffset = 0;
  protected _isReady = false;
  protected _disposed = false;
  /** Why the engine did not start, else null. */
  private _engineError: unknown = null;

  // Chip info (subclasses set these)
  protected abstract readonly chipName: string;
  protected abstract readonly workletFile: string;
  protected abstract readonly processorName: string;

  /** What the chip's pitchBend() takes: its value at rest and its step per semitone. Most chips take -1..1 for 2 semitones. */
  protected readonly bendScale: { rest: number; perSemitone: number } = { rest: 0, perSemitone: 0.5 };
  private bentByEffect = false;

  /** Level and position the worklet gives the finished sound. The chip's own volume and pan belong to the knobs. */
  private noteGain = 1;
  private notePan = 128;
  /** Audio-clock time of the tracker tick being processed. */
  private tickTime: number | undefined;

  // Chip capabilities
  protected capabilities: MAMEChipCapabilities;

  // Configuration
  public config: Record<string, unknown> = {};

  // ROM loading status (for ROM-dependent chips)
  public romLoaded = false;

  /** Update the instrument store's _romsLoaded parameter (call after ROM auto-load) */
  protected _updateRomStatus(loaded: boolean): void {
    if (this._romStatusUpdated) return; // Prevent render loop
    this._romStatusUpdated = true;
    this._romMissing = !loaded;

    const chipName = this.chipName;
    const synthType = `MAME${chipName}`;
    // Also match non-MAME prefixed types (CZ101, CEM3394, SCSP)
    const altTypes = [synthType, chipName];

    const tryUpdate = (retries: number) => {
      import('../../stores/useInstrumentStore').then(({ useInstrumentStore }) => {
        const store = useInstrumentStore.getState();
        const inst = store.instruments.find((i: { synthType?: string }) =>
          altTypes.includes(i.synthType ?? '')
        );
        if (inst) {
          const params = (inst as { parameters?: Record<string, unknown> }).parameters;
          // A chip that could not find its ROM is noted, same path as song preload; the dialog opens when it is
          // played or its editor is opened. Noted even when _romsLoaded is already 0 (the default).
          if (!loaded) this._requestRomDialog(inst.id, inst.synthType ?? '', 'loaded');
          else void import('../../stores/useRomDialogStore').then((m) => m.useRomDialogStore.getState().romArrived(inst.id)).catch(() => {});
          if (params?._romsLoaded === (loaded ? 1 : 0)) return;
          store.updateInstrument(inst.id, {
            parameters: { ...params, _romsLoaded: loaded ? 1 : 0 },
          });
        } else if (retries > 0) {
          // Instrument may not be in store yet — retry after a delay
          setTimeout(() => tryUpdate(retries - 1), 500);
        }
      }).catch(() => {});
    };

    queueMicrotask(() => tryUpdate(5)); // Retry up to 5 times over 2.5s
  }
  private _romStatusUpdated = false;
  /** Set when the chip reported its ROM missing; every later note asks for the ROM again until one loads (romLoaded). */
  private _romMissing = false;

  protected _requestRomDialog(instrumentId: number, synthType: string, reason: 'loaded' | 'played'): void {
    import('../../stores/useRomDialogStore')
      .then(({ showRomDialogForInstrument }) => showRomDialogForInstrument(instrumentId, synthType, reason))
      .catch(() => {});
  }

  /** Playing a ROM-missing chip re-opens the upload dialog (no-op while one is pending for the instrument). */
  private _promptForMissingRom(): void {
    const altTypes = [`MAME${this.chipName}`, this.chipName];
    import('../../stores/useInstrumentStore').then(({ useInstrumentStore }) => {
      const inst = useInstrumentStore.getState().instruments.find((i: { synthType?: string }) =>
        altTypes.includes(i.synthType ?? ''));
      if (inst) this._requestRomDialog(inst.id, inst.synthType ?? '', 'played');
    }).catch(() => {});
  }

  // Note state
  protected currentNote: number = 60;  // MIDI note
  protected currentFreq: number = 261.63;  // Hz
  protected currentVelocity: number = 1.0;  // 0-1
  protected isNoteOn = false;
  /** Keys that are down, oldest first, each with its own start time */
  private readonly heldNotes = new Map<number, { audioTime: number; wallTime: number }>();
  protected noteOnTime: number = 0;
  /** Audio-clock time (seconds) the current note was scheduled to key on. */
  protected noteStartAudioTime: number = 0;

  // Gate enforcement
  protected static MIN_GATE_TIME = 50;  // 50ms minimum gate

  // Macro system
  protected macros: Map<MacroType, MacroState> = new Map();
  protected opMacros: OperatorMacroState[] = [];

  // Effect router
  protected effectRouter: MAMEEffectRouter;
  protected channelIndex: number = 0;

  // Pitch state
  protected basePitchOffset: number = 0;  // From pitch macro
  protected effectPitchOffset: number = 0;  // From effects
  private arpeggioSemitones = 0;            // From arpeggio macro

  // Oscilloscope
  protected oscBuffer: Float32Array | null = null;
  protected oscCallbacks: Set<OscDataCallback> = new Set();

  constructor() {
    this.output = getDevilboxAudioContext().createGain();
    this.effectRouter = new MAMEEffectRouter();

    // Set capabilities after chipName is defined by subclass
    // This will be called in subclass constructor after super()
    this.capabilities = getChipCapabilities('default');
  }

  /**
   * Initialize the synth - called by subclass after setting chip info
   */
  protected initSynth(): void {
    this.capabilities = getChipCapabilities(this.chipName);
    this._initPromise = this.initialize();

    // Initialize operator macros if FM chip
    if (this.capabilities.numOperators > 0) {
      this.opMacros = Array.from(
        { length: this.capabilities.numOperators },
        () => ({})
      );
    }
  }

  /**
   * Wait for synth to be initialized
   */
  public async ensureInitialized(): Promise<void> {
    await this._initPromise;
    // Thrown here and not in initialize(): the chips with a ROM catch there and would call it a missing ROM
    if (this._engineError !== null) throw this._engineError;
  }

  /** The engine itself did not start: no ROM upload can give it sound. */
  public get engineFailed(): boolean {
    return this._engineError !== null;
  }

  /**
   * Initialize WASM worklet
   */
  protected async initialize(): Promise<void> {
    try {
      const rawContext = getDevilboxAudioContext();

      const { wasmBinary, jsCode } = await ensureMAMEModuleLoaded(
        rawContext, this.chipName, this.workletFile
      );
      if (this._disposed) return;

      const targetNode = this.output as AudioNode;
      const { workletNode, readyPromise } = createMAMEWorkletNode(
        rawContext, this.processorName, wasmBinary, jsCode, targetNode
      );
      this.workletNode = workletNode;

      // Handle messages from worklet
      const origHandler = this.workletNode.port.onmessage;
      this.workletNode.port.onmessage = (event) => {
        if (this._disposed) return;
        this.handleWorkletMessage(event.data);
        if (origHandler && this.workletNode) origHandler.call(this.workletNode.port, event);
      };

      await readyPromise;
    } catch (err) {
      console.error(`[${this.chipName}] Initialization failed:`, err);
      if (!this._disposed) this._engineError = err;
    }
  }

  /**
   * Handle messages from worklet
   */
  protected handleWorkletMessage(data: Record<string, unknown>): void {
    switch (data.type) {
      case 'ready':
        console.log(`[${this.chipName}] WASM node ready`);
        this._isReady = true;
        // Process pending calls
        for (const call of this._pendingCalls) {
          this.processPendingCall(call);
        }
        this._pendingCalls = [];
        // Replay the oscilloscope enable for subscribers that arrived while
        // the worklet was still loading (see onOscData).
        if (this.oscCallbacks.size > 0 && this.workletNode) {
          this.workletNode.port.postMessage({ type: 'enableOsc', enabled: true });
        }
        break;

      case 'oscData':
        // Oscilloscope data from worklet
        if (data.buffer) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          this.oscBuffer = new Float32Array(data.buffer as any);
          this.oscCallbacks.forEach(cb => cb(this.oscBuffer!));
        }
        break;

      case 'error':
        console.error(`[${this.chipName}] Worklet error:`, data.message);
        break;
    }
  }

  /**
   * Process a pending call (override in subclasses for custom params)
   */
  protected processPendingCall(call: { method: string; args: unknown[] }): void {
    if (call.method === 'setParam') {
      this.setParam(call.args[0] as string, call.args[1] as number);
    } else if (call.method === 'triggerAttack') {
      this.setSampleOffset(call.args[3] as number);
      this.triggerAttack(call.args[0] as string | number, call.args[1] as number | undefined, call.args[2] as number);
    } else if (call.method === 'triggerRelease') {
      this.releaseNote(call.args[1] as string | number | undefined, call.args[0] as number | undefined);
    }
  }

  // ===========================================================================
  // Note Control (MAMEEffectTarget interface)
  // ===========================================================================

  /**
   * Trigger attack
   */
  triggerAttack(note: string | number, time?: number, velocity: number = 1): void {
    if (this._disposed) return;
    if (this._romMissing && !this.romLoaded) this._promptForMissingRom();
    const sampleOffset = this.nextSampleOffset;
    this.nextSampleOffset = 0;

    // If worklet isn't ready yet, queue the note attack
    if (!this._isReady || !this.workletNode) {
      console.log(`[${this.chipName}] triggerAttack: not ready (ready=${this._isReady}, worklet=${!!this.workletNode}), queueing note ${note}`);
      this._pendingCalls.push({ method: 'triggerAttack', args: [note, time, velocity, sampleOffset] });
      return;
    }

    // Convert note to MIDI number and frequency
    this.currentNote = toMidiNote(note);

    this.currentFreq = midiToFreq(this.currentNote);
    this.currentVelocity = velocity;
    this.isNoteOn = true;
    this.noteOnTime = Date.now();
    this.noteStartAudioTime = time ?? getDevilboxAudioContext().currentTime;
    this.heldNotes.delete(this.currentNote); // the newest key is the last one of the map
    this.heldNotes.set(this.currentNote, { audioTime: this.noteStartAudioTime, wallTime: this.noteOnTime });

    // Reset macros
    this.resetMacros();

    // Reset effect channel memory
    this.effectRouter.resetChannel(this.channelIndex);

    // A new note starts at its own pitch and volume, whatever the last one ended on
    this.arpeggioSemitones = 0;
    this.basePitchOffset = 0;
    this.effectPitchOffset = 0;
    this.restoreBend();
    if (this.noteGain !== 1) this.writeNoteMix(1, this.notePan);

    // Write to worklet. The offset carries the time of its note, so it waits in the queue just before it.
    if (sampleOffset > 0) this.workletNode.port.postMessage({ type: 'setSampleOffset', offset: sampleOffset, time });
    this.writeKeyOn(this.currentNote, velocity, time);
  }

  /**
   * Trigger release of the newest key. A caller that knows which key went up uses releaseNote.
   */
  triggerRelease(time?: number): void {
    this.releaseNote(undefined, time);
  }

  /**
   * Release one key. The others that are held keep sounding, and so do their macros.
   */
  releaseNote(note: string | number | undefined, time?: number): void {
    if (this._disposed) return;
    // The attack is waiting too: a release dropped here leaves the note hanging once the chip is ready
    if (!this._isReady || !this.workletNode) {
      this._pendingCalls.push({ method: 'triggerRelease', args: [time, note] });
      return;
    }

    const key = note === undefined ? this.currentNote : toMidiNote(note);
    const held = this.heldNotes.get(key);

    // Scheduled release: the worklet keys off at the audio-clock time, held at
    // least MIN_GATE_TIME after the note's own start time. No wall-clock wait.
    if (time !== undefined) {
      this.keyUp(key, Math.max(time, (held?.audioTime ?? this.noteStartAudioTime) + MAMEBaseSynth.MIN_GATE_TIME / 1000));
      return;
    }

    // Enforce minimum gate time
    const elapsed = Date.now() - (held?.wallTime ?? this.noteOnTime);
    if (elapsed < MAMEBaseSynth.MIN_GATE_TIME) {
      setTimeout(() => this.releaseNote(key), MAMEBaseSynth.MIN_GATE_TIME - elapsed);
      return;
    }
    this.keyUp(key);
  }

  /** Key-off of one key to the chip, and the bookkeeping of the keys still down */
  private keyUp(key: number, time?: number): void {
    this.heldNotes.delete(key);
    if (this.heldNotes.size === 0) this.releaseMacros();
    this.writeKeyOff(time, key);
    this.settleHeldNotes();
  }

  /** After a key went up: macros and effects follow the newest key still down, or rest when there is none */
  private settleHeldNotes(): void {
    this.isNoteOn = this.heldNotes.size > 0;
    if (!this.isNoteOn || this.heldNotes.has(this.currentNote)) return;
    this.currentNote = [...this.heldNotes.keys()][this.heldNotes.size - 1];
    this.currentFreq = midiToFreq(this.currentNote);
  }

  /**
   * Attack + Release with duration
   */
  triggerAttackRelease(note: string | number, duration: string | number, time?: number, velocity?: number): void {
    if (this._disposed) return;
    this.triggerAttack(note, time, velocity || 1);

    // Capture the note NOW — by the time setTimeout fires, this.currentNote
    // may have been overwritten by a subsequent triggerAttack call.
    const capturedNote = this.currentNote;
    const held = this.heldNotes.get(capturedNote);

    const d = timeToSeconds(duration);

    // The chip key-off is sent now, stamped with its audio-clock time; the
    // worklet applies it at that frame. Held at least MIN_GATE_TIME.
    const now = getDevilboxAudioContext().currentTime;
    if (!this._isReady || !this.workletNode) {
      this._pendingCalls.push({ method: 'triggerRelease', args: [(time ?? now) + d, note] });
      return;
    }
    const releaseAt = Math.max((time ?? now) + d, this.noteStartAudioTime + MAMEBaseSynth.MIN_GATE_TIME / 1000);
    // Send noteOff directly with the captured note, not this.currentNote
    // which may point to a newer note by now
    this.workletNode.port.postMessage({ type: 'noteOff', note: capturedNote, time: releaseAt });

    // Macro release and flag bookkeeping at the same moment, on the wall clock.
    setTimeout(() => {
      // The same key may have been struck again since
      if (!this._disposed && this.workletNode && this.heldNotes.get(capturedNote) === held) {
        this.heldNotes.delete(capturedNote);
        if (this.heldNotes.size === 0) this.releaseMacros();
        this.settleHeldNotes();
      }
    }, Math.max(0, (releaseAt - now) * 1000));
  }

  /**
   * Release all notes
   */
  releaseAll(): void {
    // Keys still waiting for the chip are cancelled as well
    this._pendingCalls = this._pendingCalls.filter((c) => c.method !== 'triggerAttack' && c.method !== 'triggerRelease');
    if (!this.workletNode || this._disposed) return;
    this.workletNode.port.postMessage({ type: 'allNotesOff' });
    this.noteStartAudioTime = 0; // a note scheduled ahead is cancelled too
    this.heldNotes.clear();
    // The chips keep a bend across notes: Stop in the middle of a slide must not detune the next note
    this.restoreBend();
    if (this.noteGain !== 1 || this.notePan !== 128) this.writeNoteMix(1, 128);
    this.isNoteOn = false;
  }

  // ===========================================================================
  // MAMEEffectTarget Interface Implementation
  // ===========================================================================

  /**
   * Set frequency directly
   */
  setFrequency(freq: number): void {
    this.currentFreq = freq;
    this.writeFrequency(freq);
  }

  /**
   * Set pitch offset (in linear frequency units)
   */
  setPitchOffset(offset: number): void {
    this.effectPitchOffset = offset;
    this.writeOffsetPitch();
  }

  /**
   * Set the note's volume (0-64 XM scale). Not named setVolume: many chips use that name for their 0-1 knob.
   */
  setNoteVolume(volume: number): void {
    const normalized = volume / 64;
    this.writeVolume(normalized * this.currentVelocity);
  }

  /**
   * Set panning (0-255, 128 = center)
   */
  setPanning(pan: number): void {
    this.writePanning(pan);
  }

  /**
   * Start the next note this many samples into its sample (9xx, for PCM chips). Call it before the note.
   */
  setSampleOffset(offset: number): void {
    this.nextSampleOffset = offset;
  }

  /**
   * Retrigger note
   */
  retriggerNote(velocity: number): void {
    if (this.noteGain !== 1) this.writeNoteMix(1, this.notePan);
    this.writeKeyOn(this.currentNote, velocity);
  }

  /**
   * Cut note (instant silence)
   */
  cutNote(): void {
    this.writeVolume(0);
    this.isNoteOn = false;
  }

  // ===========================================================================
  // Abstract Methods - Subclasses Must Implement
  // ===========================================================================

  /**
   * Write key-on to chip
   */
  protected abstract writeKeyOn(note: number, velocity: number, time?: number): void;

  /**
   * Write the key-off of one note to the chip. Chips with one sound for all keys override this.
   */
  protected writeKeyOff(time: number | undefined, note: number): void {
    this.workletNode?.port.postMessage({ type: 'noteOff', note, time });
  }

  /** The body of setKeyLevel for a chip whose shim has setNoteVolume. Only those chips have a setKeyLevel: ToneEngine asks for it. */
  protected writeKeyLevel(midi: number, level: number, time: number): void {
    if (!this.workletNode || this._disposed) return;
    this.workletNode.port.postMessage({ type: 'setNoteVolume', note: midi, velocity: Math.floor(level * 127), time });
  }

  /**
   * Write frequency to chip: the sounding note is bent from its own pitch, the one pitch input the chip wrappers have.
   * Chips with a direct pitch message override this.
   */
  protected writeFrequency(freq: number): void {
    if (!this.workletNode || this._disposed || !(freq > 0)) return;
    const semitones = 12 * Math.log2(freq / midiToFreq(this.currentNote));
    this.bentByEffect = Math.abs(semitones) > 0.001;
    this.postBend(this.bentByEffect ? semitones : 0);
  }

  private postBend(semitones: number): void {
    const { rest, perSemitone } = this.bendScale;
    this.post({ type: 'pitchBend', value: rest + semitones * perSemitone });
  }

  private restoreBend(): void {
    if (!this.bentByEffect) return;
    this.bentByEffect = false;
    this.postBend(0);
  }

  /** The note's pitch with the arpeggio macro, the pitch macro and the pitch effects together. */
  private writeOffsetPitch(): void {
    const freq = this.currentFreq * Math.pow(2, this.arpeggioSemitones / 12);
    this.writeFrequency(applyPitchOffset(freq, this.basePitchOffset + this.effectPitchOffset));
  }

  /** Send a note-level write for its own tick, and never before the note it belongs to: both are sent ahead of time. */
  protected post(message: { type: string } & Record<string, unknown>): void {
    if (!this.workletNode || this._disposed) return;
    const time = this.tickTime === undefined ? this.noteStartAudioTime : Math.max(this.tickTime, this.noteStartAudioTime);
    this.workletNode.port.postMessage({ ...message, time });
  }

  private writeNoteMix(gain: number, pan: number): void {
    this.noteGain = gain;
    this.notePan = pan;
    this.post({ type: 'setNoteMix', gain, pan });
  }

  /**
   * Write the note's volume (0-1 normalized, velocity included). The chip already plays the velocity it got at key-on.
   */
  protected writeVolume(volume: number): void {
    this.writeNoteMix(this.currentVelocity > 0 ? volume / this.currentVelocity : 0, this.notePan);
  }

  /**
   * Write the note's panning (0-255, 128 = center)
   */
  protected writePanning(pan: number): void {
    this.writeNoteMix(this.noteGain, pan);
  }

  // ===========================================================================
  // Optional Override Methods
  // ===========================================================================

  /**
   * Write duty cycle / noise mode (PSG/NES style chips)
   */
  protected writeDuty(_duty: number): void {}

  /**
   * Write wavetable select (wavetable chips)
   */
  protected writeWavetableSelect(_index: number): void {}

  /**
   * Write phase reset
   */
  protected writePhaseReset(): void {
    this.post({ type: 'phaseReset' });
  }

  // ===========================================================================
  // FM Operator Control (override in FM synths)
  // ===========================================================================

  /**
   * Set operator Total Level (amplitude)
   */
  setOperatorTL(op: number, tl: number): void {
    if (!this.workletNode || this._disposed) return;
    this.workletNode.port.postMessage({
      type: 'setOperatorParam',
      op,
      param: 'tl',
      value: tl,
    });
  }

  /**
   * Set operator Attack Rate
   */
  setOperatorAR(op: number, ar: number): void {
    if (!this.workletNode || this._disposed) return;
    this.workletNode.port.postMessage({
      type: 'setOperatorParam',
      op,
      param: 'ar',
      value: ar,
    });
  }

  /**
   * Set operator Decay Rate
   */
  setOperatorDR(op: number, dr: number): void {
    if (!this.workletNode || this._disposed) return;
    this.workletNode.port.postMessage({
      type: 'setOperatorParam',
      op,
      param: 'dr',
      value: dr,
    });
  }

  /**
   * Set operator Sustain Level
   */
  setOperatorSL(op: number, sl: number): void {
    if (!this.workletNode || this._disposed) return;
    this.workletNode.port.postMessage({
      type: 'setOperatorParam',
      op,
      param: 'sl',
      value: sl,
    });
  }

  /**
   * Set operator Release Rate
   */
  setOperatorRR(op: number, rr: number): void {
    if (!this.workletNode || this._disposed) return;
    this.workletNode.port.postMessage({
      type: 'setOperatorParam',
      op,
      param: 'rr',
      value: rr,
    });
  }

  /**
   * Set operator Multiplier
   */
  setOperatorMult(op: number, mult: number): void {
    if (!this.workletNode || this._disposed) return;
    this.workletNode.port.postMessage({
      type: 'setOperatorParam',
      op,
      param: 'mult',
      value: mult,
    });
  }

  /**
   * Set operator Detune
   */
  setOperatorDetune(op: number, dt: number): void {
    if (!this.workletNode || this._disposed) return;
    this.workletNode.port.postMessage({
      type: 'setOperatorParam',
      op,
      param: 'dt',
      value: dt,
    });
  }

  // ===========================================================================
  // Macro System
  // ===========================================================================

  /**
   * Set a macro for this instrument
   */
  setMacro(config: MAMEMacroConfig): void {
    const state: MacroState = {
      type: config.type,
      data: config.data,
      loop: config.loop ?? -1,
      release: config.release ?? -1,
      position: 0,
      active: config.data.length > 1, // one step is the editor's empty macro
      released: false,
    };
    this.macros.set(config.type, state);
  }

  /**
   * Set multiple macros at once
   */
  setMacros(configs: MAMEMacroConfig[]): void {
    for (const config of configs) {
      this.setMacro(config);
    }
  }

  /** The speech chips take their words and vowels here: text is no chip register, so setParam cannot carry it. */
  setTextParam?(key: string, value: string): void;

  /** The macros and the words a stored instrument carries (called by the chip loader when the synth is made). */
  applyStoredParameters(params: Record<string, unknown> | undefined): void {
    if (Array.isArray(params?.macros)) this.setMacros(params.macros as MAMEMacroConfig[]);
    for (const key of ['speechText', 'vowelSequence']) {
      const text = params?.[key];
      if (typeof text === 'string') this.setTextParam?.(key, text);
    }
  }

  /**
   * Clear all macros
   */
  clearMacros(): void {
    this.macros.clear();
  }

  /**
   * Reset macro positions (on note-on)
   */
  protected resetMacros(): void {
    this.macros.forEach(macro => {
      macro.position = 0;
      macro.holding = false;
      macro.released = false;
    });

    // Reset operator macros too
    for (const opMacro of this.opMacros) {
      for (const key of Object.keys(opMacro) as Array<keyof OperatorMacroState>) {
        const macro = opMacro[key];
        if (macro) {
          macro.position = 0;
          macro.released = false;
        }
      }
    }
  }

  /**
   * Trigger macro release phase
   */
  protected releaseMacros(): void {
    this.macros.forEach(macro => {
      macro.released = true;
      // Jump to release point if set
      if (macro.release >= 0 && macro.release < macro.data.length) {
        macro.position = macro.release;
        macro.holding = false;
      }
    });

    // Release operator macros
    for (const opMacro of this.opMacros) {
      for (const key of Object.keys(opMacro) as Array<keyof OperatorMacroState>) {
        const macro = opMacro[key];
        if (macro) {
          macro.released = true;
          if (macro.release >= 0 && macro.release < macro.data.length) {
            macro.position = macro.release;
          }
        }
      }
    }
  }

  /**
   * Process a single tracker tick (call from tracker replayer)
   *
   * Advances macros and applies their values to the synth.
   */
  processTick(time?: number): void {
    this.tickTime = time;

    // Process each active macro
    this.macros.forEach((macro, type) => {
      if (!macro.active || macro.data.length === 0) return;
      // After key-off only a macro with a release point goes on
      const releasing = macro.released && macro.release >= 0;
      if (!this.isNoteOn && !releasing) return;

      // Get current value
      let pos = macro.position;
      if (pos >= macro.data.length) pos = macro.data.length - 1;
      const val = macro.data[pos];

      // A Phase Reset held at its last step would restart the wave on every tick
      if (!(macro.holding && type === MacroType.PHASE_RESET)) this.applyMacroValue(type, val);

      // Advance position
      pos++;
      if (pos >= macro.data.length) {
        // Handle loop
        if (macro.loop >= 0 && !(releasing && macro.loop < macro.release)) {
          pos = macro.loop;
        } else {
          pos = macro.data.length - 1;  // Stay at last value
          macro.holding = true;
        }
      }
      macro.position = pos;
    });

    // Process operator macros (for FM chips)
    if (this.isNoteOn) this.processOperatorMacros();
    this.tickTime = undefined;
  }

  /**
   * Apply a single macro value
   */
  protected applyMacroValue(type: MacroType, value: number): void {
    switch (type) {
      case MacroType.VOLUME: {
        // Volume: 0-127 scale
        const vol = (value / 127) * this.currentVelocity;
        this.writeVolume(vol);
        break;
      }

      case MacroType.ARPEGGIO: {
        // Arpeggio: relative semitones (signed)
        this.arpeggioSemitones = value > 127 ? value - 256 : value;
        this.writeOffsetPitch();
        break;
      }

      case MacroType.DUTY:
        // Duty cycle / noise mode
        this.writeDuty(value);
        break;

      case MacroType.WAVETABLE:
        // Wavetable select
        this.writeWavetableSelect(value);
        break;

      case MacroType.PITCH: {
        // Pitch: relative cents (signed)
        this.basePitchOffset = (value > 127 ? value - 256 : value) * 0.64; // 64 offset units are a semitone
        this.writeOffsetPitch();
        break;
      }

      case MacroType.PANNING: {
        // Panning: -127 to 127, convert to 0-255
        const pan = value > 127 ? value - 256 : value;
        this.writePanning(128 + pan);
        break;
      }

      case MacroType.PHASE_RESET:
        // Phase reset on non-zero
        if (value !== 0) {
          this.writePhaseReset();
        }
        break;

      // FM-specific macros
      case MacroType.ALG:
        this.setFMAlgorithm(value);
        break;

      case MacroType.FB:
        this.setFMFeedback(value);
        break;

      case MacroType.FMS:
        this.setFMSensitivity(value);
        break;

      case MacroType.AMS:
        this.setAMSensitivity(value);
        break;
    }
  }

  /**
   * Process operator-level macros
   */
  protected processOperatorMacros(): void {
    for (let op = 0; op < this.opMacros.length; op++) {
      const opMacro = this.opMacros[op];
      if (!opMacro) continue;

      // TL macro
      if (opMacro.tl?.active) {
        const val = this.advanceOpMacro(opMacro.tl);
        this.setOperatorTL(op, val);
      }

      // AR macro
      if (opMacro.ar?.active) {
        const val = this.advanceOpMacro(opMacro.ar);
        this.setOperatorAR(op, val);
      }

      // DR macro
      if (opMacro.dr?.active) {
        const val = this.advanceOpMacro(opMacro.dr);
        this.setOperatorDR(op, val);
      }

      // SL macro
      if (opMacro.sl?.active) {
        const val = this.advanceOpMacro(opMacro.sl);
        this.setOperatorSL(op, val);
      }

      // RR macro
      if (opMacro.rr?.active) {
        const val = this.advanceOpMacro(opMacro.rr);
        this.setOperatorRR(op, val);
      }

      // MULT macro
      if (opMacro.mult?.active) {
        const val = this.advanceOpMacro(opMacro.mult);
        this.setOperatorMult(op, val);
      }

      // DT macro
      if (opMacro.dt?.active) {
        const val = this.advanceOpMacro(opMacro.dt);
        this.setOperatorDetune(op, val);
      }
    }
  }

  /**
   * Advance an operator macro and return current value
   */
  protected advanceOpMacro(macro: MacroState): number {
    if (!macro.active || macro.data.length === 0) return 0;

    let pos = macro.position;
    if (pos >= macro.data.length) pos = macro.data.length - 1;
    const val = macro.data[pos];

    // Advance
    pos++;
    if (pos >= macro.data.length) {
      pos = macro.loop >= 0 ? macro.loop : macro.data.length - 1;
    }
    macro.position = pos;

    return val;
  }

  // ===========================================================================
  // FM Chip Settings (override in FM synths)
  // ===========================================================================

  /**
   * Set FM algorithm
   */
  protected setFMAlgorithm(_alg: number): void {}

  /**
   * Set FM feedback
   */
  protected setFMFeedback(_fb: number): void {}

  /**
   * Set FM sensitivity
   */
  protected setFMSensitivity(_fms: number): void {}

  /**
   * Set AM sensitivity
   */
  protected setAMSensitivity(_ams: number): void {}

  // ===========================================================================
  // Effect Processing
  // ===========================================================================

  /**
   * Process effect on tick 0
   */
  processEffectTick0(
    effect: string | null,
    baseFreq: number,
    currentRow: number
  ): EffectFlowControl {
    return this.effectRouter.processTickZero(
      effect,
      this.channelIndex,
      baseFreq,
      currentRow,
      this
    );
  }

  /**
   * Process effect on tick N
   */
  processEffectTickN(effect: string | null, tick: number): void {
    this.effectRouter.processTickN(effect, this.channelIndex, tick, this);
  }

  /**
   * Check if effect has note delay
   */
  hasNoteDelay(effect: string | null): boolean {
    return this.effectRouter.hasNoteDelay(effect);
  }

  /**
   * Get note delay tick
   */
  getNoteDelayTick(effect: string | null): number {
    return this.effectRouter.getNoteDelayTick(effect);
  }

  /**
   * Set effect channel index
   */
  setChannelIndex(channel: number): void {
    this.channelIndex = channel;
  }

  // ===========================================================================
  // Oscilloscope
  // ===========================================================================

  /**
   * Get oscilloscope data (latest buffer)
   */
  getOscData(): Float32Array | null {
    return this.oscBuffer;
  }

  /**
   * Subscribe to oscilloscope data updates
   * Returns unsubscribe function
   */
  onOscData(callback: OscDataCallback): () => void {
    this.oscCallbacks.add(callback);

    // Request oscilloscope data from worklet. The scope component usually
    // mounts BEFORE the worklet finishes loading, so the enable must also be
    // replayed when the worklet reports ready — sending it only here left the
    // scope permanently idle whenever the subscription won the race.
    if (this.workletNode && this._isReady) {
      this.workletNode.port.postMessage({ type: 'enableOsc', enabled: true });
    }

    return () => {
      this.oscCallbacks.delete(callback);
      if (this.oscCallbacks.size === 0 && this.workletNode && this._isReady) {
        this.workletNode.port.postMessage({ type: 'enableOsc', enabled: false });
      }
    };
  }

  // ===========================================================================
  // Parameters
  // ===========================================================================

  /**
   * Set a named parameter (generic)
   */
  setParam(param: string, value: number): void {
    if (!this._isReady) {
      this._pendingCalls.push({ method: 'setParam', args: [param, value] });
      return;
    }
    // Subclasses override to map param names to IDs — unhandled params are expected
  }

  /**
   * Load sample data into chip RAM (for PCM chips)
   * @param offset Byte address in the chip RAM
   * @param data Signed samples; 16-bit samples are big-endian (SCSP)
   */
  loadSample(offset: number, data: Uint8Array): void {
    if (!this.workletNode || this._disposed) return;
    // A copy: `data` can be a view on a part of a larger buffer, and the caller keeps its own
    const bytes = data.slice().buffer;
    this.workletNode.port.postMessage({ type: 'loadSample', offset, data: bytes, size: data.length }, [bytes]);
  }

  /**
   * Configure a voice/slot for sample playback (SCSP). A note takes the lowest free slot, so configure
   * every slot that may sound; 256 samples are one cycle of the note.
   * @param sampleAddr Start of the sample in the chip RAM, in bytes
   * @param loopStart Loop start, in samples (not bytes) from sampleAddr
   * @param loopEnd Loop end, in samples (not bytes) from sampleAddr: the first sample not played.
   *   Without a loop the note ends here
   * @param format 0 = 16-bit samples (default), 1 = 8-bit samples
   */
  configureSlot(
    slot: number,
    sampleAddr: number,
    loopStart: number,
    loopEnd: number,
    loop: boolean,
    format?: number
  ): void {
    if (!this.workletNode || this._disposed) return;
    this.workletNode.port.postMessage({
      type: 'configureSlot',
      slot,
      sampleAddr,
      loopStart,
      loopEnd,
      loop,
      format: format ?? 0,
    });
  }

  // ===========================================================================
  // Audio Diagnostics
  // ===========================================================================

  /**
   * Diagnostic: bypass Tone.js routing and test worklet audio directly.
   *
   * Call from browser console:
   *   window._toneEngine.instruments.get((0 << 16) | 0xFFFF).debugTestAudio()
   *
   * If you hear sound → routing chain is broken (worklet is fine).
   * If silence → worklet/WASM is the issue.
   */
  debugTestAudio(): void {
    const ctx = getDevilboxAudioContext();
    console.log(`[${this.chipName}] === DEBUG TEST AUDIO ===`);
    console.log(`  AudioContext state: ${ctx.state}`);
    console.log(`  sampleRate: ${ctx.sampleRate}`);
    console.log(`  workletNode: ${this.workletNode ? 'exists' : 'NULL'}`);
    console.log(`  _isReady: ${this._isReady}`);
    console.log(`  _disposed: ${this._disposed}`);
    console.log(`  output.gain.value: ${this.output.gain.value}`);
    console.log(`  currentNote: ${this.currentNote}`);

    if (!this.workletNode) {
      console.error(`[${this.chipName}] Cannot test: workletNode is null`);
      return;
    }

    // Create a bypass gain node connected directly to destination
    const bypass = ctx.createGain();
    bypass.gain.value = 0.3;

    // Connect: workletNode → bypass → destination
    this.workletNode.connect(bypass);
    bypass.connect(ctx.destination);

    // Also create an AnalyserNode to measure if audio is present
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    this.workletNode.connect(analyser);

    console.log(`[${this.chipName}] Bypass connected. Sending noteOn...`);

    // Send a note
    this.workletNode.port.postMessage({
      type: 'noteOn',
      note: 60,
      velocity: 100,
    });

    // Check analyser data after a short delay
    setTimeout(() => {
      const dataArray = new Float32Array(analyser.fftSize);
      analyser.getFloatTimeDomainData(dataArray);
      const maxVal = dataArray.reduce((max, v) => Math.max(max, Math.abs(v)), 0);
      console.log(`[${this.chipName}] Analyser peak after 200ms: ${maxVal.toFixed(6)}`);
      if (maxVal > 0.0001) {
        console.log(`[${this.chipName}] ✓ Worklet IS producing audio! Peak: ${maxVal.toFixed(4)}`);
        console.log(`[${this.chipName}] → The bug is in the Tone.js routing chain, not in WASM.`);
      } else {
        console.log(`[${this.chipName}] ✗ Worklet is NOT producing audio.`);
        console.log(`[${this.chipName}] → The bug is in the WASM/worklet, not in routing.`);
      }
    }, 200);

    // Clean up after 3 seconds
    setTimeout(() => {
      this.workletNode?.port.postMessage({ type: 'noteOff', note: 60 });
      try {
        this.workletNode?.disconnect(bypass);
        this.workletNode?.disconnect(analyser);
        bypass.disconnect();
        analyser.disconnect();
      } catch { /* ignore */ }
      console.log(`[${this.chipName}] Bypass test cleaned up.`);
    }, 3000);
  }

  /**
   * Diagnostic: dump the full audio routing state for this synth.
   * Call from browser console:
   *   window._toneEngine.instruments.get((0 << 16) | 0xFFFF).debugDumpRouting()
   */
  debugDumpRouting(): void {
    const ctx = getDevilboxAudioContext();
    console.log(`[${this.chipName}] === ROUTING DEBUG ===`);
    console.log(`  AudioContext.state: ${ctx.state}`);
    console.log(`  output: GainNode, gain=${this.output.gain.value.toFixed(4)}`);
    console.log(`  output.numberOfOutputs: ${this.output.numberOfOutputs}`);
    console.log(`  output.context === audioCtx: ${this.output.context === ctx}`);
    console.log(`  workletNode: ${this.workletNode ? 'exists' : 'NULL'}`);
    if (this.workletNode) {
      console.log(`  workletNode.numberOfOutputs: ${this.workletNode.numberOfOutputs}`);
      console.log(`  workletNode.channelCount: ${this.workletNode.channelCount}`);
    }
    console.log(`  _isReady: ${this._isReady}`);
    console.log(`  _disposed: ${this._disposed}`);
    console.log(`  isNoteOn: ${this.isNoteOn}`);
  }

  // ===========================================================================
  // Cleanup
  // ===========================================================================

  /**
   * Generic setter used by callers that do not know the chip's parameter table
   * (the MCP bridge, automation). Only 'volume' is handled here — it drives the
   * output GainNode rather than a chip register. EVERYTHING else must fall through
   * to setParam(), which owns the per-chip mapping; dropping it silently made
   * `set('romSpeech', 27)` report success while doing nothing at all.
   */
  set(param: string, value: number): void {
    if (param === 'volume') {
      this.output.gain.setValueAtTime(value, this.output.context.currentTime);
      return;
    }
    this.setParam(param, value);
  }

  get(param: string): number | undefined {
    switch (param) {
      case 'volume': return this.output.gain.value;
      default: return undefined;
    }
  }

  /**
   * Dispose of the synth
   */
  dispose(): void {
    this._disposed = true;
    if (this.workletNode) {
      endWorklet(this.workletNode);
      this.workletNode = null;
    }
    this.oscCallbacks.clear();
    this.output.disconnect();
  }
}
