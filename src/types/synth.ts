/**
 * DevilboxSynth - Universal synth interface for DEViLBOX
 *
 * All synths (native Web Audio, WASM, WAM) implement this interface.
 * Tone.js synths satisfy it via duck-typing (they already have these methods).
 * This decouples synth implementations from Tone.js's ToneAudioNode base class.
 */

export interface DevilboxSynth {
  /** Native Web Audio output node — connects into the effect chain */
  readonly output: AudioNode;
  /** Human-readable synth name */
  readonly name: string;
  /** Clean up all resources */
  dispose(): void;
  /** Trigger a note attack */
  triggerAttack?(note: string | number, time?: number, velocity?: number): void;
  /** A machine with an accent of its own: `triggerAttack` gets the accent flag as a fourth argument, and the velocity is not raised for it. */
  readonly ownAccent?: boolean;
  /** A note of the song, where the synth plays it otherwise than a key of the hand (Up Rough Ting: loop pads). Else `triggerAttack`. */
  /** `keyPitch`: the key a pattern row gives the note beside the note itself (Up Rough Ting effect K), a MIDI number. `channel`: the tracker channel, which its release names again. */
  songAttack?(note: string | number, time?: number, velocity?: number, keyPitch?: number, channel?: number): void;
  /** Trigger a note release */
  triggerRelease?(note?: string | number, time?: number): void;
  /** Let go of this key only. `triggerRelease` takes (time) on many synths, so it cannot say which key. `channel`: the tracker channel that began it; none is a key of the hand. */
  releaseNote?(note: string | number, time?: number, channel?: number): void;
  /**
   * The level of one sounding key, on the 0-1 velocity scale, without a new attack. Only for a synth whose engine
   * has a level per voice: a tracker channel's volume commands reach a shared instance through it.
   * The key is the MIDI note; on OPL3, where each tracker channel has its own voice, it is the chip channel.
   */
  setKeyLevel?(key: number, level: number, time: number): void;
  /** Trigger attack then release after duration */
  triggerAttackRelease?(note: string | number, duration: number, time?: number, velocity?: number): void;
  /**
   * Prime the synth after a song load. Must be silent.
   *
   * ToneEngine calls this once per instrument after `ensureInitialized`, and
   * does nothing else to warm a synth up: it used to play a muted note, and
   * no mute was silent for every synth (release envelopes outlive it, native
   * engines have outputs beside `output`). A synth that measurably needs
   * priming does it here, in whatever way makes no sound.
   *
   * `notes` are the note names (as triggerAttack receives them) the song plays
   * on this instrument, when the load knows them. A synth that renders per note
   * renders these here, so no render runs on the trigger path.
   */
  warmUp?(notes?: readonly string[]): void;
  /** Set a named parameter */
  set?(param: string, value: number): void;
  /** True when set() takes the stored setting in the synth's own units (0-255, Hz, ...) and not the 0-1 value of a lane. */
  readonly storedUnitLanes?: boolean;
  /** Get a named parameter value */
  get?(param: string): number | undefined;
  /** Get all automatable parameters (for synths with dynamic/runtime params like VST plugins) */
  getAutomatableParams?(): Array<{ id: string; name: string; min: number; max: number; section?: string }>;
  /**
   * Set the oscillator frequency in Hz (for tracker effect commands like portamento/vibrato).
   * Synths that support mid-note pitch changes should implement this.
   * If not implemented, frequency effects are silently skipped.
   * `noteHz` is the pitch of the note the effect works on. A synth that bends relative to its note needs it when
   * several channels share the instance: the note it played last may belong to another channel.
   */
  setFrequency?(hz: number, rampTime?: number, noteHz?: number): void;
}

/**
 * Type guard: is this a DevilboxSynth (native AudioNode output) rather than a ToneAudioNode?
 * ToneAudioNodes have toDestination/toMaster methods; DevilboxSynths do not.
 */
export function isDevilboxSynth(synth: unknown): synth is DevilboxSynth {
  if (!synth || typeof synth !== 'object') return false;
  const obj = synth as Record<string, unknown>;
  // Must have a native AudioNode output
  if (!obj.output || typeof obj.output !== 'object') return false;
  // Native AudioNodes have connect/disconnect as functions and numberOfOutputs as number
  const out = obj.output as Record<string, unknown>;
  const isNativeNode = (
    typeof out.connect === 'function' &&
    typeof out.disconnect === 'function' &&
    typeof out.numberOfOutputs === 'number' &&
    // Tone.js wrappers have toDestination — native AudioNodes don't
    typeof out.toDestination !== 'function'
  );
  // Also must NOT be a ToneAudioNode itself (those have toDestination on the synth object)
  const isToneNode = typeof obj.toDestination === 'function';
  return isNativeNode && !isToneNode;
}
