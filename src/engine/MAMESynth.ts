import type { DevilboxSynth } from '@/types/synth';
import { getDevilboxAudioContext, noteToFrequency } from '@/utils/audio-context';
import { MAMEEngine } from './MAMEEngine';
import { loadES5503ROMs } from './mame/MAMEROMLoader';
import { SWP30_RESET_SAMPLE, swp30KeyOff, swp30KeyOn, swp30Pitch } from './mu2000/swp30Registers';
import { afterVoiceSetup } from '@engine/wasm/afterVoiceSetup';

export type MAMESynthType = 'vfx' | 'doc' | 'rsa' | 'swp30';

export interface MAMESynthConfig {
  type: MAMESynthType;
  clock?: number;
  roms?: Array<{ bank: number, data: Uint8Array }>;
}

interface MAMEVoice {
  note: string;
  active: boolean;
  voiceIndex: number;
  startTime: number;
  velocity: number;
}

/**
 * MAMESynth - Tone.js node wrapper for MAME-based synth engines
 */
export class MAMESynth implements DevilboxSynth {
  readonly name = 'MAMESynth';
  readonly output: GainNode;

  private engine = MAMEEngine.getInstance();
  private config: MAMESynthConfig;
  private isInitialized: boolean = false;
  private starting: Promise<void> | null = null;
  private initInProgress: boolean = false;
  private handle: number = 0;

  // Voice allocation
  private voices: MAMEVoice[] = [];
  private numHardwareVoices: number = 32;

  constructor(config: MAMESynthConfig) {
    this.output = getDevilboxAudioContext().createGain();
    this.config = config;

    if (config.type === 'rsa') this.numHardwareVoices = 16;
    else if (config.type === 'swp30') this.numHardwareVoices = 64;
    
    // Initialize voice pool
    for (let i = 0; i < this.numHardwareVoices; i++) {
      this.voices.push({ note: '', active: false, voiceIndex: i, startTime: 0, velocity: 0 });
    }

    this.starting = this.initEngine();
  }

  /**
   * Wait for WASM engine to initialize - used by test runner
   */
  public async ensureInitialized(): Promise<void> {
    if (this.isInitialized) return;
    if (this.initInProgress) {
      // Poll until init completes (max 10s)
      for (let i = 0; i < 200; i++) {
        await new Promise(resolve => setTimeout(resolve, 50));
        if (this.isInitialized || !this.initInProgress) break;
      }
      return;
    }
    await (this.starting = this.initEngine());
  }

  /** Runs a key's action now, or in order once the chip and its samples have loaded. */
  private whenStarted(action: () => void): void {
    const hasVoice = () => this.isInitialized && this.handle !== 0;
    if (this.initInProgress) afterVoiceSetup(this.starting, hasVoice, action);
    else if (hasVoice()) action();
  }

  private async initEngine(): Promise<void> {
    if (this.initInProgress || this.isInitialized) return;
    this.initInProgress = true;

    try {
      await this.engine.init();
      
      // Init the specific chip
      let defaultClock = 16000000;
      if (this.config.type === 'rsa') defaultClock = 20000000;
      else if (this.config.type === 'swp30') defaultClock = 33868800;

      const clock = this.config.clock || defaultClock;
      this.handle = this.engine.createInstance(this.config.type, clock);
      
      // Load ROMs if provided
      if (this.config.roms) {
        for (const rom of this.config.roms) {
          this.engine.setRom(rom.bank, rom.data);
        }
      }

      this.isInitialized = true;
      console.log(`🎹 MAMESynth: ${this.config.type.toUpperCase()} initialized (Handle: ${this.handle})`);

      // Initial register setup
      if (this.config.type === 'vfx') {
        this.engine.write(this.handle, 0x58, 31); // 32 active voices
        this.engine.write(this.handle, 0x60, 0x01); // Single master mode
      }

      // ES5503 (DOC): load sample wavetable ROM so oscillators have data to read
      if (this.config.type === 'doc') {
        try {
          const wavetable = await loadES5503ROMs();
          if (!wavetable) {
            console.warn('[MAMESynth] ES5503 wavetable not found — custom Mirage samples unavailable');
          } else {
            this.engine.setRom(0, wavetable);
            console.log('[MAMESynth] ES5503 wavetable loaded:', wavetable.length, 'bytes');
          }
          // Enable 1 oscillator (register 0xE1, value = num_oscillators - 1)
          this.engine.write(this.handle, 0xE1, 0);
        } catch (err) {
          console.warn('[MAMESynth] ES5503 wavetable load failed:', err);
        }
      }

      // Start the rendering loop
      this.startRendering();
    } catch (err) {
      console.error('[MAMESynth] Failed to initialize:', err);
    } finally {
      this.initInProgress = false;
    }
  }

