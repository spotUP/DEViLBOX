
import { MAMEBaseSynth } from '@engine/mame/MAMEBaseSynth';
import { loadTR707ROMs } from '@engine/mame/MAMEROMLoader';
import { TR707_ROM_SIZE, TR707_SOUND_BANKS, loadBankROM, setUserBankROM } from './soundBanks';

/**
 * TR-707 Parameter IDs (matching C++ enum)
 */
const TR707Param = {
  VOLUME: 0,
  BASS_LEVEL: 1,
  SNARE_LEVEL: 2,
  LOWTOM_LEVEL: 3,
  MIDTOM_LEVEL: 4,
  HITOM_LEVEL: 5,
  RIMSHOT_LEVEL: 6,
  HANDCLAP_LEVEL: 7,
  HIHAT_LEVEL: 8,
  CRASH_LEVEL: 9,
  RIDE_LEVEL: 10,
  ACCENT: 11,
  DECAY: 12,
} as const;

/**
 * TR-707 MIDI Drum Note Mapping (General MIDI compatible)
 */
export const TR707DrumMap = {
  BASS_1: 36,
  BASS_2: 35,
  SNARE_1: 38,
  SNARE_2: 40,
  LOW_TOM: 41,
  MID_TOM: 47,
  HI_TOM: 50,
  RIMSHOT: 37,
  COWBELL: 56,
  HANDCLAP: 39,
  TAMBOURINE: 54,
  CLOSED_HIHAT: 42,
  OPEN_HIHAT: 46,
  CRASH: 49,
  RIDE: 51,
} as const;

/**
 * TR-707 Presets (mix level configurations)
 */
export const TR707Preset = {
  STANDARD: 0,
  HEAVY_BASS: 1,
  BRIGHT: 2,
  SOFT: 3,
  LATIN: 4,
  ELECTRONIC: 5,
  JAZZ: 6,
  ROCK: 7,
} as const;

/**
 * TR-707 Drum Machine - 10-Voice PCM Synthesizer (WASM)
 *
 * Roland TR-707 drum machine with analog signal conditioning.
 * Compiled to WebAssembly with inlined DSP components from MAME.
 *
 * The TR-707 was Roland's first fully digital drum machine (1984), using
 * PCM samples of real drum sounds stored in ROM, processed through analog
 * RC envelope generators, bandpass filters, and a stereo mixer.
 *
 * Features:
 * - 10 voices: 8 multiplexed PCM + 2 independent cymbal
 * - 15 drum sounds with variations (bass 1/2, snare 1/2, rim/cowbell, etc.)
 * - RC exponential envelope generators per voice
 * - Bandpass and lowpass filter chain per voice
 * - Fixed stereo panning per voice
 * - Per-voice volume controls
 * - Accent control affecting envelope attack amplitude
 * - Open/closed hi-hat with separate decay rates
 * - General MIDI drum note mapping
 *
 * ROM format: [IC34+IC35 64KB voices | IC19 32KB crash | IC22 32KB ride]
 * Total: 128KB
 *
 * Now extends MAMEBaseSynth for:
 * - Macro system (volume, arpeggio, pitch, panning)
 * - Tracker effects (0x00-0x0F and Exy)
 * - Velocity scaling
 * - Oscilloscope support
 */
export class TR707Synth extends MAMEBaseSynth {
  readonly name = 'TR707Synth';

  // MAMEBaseSynth chip configuration
  protected readonly chipName = 'TR707';
  protected readonly workletFile = 'TR707.worklet.js';
  protected readonly processorName = 'tr707-processor';
  protected override readonly bendScale = { rest: 0, perSemitone: 4096 };

  /** Index into TR707_SOUND_BANKS. */
  private _soundBank?: number;
  /** The 707's own ROM: every bank is laid over it. */
  private _ownROM?: Uint8Array;
  private _bankLoad?: Promise<void>;

  constructor() {
    super();
    this.initSynth();
  }

  /**
   * Override initialize to load ROMs before worklet initialization
   */
  protected async initialize(): Promise<void> {
    try {
      const romData = await loadTR707ROMs();

      // Call parent initialize first to set up worklet
      await super.initialize();

      if (!romData) {
        console.warn('[TR707] ROM not found — synth will be silent until ROM is uploaded');
        this._updateRomStatus(false);
        return;
      }

      // Load ROMs into the synth
      this.loadCombinedROM(romData);
      await this._bankLoad; // a song renders with its saved bank from the first note

      this.romLoaded = true;
      this._updateRomStatus(true);
      console.log('[TR707] ROM loaded successfully');
    } catch (error) {
      console.error('[TR707] ROM loading failed:', error);
      console.error('Place ROM files in /public/roms/tr707/ - see /public/roms/README.md');
      this._updateRomStatus(false);
      // Continue anyway - synth will work but be silent
    }
  }

  // ===========================================================================
  // MAMEBaseSynth Abstract Method Implementations
  // ===========================================================================

  protected writeKeyOn(note: number, velocity: number, time?: number): void {
    if (!this.workletNode || this._disposed) return;

    this.workletNode.port.postMessage({
      type: 'noteOn',
      note,
      velocity: Math.floor(velocity * 127),
      time,
    });
  }

  /** One key's level, so the other channels' notes keep theirs. */
  setKeyLevel(midi: number, level: number, time: number): void {
    this.writeKeyLevel(midi, level, time);
  }

  protected writeKeyOff(time: number | undefined, note: number): void {
    if (!this.workletNode || this._disposed) return;
    if (note !== this.currentNote) return; // the chip damps all drums at once: only the newest key does that
    this.workletNode.port.postMessage({ type: 'allNotesOff', time, release: true });
  }

  // ===========================================================================
  // ROM loading
  // ===========================================================================

  /**
   * Load ROM data
   * @param offset ROM offset: 0=voices (64KB), 0x10000=crash (32KB), 0x18000=ride (32KB)
   *               Or pass offset=0 with all data combined (128KB)
   * @param data ROM data (Uint8Array)
   */
  loadROM(offset: number, data: Uint8Array): void {
    this.postROM(offset, data);
    const own = this._ownROM?.slice() ?? new Uint8Array(TR707_ROM_SIZE);
    own.set(data.subarray(0, TR707_ROM_SIZE - offset), offset);
    this._ownROM = own;
    if (this._soundBank) this._bankLoad = this.applySoundBank();
  }

  private postROM(offset: number, data: Uint8Array): void {
    if (!this.workletNode || this._disposed) return;
    this.workletNode.port.postMessage({
      type: 'loadROM',
      offset,
      data: data.buffer,
      size: data.length,
    }, [data.buffer.slice(0)]);
  }

  /** Take the ROM files the user chose for a bank (upload dialog). `rom` is the key of the bank. */
  loadUserBank(rom: string, data: Uint8Array): void {
    setUserBankROM(rom, data);
    const bank = TR707_SOUND_BANKS[this._soundBank ?? 0];
    if ('rom' in bank && bank.rom === rom) this._bankLoad = this.applySoundBank();
  }

  /**
   * Note the missing ROM files of a bank for the instrument that plays it. The dialog opens when the bank is
   * chosen in that instrument's editor, or when the editor is opened; not when a song loads.
   */
  private askForBankROM(index: number, rom: string): void {
    import('../../stores/useInstrumentStore').then(({ useInstrumentStore }) => {
      const machines = useInstrumentStore.getState().instruments.filter((i) => i.synthType === 'MAMETR707');
      const owner = machines.find((i) => Number(i.parameters?.sound_bank) === index) ?? machines[0];
      if (owner) this._requestRomDialog(owner.id, rom, 'loaded');
    }).catch(() => {});
  }

  /**
   * Put the sounds of the chosen bank into the chip. If its file does not load, the chip keeps the sound it has; a bank
   * without the user's ROM files plays the 707 and asks for them.
   */
  private async applySoundBank(): Promise<void> {
    const bank = this._soundBank ?? 0;
    const rom = this._ownROM;
    if (!rom) return; // loadROM applies the bank
    try {
      const image = await loadBankROM(bank, rom);
      // A later choice or another ROM came in while the file loaded
      if (bank !== this._soundBank || rom !== this._ownROM) return;
      this.postROM(0, image ?? rom.slice());
      const chosen = TR707_SOUND_BANKS[bank];
      if (!image && 'rom' in chosen) this.askForBankROM(bank, chosen.rom);
    } catch (error) {
      console.error(`[TR707] Sound bank ${TR707_SOUND_BANKS[bank].label} did not load:`, error);
    }
  }