  private startRendering(): void {
    const bufferSize = 512; // Minimum 256 for ScriptProcessor

    const rawContext = getDevilboxAudioContext();

    if (!rawContext || !rawContext.createScriptProcessor) {
      console.warn('[MAMESynth] ScriptProcessorNode not available, audio rendering disabled');
      return;
    }

    // Create a ScriptProcessorNode (deprecated but easiest for this hack)
    const processor = rawContext.createScriptProcessor(bufferSize, 0, 2);

    processor.onaudioprocess = (e: AudioProcessingEvent) => {
      if (!this.isInitialized || this.handle === 0) return;

      const outL = e.outputBuffer.getChannelData(0);
      const outR = e.outputBuffer.getChannelData(1);

      const { left, right } = this.engine.render(this.handle, bufferSize, e.playbackTime, rawContext.sampleRate);

      outL.set(left);
      outR.set(right);
    };

    // Connect ScriptProcessor directly to the native GainNode output
    processor.connect(this.output);
  }

  public getHandle(): number {
    return this.handle;
  }

  /**
   * Write to synth register
   */
  public write(offset: number, value: number): void {
    if (this.isInitialized && this.handle !== 0) {
      this.engine.write(this.handle, offset, value);
    }
  }

  /**
   * Write 16-bit word
   */
  public write16(offset: number, value: number): void {
    if (this.isInitialized && this.handle !== 0) {
      this.engine.write16(this.handle, offset, value);
    }
  }

  /**
   * Read from register
   */
  public read(offset: number): number {
    if (this.isInitialized && this.handle !== 0) {
      return this.engine.read(this.handle, offset);
    }
    return 0;
  }

  private findFreeVoice(): MAMEVoice {
    // 1. Try to find an inactive voice
    const free = this.voices.find(v => !v.active);
    if (free) return free;

    // 2. Steal the oldest voice
    return this.voices.sort((a, b) => a.startTime - b.startTime)[0];
  }

  /**
   * Trigger a note (maps to synth-specific register writes)
   */
  public triggerAttack(note: string, time?: number, velocity: number = 1.0): this {
    this.whenStarted(() => this.engine.scheduleAt(this.handle, time, () => this.keyOn(note, velocity)));
    return this;
  }

  private keyOn(note: string, velocity: number): void {

    const freq = noteToFrequency(note);
    const voice = this.findFreeVoice();
    
    voice.note = note;
    voice.active = true;
    voice.startTime = Date.now();
    voice.velocity = velocity;

    const vIdx = voice.voiceIndex;

    if (this.config.type === 'vfx') {
      this.engine.write(this.handle, 0x78, vIdx); // PAGE
      this.engine.write16(this.handle, 0x00, 0x0001); // STOP
      
      const sampleRate = 44100;
      const freqCount = Math.floor((freq * 2048 * 32) / sampleRate);
      this.engine.write16(this.handle, 0x08, freqCount & 0xFFFF);
      this.engine.write(this.handle, 0x0A, (freqCount >> 16) & 0xFF);
      
      // Default loop for testing
      this.engine.write16(this.handle, 0x80 | 0x08, 0x0000); 
      this.engine.write16(this.handle, 0x80 | 0x10, 0x2000); 
      
      const vol = Math.floor(velocity * 0xFFFF);
      this.engine.write16(this.handle, 0x10, vol);
      
      this.engine.write16(this.handle, 0x00, 0x0000); // PLAY
    } else if (this.config.type === 'doc') {
      // ES5503 (DOC) register map:
      //   0x00-0x1F: oscillator frequency lo (1 byte each)
      //   0x20-0x3F: oscillator frequency hi (1 byte each)
      //   0x40-0x5F: oscillator volume (1 byte each)
      //   0x80-0x9F: oscillator control (bit7=HALT, bit6=INT, others: wave mode)
      //   0xA0-0xBF: oscillator wave table pointer (page select, 256-byte pages)
      //   0xE1:      oscillator count (N-1, max 31)
      //
      // Frequency: increment added to 23-bit accumulator each sample; upper 8 bits
      // select byte within the 256-byte wave page.
      // freqVal = desired_hz * 65536 / sampleRate  (16-bit split lo/hi)
      //
      // Wave page 8 = offset 0x800 in ROM = first actual sample data (SYNTH_48 wave)
      const sampleRate = 44100;
      const freqVal = Math.floor((freq * 65536) / sampleRate);
      this.engine.write(this.handle, 0x80 + vIdx, 0x80); // HALT oscillator while configuring
      this.engine.write(this.handle, 0x00 + vIdx, freqVal & 0xFF);        // freq lo
      this.engine.write(this.handle, 0x20 + vIdx, (freqVal >> 8) & 0xFF); // freq hi
      this.engine.write(this.handle, 0x40 + vIdx, Math.floor(velocity * 255)); // volume
      this.engine.write(this.handle, 0xA0 + vIdx, 8); // wave table page 8 (first real data)
      this.engine.write(this.handle, 0x80 + vIdx, 0x00); // PLAY (clear HALT)
    } else if (this.config.type === 'rsa') {
      // Roland SA - Each voice has 10 parts
      // Pitch mapping: 0x4000 = 32000Hz (for 32kHz mode)
      const pitchVal = Math.floor((freq * 0x4000) / 32000);
      
      for (let part = 0; part < 10; part++) {
        const mem_offset = vIdx * 0x100 + part * 0x10;
        this.engine.write(this.handle, mem_offset + 0, pitchVal & 0xFF);
        this.engine.write(this.handle, mem_offset + 1, (pitchVal >> 8) & 0xFF);
        // Start envelope ramp
        this.engine.write(this.handle, mem_offset + 5, 0x7F); // Max speed ramp up
      }
    } else if (this.config.type === 'swp30') {
      const semitones = 12 * Math.log2(freq / noteToFrequency('C4'));
      const pitch = swp30Pitch(semitones, getDevilboxAudioContext().sampleRate);
      swp30KeyOn((register, value) => this.engine.write16(this.handle, register, value), vIdx, SWP30_RESET_SAMPLE, pitch, velocity);
    }
  }

  public triggerRelease(note: string, time?: number): this {
    this.whenStarted(() => this.engine.scheduleAt(this.handle, time, () => this.keyOff(note)));
    return this;
  }

  private keyOff(note: string): void {
    const voice = this.voices.find(v => v.active && v.note === note);
    if (!voice) return;

    voice.active = false;
    const vIdx = voice.voiceIndex;

    if (this.config.type === 'vfx') {
      this.engine.write(this.handle, 0x78, vIdx);
      this.engine.write16(this.handle, 0x00, 0x0001); // Stop
    } else if (this.config.type === 'doc') {
      this.engine.write(this.handle, 0x80 + vIdx, 0x01); // Halt
    } else if (this.config.type === 'rsa') {
      for (let part = 0; part < 10; part++) {
        const mem_offset = vIdx * 0x100 + part * 0x10;
        // Ramp envelope down
        this.engine.write(this.handle, mem_offset + 5, 0xFF); // Max speed ramp down (bit 7 set)
      }
    } else if (this.config.type === 'swp30') {
      swp30KeyOff((register, value) => this.engine.write16(this.handle, register, value), vIdx, voice.velocity);
    }
  }

  /**
   * Release all active voices (panic button, song stop, etc.)
   */
  public releaseAll(): void {
    this.whenStarted(() => {
      this.engine.cancelScheduled(this.handle);
      for (const voice of this.voices.filter(v => v.active)) {
        this.triggerRelease(voice.note);
      }
    });
  }

  /**
   * Set a named parameter (for automation). Values are 0-1 normalized.
   */
  set(param: string, value: number): void {
    switch (param) {
      case 'volume':
        this.output.gain.setValueAtTime(value, getDevilboxAudioContext().currentTime);
        break;
    }
  }

  get(param: string): number | undefined {
    switch (param) {
      case 'volume': return this.output.gain.value;
      default: return undefined;
    }
  }

  public dispose(): void {
    if (this.handle !== 0) {
      this.engine.deleteInstance(this.handle);
      this.handle = 0;
    }
    this.output.disconnect();
  }
}