  /** Choose the sound bank: an index into TR707_SOUND_BANKS. */
  setSoundBank(value: number): void {
    const bank = Math.max(0, Math.min(TR707_SOUND_BANKS.length - 1, Math.round(value)));
    const before = this._soundBank ?? 0;
    this._soundBank = bank;
    if (bank !== before) this._bankLoad = this.applySoundBank();
  }

  /**
   * Load all ROMs as a single combined blob (128KB)
   * Format: [IC34+IC35 64KB | IC19 32KB | IC22 32KB]
   */
  loadCombinedROM(data: Uint8Array): void {
    this.loadROM(0, data);
  }

  /**
   * Load individual ROMs
   * @param voices IC34+IC35 combined mux voice ROM (64KB)
   * @param crash IC19 crash cymbal ROM (32KB)
   * @param ride IC22 ride cymbal ROM (32KB)
   */
  loadROMs(voices: Uint8Array, crash: Uint8Array, ride: Uint8Array): void {
    this.loadROM(0, voices);
    this.loadROM(0x10000, crash);
    this.loadROM(0x18000, ride);
  }

  // ===========================================================================
  // TR707-Specific Methods
  // ===========================================================================

  /** Set output volume (0-1) */
  setVolume(value: number): void {
    this.sendMessage('setVolume', value);
  }

  /** Load a preset (0-7). Use TR707Preset constants. */
  loadPreset(program: number): void {
    if (!this._isReady) {
      this._pendingCalls.push({ method: 'loadPreset', args: [program] });
      return;
    }
    if (!this.workletNode || this._disposed) return;
    this.workletNode.port.postMessage({ type: 'programChange', program });
  }

  /** Set per-voice level (0-1) */
  setVoiceLevel(channel: number, level: number): void {
    this.setParameterById(TR707Param.BASS_LEVEL + channel, level);
  }

  /** Set accent amount (0-1) */
  setAccent(value: number): void {
    this.setParameterById(TR707Param.ACCENT, value);
  }

  /** Set decay scale (0.5=short, 1.0=normal, 2.0=long) */
  setDecay(value: number): void {
    this.setParameterById(TR707Param.DECAY, value);
  }

  // ===========================================================================
  // MIDI CC and pitch bend
  // ===========================================================================

  controlChange(cc: number, value: number): void {
    if (!this.workletNode || this._disposed) return;
    this.workletNode.port.postMessage({ type: 'controlChange', cc, value });
  }

  pitchBend(value: number): void {
    if (!this.workletNode || this._disposed) return;
    this.workletNode.port.postMessage({ type: 'pitchBend', value });
  }

  // ===========================================================================
  // Parameter Interface
  // ===========================================================================

  private setParameterById(paramId: number, value: number): void {
    if (!this.workletNode || this._disposed) return;
    this.workletNode.port.postMessage({ type: 'setParameter', paramId, value });
  }

  setParam(param: string, value: number): void {
    if (!this._isReady) {
      this._pendingCalls.push({ method: 'setParam', args: [param, value] });
      return;
    }
    if (param === 'sound_bank') {
      this.setSoundBank(value);
      return;
    }
    const paramMap: Record<string, number> = {
      volume: TR707Param.VOLUME,
      bass: TR707Param.BASS_LEVEL,
      snare: TR707Param.SNARE_LEVEL,
      low_tom: TR707Param.LOWTOM_LEVEL,
      mid_tom: TR707Param.MIDTOM_LEVEL,
      hi_tom: TR707Param.HITOM_LEVEL,
      rimshot: TR707Param.RIMSHOT_LEVEL,
      handclap: TR707Param.HANDCLAP_LEVEL,
      hihat: TR707Param.HIHAT_LEVEL,
      crash: TR707Param.CRASH_LEVEL,
      ride: TR707Param.RIDE_LEVEL,
      accent: TR707Param.ACCENT,
      decay: TR707Param.DECAY,
    };

    const paramId = paramMap[param];
    if (paramId !== undefined) {
      this.setParameterById(paramId, value);
    }
  }

  private sendMessage(type: string, value: number): void {
    if (!this.workletNode || this._disposed) return;
    this.workletNode.port.postMessage({ type, value });
  }
}

export { TR707Param };

export default TR707Synth;
