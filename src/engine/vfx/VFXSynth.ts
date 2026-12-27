/**
 * VFXSynth - Ensoniq VFX/TS-10/SD-1 Wavetable Synthesizer
 * Based on the Ensoniq ES5506 chip emulation from MAME
 *
 * The ES5506 (1989) is a 32-voice wavetable synthesizer with:
 * - 32 voices at 44.1kHz
 * - 16-bit samples with interpolation
 * - 2-pole resonant filters per voice
 * - Stereo output with panning
 * - Volume and filter envelope ramping
 * - Up to 4 memory banks (8MB total sample RAM)
 *
 * Used in:
 * - Ensoniq VFX, VFX-sd (1989)
 * - Ensoniq SD-1 (1990)
 * - Ensoniq TS-10, TS-12 (1993)
 * - Ensoniq EPS-16+, ASR-10 (samplers)
 * - Many arcade games (Taito F3, Namco System 22, etc.)
 *
 * NOTE: Requires wave ROM data for audio output.
 */

import type { DevilboxSynth } from '@/types/synth';
import { getDevilboxAudioContext, noteToMidi, timeToSeconds } from '@/utils/audio-context';
import { MAMEEngine, MAMESynthType } from '../MAMEEngine';
import { loadVFXFirmware, loadVFXROMs } from '@engine/mame/MAMEROMLoader';
import { parseVFXEffectTable, vfxEffectFromUnit, vfxFieldFromUnit, VFX_EFFECT_FIELDS, type VFXEffect } from './vfxEffectTable';
import { afterVoiceSetup } from '@engine/wasm/afterVoiceSetup';

// ES5506 Voice control bits
export const ES5506Control = {
  LOOP_ENABLE: 0x0001,
  BIDIRECTIONAL: 0x0002,
  IRQ_ENABLE: 0x0004,
  IRQ_PENDING: 0x0008,
  DIRECTION: 0x0010,
  LOOP_TYPE: 0x0060,  // 00=off, 01=loop, 10=bidirectional, 11=reverse
  STOP: 0x0080,
  LP3_ENABLE: 0x0100,
  LP4_ENABLE: 0x0200,
  LP_MASK: 0x0300,
  FILTER_MODE: 0x0C00,
  CA_MASK: 0x7000,
  BANK_MASK: 0x8000,
} as const;
export type ES5506Control = typeof ES5506Control[keyof typeof ES5506Control];

// Filter modes
export const ES5506FilterMode = {
  LP2: 0,    // 2-pole lowpass
  LP2_LP3: 1, // 2-pole + 3-pole cascade
  LP2_LP4: 2, // 2-pole + 4-pole cascade
  LP2_LP3_LP4: 3, // All poles
} as const;
export type ES5506FilterMode = typeof ES5506FilterMode[keyof typeof ES5506FilterMode];

// VFX Transwave categories
export const VFXTranswave = {
  // Acoustic instruments
  PIANO: 0,
  ELECTRIC_PIANO: 1,
  ORGAN: 2,
  GUITAR: 3,
  BASS: 4,
  STRINGS: 5,
  BRASS: 6,
  WOODWIND: 7,

  // Synthesizer waves
  ANALOG_SAW: 16,
  ANALOG_SQUARE: 17,
  ANALOG_PULSE: 18,
  DIGITAL_WAVE: 19,
  BELL: 20,
  MALLET: 21,

  // Drum samples
  KICK: 32,
  SNARE: 33,
  HIHAT: 34,
  TOM: 35,
  CYMBAL: 36,
  PERCUSSION: 37,
} as const;
export type VFXTranswave = typeof VFXTranswave[keyof typeof VFXTranswave];

// ES5506 byte-write register dispatch offsets.
// Each register occupies 4 bytes; dispatch fires at offset (reg * 4 + 3).
// For a 16-bit value v: write(reg*4+2, v>>8); write(reg*4+3, v&0xFF).
// Low page (PAGE 0x00-0x1F): CONTROL, FC, LVOL, LVRAMP, RVOL, RVRAMP, ECOUNT, K2, K2RAMP, K1, K1RAMP, ACTV, MODE, PAR, IRQV, PAGE
// High page (PAGE 0x20-0x3F): CONTROL, START, END, ACCUM, ...
const ES5506_DISPATCH = {
  CONTROL:  3,   // reg 0: dispatch at 0*4+3=3
  FC:       7,   // reg 1: dispatch at 1*4+3=7
  LVOL:     11,  // reg 2: dispatch at 2*4+3=11
  LVRAMP:   15,  // reg 3: dispatch at 3*4+3=15
  RVOL:     19,  // reg 4: dispatch at 4*4+3=19
  RVRAMP:   23,  // reg 5: dispatch at 5*4+3=23
  ECOUNT:   27,  // reg 6: dispatch at 6*4+3=27 (ramp length in chip samples, 9 bits)
  K2:       31,  // reg 7: dispatch at 7*4+3=31 (filter resonance)
  K1:       39,  // reg 9: dispatch at 9*4+3=39 (filter cutoff)
  PAGE:     63,  // reg 15: dispatch at 15*4+3=63
  // High page (set PAGE = voice + 0x20 first)
  HP_START: 7,   // reg 1 in high page
  HP_END:   11,  // reg 2 in high page
  HP_ACCUM: 15,  // reg 3 in high page
} as const;

// ES5506 CONTROL register bits
const ES5506_CTRL = {
  STOP0:  0x0001,  // Stop bit 0
  STOP1:  0x0002,  // Stop bit 1
  LEI:    0x0004,  // Loop end interrupt enable
  LPE:    0x0008,  // Loop enable (forward looping)
  BLE:    0x0010,  // Bidirectional loop enable
  IRQE:   0x0020,  // IRQ enable
  DIR:    0x0040,  // Playback direction (reverse)
  IRQ:    0x0080,  // IRQ pending
  LP3:    0x0100,  // Filter pole 3 mode bit
  LP4:    0x0200,  // Filter pole 4 mode bit
  STOP:   0x0003,  // Both stop bits
  // LP3|LP4 = 0x0300: all 4 poles are lowpass (K1, K1, K1, K2)
  // LP4 only = 0x0200: pole3=HP(K2), pole4=LP(K1)
  // LP3 only = 0x0100: pole3=LP(K1), pole4=HP(K2)
  // Neither = 0x0000: poles 3+4 are highpass using K2
  ALL_LP:  0x0300,  // Use all-lowpass 4-pole mode
} as const;

// Panel parameters, all normalized 0-1. Single source for the engine and the VFX panel defaults.
export const VFX_PARAM_DEFAULTS = {
  wave: 0,          // ROM bank (u14 / u15 / u16)
  wave_start: 0,    // loop start, fraction of the bank
  wave_end: 1 / 64, // loop end, fraction of the bank (1/64 = the first 4096 words)
  pitch: 0.5,       // -24..+24 semitones
  fine: 0.5,        // -100..+100 cents
  cutoff: 0.7,      // K1, poles 1-3
  resonance: 1,     // K2, pole 4 (the ES5506 has no resonance; this is the second cutoff)
  filter_env: 0.5,  // amp envelope to K1 amount
  filter_vel: 0.5,  // velocity to K1 amount
  attack: 0,
  decay: 0.3,
  sustain: 0.7,
  release: 0.3,
  volume: 0.8,
  // The effect chip. `effect`: 0 = off, else (panel number + 1) / 22. `output`: where the voices go, 0 = Dry,
  // 0.5 = FX1, 1 = FX2. The settings of the chosen effect are fx1..fx12 (0..1 over the field's own range, see
  // vfxEffectTable.ts); they have no default here: not stored = the firmware's default.
  // Songs saved before 27 Dec 2026 also hold chorus, reverb and delay. Those three never reached the sound; they
  // stay in the stored data and are not read.
  effect: 0,
  output: 0.5,
};
export type VFXParamKey = keyof typeof VFX_PARAM_DEFAULTS;

// The VFX runs its ES5506 at 15.238095 MHz: 29762 frames a second. The chip model resamples that to the context rate.
const CHIP_CLOCK = 15238095;
const CHIP_RATE = CHIP_CLOCK / (16 * 32);
const BANK_WORDS = 0x40000;               // one 512 KB wave ROM = 256K 16-bit words
const NUM_BANKS = 3;

/** Envelope stage time: 0..1 maps to 1 ms..10 s, exponential. */
export const vfxEnvSeconds = (v: number): number => 0.001 * Math.pow(10000, v);
/** Filter constant: 0..1 maps exponentially to 0x00FF..0xFFFF (8 octaves). */
export const vfxFilterK = (v: number): number =>
  Math.round(0xFFFF * Math.pow(2, -(1 - Math.max(0, Math.min(1, v))) * 8));

type EnvStage = 'off' | 'attack' | 'decay' | 'sustain' | 'release';

// Voice state
interface VoiceState {
  note: number;
  velocity: number;
  active: boolean;   // key held
  looping: boolean;
  stage: EnvStage;
  level: number;     // envelope level in the chip's 16-bit log volume space
  loudness: number;  // velocity the level follows: the struck one until a volume command moves it, -Infinity for silence
  out: number;       // level the chip was last sent to
  order: number;     // counts key-ons: the newest note on a key has the highest
}

// VFX Patch structure
export interface VFXPatch {
  name: string;
  voices: VFXVoice[];
  effects?: {
    reverb: number;
    chorus: number;
  };
}

export interface VFXVoice {
  transwave: VFXTranswave;
  sampleStart: number;
  sampleEnd: number;
  loopStart?: number;
  loopEnd?: number;
  loopType: 'off' | 'forward' | 'bidirectional' | 'reverse';
  pitch: {
    coarse: number;  // Semitones
    fine: number;    // Cents
    keyTrack: number; // Key tracking amount
  };
  filter: {
    mode: ES5506FilterMode;
    cutoff: number;   // K1 value (0-65535)
    resonance: number; // K2 value (0-65535)
    envAmount: number;
  };
  amplitude: {
    level: number;    // 0-65535
    pan: number;      // -100 to +100
    envAttack: number;
    envDecay: number;
    envSustain: number;
    envRelease: number;
  };
}

export class VFXSynth implements DevilboxSynth {
  readonly name = 'VFXSynth';
  readonly output: GainNode;
  private audioContext: AudioContext;

  private mameEngine: MAMEEngine;
  private handle: number = 0;
  private voices: VoiceState[] = [];
  private isInitialized = false;
  private initPromise: Promise<void> | null = null;
  private romLoaded = false;
  /** Set once init has settled, the ROM load included. */
  private loaded = false;
  private _currentPatch: VFXPatch | null = null;
  private params: Record<VFXParamKey, number> = { ...VFX_PARAM_DEFAULTS };

  // ES5506 runs at approximately 16MHz for VFX
  private static readonly CLOCK = CHIP_CLOCK;
  private effectTable: VFXEffect[] | null = null;
  /** fx1..fx12 as stored (0..1); undefined = the firmware default. */
  private fx: (number | undefined)[] = [];
  private static readonly NUM_VOICES = 32;

  constructor() {
    this.audioContext = getDevilboxAudioContext();
    this.output = this.audioContext.createGain();
    this.mameEngine = MAMEEngine.getInstance();

    // Initialize voice states
    for (let i = 0; i < VFXSynth.NUM_VOICES; i++) {
      this.voices.push({
        note: 0,
        velocity: 0,
        active: false,
        looping: false,
        stage: 'off',
        level: 0,
        loudness: 0,
        out: 0,
        order: 0,
      });
    }
  }

  async init(): Promise<void> {
    if (this.isInitialized) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = this.doInit();
    return this.initPromise;
  }

  public async ensureInitialized(): Promise<void> {
    return this.init();
  }

  private async doInit(): Promise<void> {
    await this.mameEngine.init();

    this.handle = this.mameEngine.createInstance(MAMESynthType.VFX, VFXSynth.CLOCK);
    if (this.handle === 0) {
      throw new Error('Failed to create ES5506 instance');
    }

    // without this one chip frame comes out per context sample and every note is sharp by context rate / 29762
    this.mameEngine.vfxSetOutputRate(this.handle, this.audioContext.sampleRate);

    this.isInitialized = true;
    console.log('[VFXSynth] Initialized with ES5506 handle:', this.handle);

    // Start audio rendering before ROM load so the ScriptProcessor is connected
    this.mameEngine.attachRenderer(this.handle, this.audioContext, this.output, 512,
      (frames, sampleRate) => this.tick(frames / sampleRate));

    // Auto-load sample ROM banks
    try {
      const banks = await loadVFXROMs();
      if (!banks) {
        console.warn('[VFXSynth] ROM not found — synth will be silent until ROM is uploaded');
      } else {
        for (let i = 0; i < banks.length; i++) {
          await this.loadSampleROM(i, banks[i].buffer as ArrayBuffer);
        }
        console.log('[VFXSynth] ROMs loaded successfully');
      }
    } catch (error) {
      console.error('[VFXSynth] ROM loading failed:', error);
      console.error('Place ROM files in /public/roms/vfx/ - see /public/roms/README.md');
      // Continue anyway - synth will initialize but won't produce sound without ROMs
    }
    // The effect programs and their menu are in the user's own firmware. None: the synth plays dry.
    try {
      const firmware = await loadVFXFirmware();
      if (firmware && this.mameEngine.vfxSetFirmware(firmware.high, firmware.low)) {
        this.effectTable = parseVFXEffectTable(firmware.high, firmware.low);
      }
    } catch (error) {
      console.warn('[VFXSynth] No effect firmware, playing dry:', error);
    }
    this.loaded = true;
    this.sendEffect();
  }

  /** Loads the stored effect into the chip and sends every stored setting of it. */
  private sendEffect(): void {
    if (this.handle === 0 || !this.loaded) return;
    const panelNumber = vfxEffectFromUnit(this.params.effect);
    const effect = this.effectTable?.[panelNumber];
    this.mameEngine.vfxSelectEffect(this.handle, effect ? panelNumber : -1);
    if (effect) for (const setting of new Set(effect.fields.map((field) => field.setting))) this.sendSetting(effect, setting);
  }

  /** One setting byte: the firmware default with the bits of every stored field put in. */
  private sendSetting(effect: VFXEffect, setting: number): void {
    let byte = effect.defaults[setting];
    effect.fields.forEach((field, i) => {
      const unit = this.fx[i];
      if (field.setting !== setting || unit === undefined) return;
      byte = (byte & ~field.mask) | ((vfxFieldFromUnit(field, unit) << field.shift) & field.mask);
    });
    this.mameEngine.vfxSetEffectParam(this.handle, setting, byte);
  }

  /** Runs a key's action now, or in order once the chip and its ROM have loaded. */
  private whenLoaded(action: () => void): void {
    if (this.initPromise && !this.loaded) afterVoiceSetup(this.initPromise, () => this.handle !== 0, action);
    else if (this.isInitialized) action();
  }

  /**
   * Load sample ROM data
   * The VFX uses multiple ROM banks
   */
  async loadSampleROM(bank: number, data: ArrayBuffer): Promise<void> {
    if (!this.isInitialized) await this.init();

    this.mameEngine.setRom(bank, new Uint8Array(data));
    this.romLoaded = true;

    console.log(`[VFXSynth] Sample ROM bank ${bank} loaded: ${data.byteLength} bytes`);
  }

  /**
   * Low-level byte write to ES5506. Dispatch fires when (offset & 3) === 3.
   */
  private w(offset: number, data: number): void {
    this.mameEngine.write(this.handle, offset, data & 0xFF);
  }

  /**
   * Set the PAGE register (selects voice for subsequent reg writes).
   * Low page 0x00-0x1F: CONTROL, FC, VOL, etc.
   * High page 0x20-0x3F: START, END, ACCUM.
   */
  private setPage(page: number): void {
    this.w(ES5506_DISPATCH.PAGE, page & 0x7F);
  }

  /**
   * Write a 16-bit value to a register (by its dispatch offset).
   * The dispatch byte is at dispatchOffset; the high byte is at dispatchOffset-1.
   */
  private writeReg16(dispatchOffset: number, value: number): void {
    this.w(dispatchOffset - 1, (value >> 8) & 0xFF);
    this.w(dispatchOffset, value & 0xFF);
  }

  /**
   * Allocate a voice
   */
  private allocateVoice(): number {
    let voiceIndex = this.voices.findIndex(v => v.stage === 'off');
    if (voiceIndex === -1) voiceIndex = this.voices.findIndex(v => !v.active);
    return voiceIndex === -1 ? 0 : voiceIndex;
  }

  /**
   * Load a VFX patch
   */
  loadPatch(patch: VFXPatch): void {
    this._currentPatch = patch;
    console.log(`[VFXSynth] Loaded patch: ${patch.name}`);
  }

  /**
   * Get current patch name
   */
  get patchName(): string {
    return this._currentPatch?.name || 'Init';
  }

  /**
   * Trigger a note on.
   *
   * ES5506 byte-write interface: each 32-bit register needs 4 byte writes.
   * The 4th byte (offset & 3 == 3) triggers dispatch; reg index = offset / 4.
   * Latch big-endian: byte@offset+0 = bits[31:24], ..., byte@offset+3 = bits[7:0].
   * For 16-bit register value v: write(dispatchOffset-1, v>>8); write(dispatchOffset, v&0xFF).
   * PAGE register (reg 15) selects the active voice; dispatch at offset 63.
   * Low page (PAGE=voiceIdx): CONTROL, FC, LVOL, RVOL.
   * High page (PAGE=voiceIdx+0x20): START, END.
   */
  triggerAttack(note: string | number, time?: number, velocity: number = 0.8): void {
    this.whenLoaded(() => this.mameEngine.scheduleAt(this.handle, time, () => this.keyOn(note, velocity)));
  }

  private keyOn(note: string | number, velocity: number): void {
    const midiNote = typeof note === 'string' ? noteToMidi(note) : note;
    const voiceIndex = this.allocateVoice();
    const voice = this.voices[voiceIndex];

    voice.note = midiNote;
    voice.velocity = voice.loudness = Math.floor(velocity * 127);
    voice.order = Math.max(...this.voices.map((v) => v.order)) + 1;
    voice.active = true;
    // The effect's modulation sources this instrument has: the key gate, the key and its velocity (VFX_FED_SOURCES).
    [127, midiNote, voice.velocity].forEach((value, source) => this.mameEngine.vfxSetEffectController(this.handle, source, value));

    // An attack shorter than the first control block starts at full level (no 11 ms fade-in).
    const instant = vfxEnvSeconds(this.params.attack) < 0.002;
    voice.stage = instant ? 'decay' : 'attack';
    voice.level = voice.out = instant ? this.peakLevel(voice) : 0;

    this.setPage(voiceIndex);
    this.writeReg16(ES5506_DISPATCH.CONTROL, ES5506_CTRL.STOP);
    this.writeFC(voice);
    this.writeReg16(ES5506_DISPATCH.ECOUNT, 0);
    this.writeReg16(ES5506_DISPATCH.LVOL, voice.level);
    this.writeReg16(ES5506_DISPATCH.RVOL, voice.level);
    this.writeReg16(ES5506_DISPATCH.K2, vfxFilterK(this.params.resonance));
    this.writeReg16(ES5506_DISPATCH.K1, this.filterK1(voice));

    // High page: loop window inside the selected bank
    this.setPage(voiceIndex + 0x20);
    const { start, end } = this.loopWords();
    this.writeReg32(ES5506_DISPATCH.HP_START, (start << 11) >>> 0);
    this.writeReg32(ES5506_DISPATCH.HP_END, (end << 11) >>> 0);
    this.writeReg32(ES5506_DISPATCH.HP_ACCUM, (start << 11) >>> 0);

    // Low page: run with loop, all-lowpass filter, bank bits 14-15
    this.setPage(voiceIndex);
    this.writeReg16(ES5506_DISPATCH.CONTROL, this.controlWord());
  }

  /** One key's level, so the other channels' notes keep theirs. The filter stays where the struck velocity put it. */
  setKeyLevel(key: number, level: number, time: number): void {
    this.whenLoaded(() => this.mameEngine.scheduleAt(this.handle, time, () => {
      const held = this.voices.filter((v) => v.active && v.note === key).sort((a, b) => b.order - a.order);
      if (held.length > 0) held[0].loudness = Math.floor(level * 127) || -Infinity;
    }));
  }

  /** Level for the chip: the envelope, moved by a volume command on the velocity curve of peakLevel; 0 is silent. */
  private outputLevel(voice: VoiceState): number {
    return Math.max(0, voice.level - ((voice.velocity - voice.loudness) / 127) * 4 * 0x1000);
  }

  /** Write a 32-bit register (START/END/ACCUM) by its dispatch offset. */
  private writeReg32(dispatchOffset: number, value: number): void {
    this.w(dispatchOffset - 3, value >>> 24);
    this.w(dispatchOffset - 2, value >>> 16);
    this.w(dispatchOffset - 1, value >>> 8);
    this.w(dispatchOffset, value);
  }

  private controlWord(): number {
    return ES5506_CTRL.LPE | ES5506_CTRL.ALL_LP | (this.bank() << 14) | ((1 + Math.round(this.params.output * 2)) << 10);
  }

  private bank(): number {
    return Math.min(NUM_BANKS - 1, Math.floor(this.params.wave * NUM_BANKS));
  }

  /** Loop start/end in words inside one bank; end stays above start and inside the ROM. */
  private loopWords(): { start: number; end: number } {
    const start = Math.min(BANK_WORDS - 0x100, Math.floor(this.params.wave_start * BANK_WORDS));
    const end = Math.max(start + 0x80, Math.min(BANK_WORDS - 1, Math.floor(this.params.wave_end * BANK_WORDS)));
    return { start, end };
  }

  /** FC register (17 bits): note + pitch (+-24 semitones) + fine (+-100 cents). */
  private writeFC(voice: VoiceState): void {
    const semis = voice.note - 69 + (this.params.pitch - 0.5) * 48 + (this.params.fine - 0.5) * 2;
    const freq = 440 * Math.pow(2, semis / 12);
    const fc = Math.max(0, Math.min(0x1FFFF, Math.round(freq * 2048 / CHIP_RATE)));
    this.writeReg32(ES5506_DISPATCH.FC, fc);
  }

  /** Peak volume: 0x1000 per 6 dB. Volume spans 48 dB, velocity 24 dB. */
  private peakLevel(voice: VoiceState): number {
    if (this.params.volume <= 0) return 0;
    const steps = ((1 - this.params.volume) * 48 + (1 - voice.velocity / 127) * 24) / 6;
    return Math.max(0, Math.round(0xFFFF - steps * 0x1000));
  }

  private sustainLevel(peak: number): number {
    if (this.params.sustain <= 0) return 0;
    return Math.max(0, Math.round(peak - (1 - this.params.sustain) * 0x8000));
  }

  /** K1 = cutoff, lowered by soft velocity, opened by the envelope. */
  private filterK1(voice: VoiceState): number {
    const peak = this.peakLevel(voice);
    const envNorm = peak > 0 ? voice.level / peak : 0;
    const pos = this.params.cutoff
      - this.params.filter_vel * (1 - voice.velocity / 127) * 0.5
      + this.params.filter_env * envNorm * 0.5;
    return vfxFilterK(pos);
  }

  /**
   * Control-rate envelope, run once per render block. The chip's own ramps last at most 511 samples
   * (16 ms), so the VFX firmware drove envelopes from the CPU; this does the same and lets the chip
   * ramp LVOL/RVOL across the block to avoid steps.
   */
  tick(blockSeconds: number): void {
    if (this.handle === 0) return;
    const n = Math.max(1, Math.min(511, Math.round(blockSeconds * CHIP_RATE)));
    for (let i = 0; i < this.voices.length; i++) {
      const voice = this.voices[i];
      if (voice.stage === 'off') continue;
      const from = voice.out;
      const peak = this.peakLevel(voice);
      const sus = this.sustainLevel(peak);
      const span = Math.max(peak, 1);
      switch (voice.stage) {
        case 'attack':
          voice.level += span * blockSeconds / vfxEnvSeconds(this.params.attack);
          if (voice.level >= peak) { voice.level = peak; voice.stage = 'decay'; }
          break;
        case 'decay':
          voice.level -= span * blockSeconds / vfxEnvSeconds(this.params.decay);
          if (voice.level <= sus) { voice.level = sus; voice.stage = 'sustain'; }
          break;
        case 'sustain':
          voice.level = sus;
          break;
        case 'release':
          voice.level -= 0xFFFF * blockSeconds / vfxEnvSeconds(this.params.release);
          break;
      }
      this.setPage(i);
      if (voice.stage === 'release' && voice.level <= 0) {
        voice.level = 0;
        voice.stage = 'off';
        this.writeReg16(ES5506_DISPATCH.CONTROL, ES5506_CTRL.STOP);
        continue;
      }
      voice.out = this.outputLevel(voice);
      const ramp = Math.max(-128, Math.min(127, Math.round((voice.out - from) / n)));
      this.writeReg16(ES5506_DISPATCH.LVOL, Math.round(from));
      this.writeReg16(ES5506_DISPATCH.RVOL, Math.round(from));
      this.writeReg16(ES5506_DISPATCH.LVRAMP, (ramp & 0xFF) << 8);
      this.writeReg16(ES5506_DISPATCH.RVRAMP, (ramp & 0xFF) << 8);
      this.writeReg16(ES5506_DISPATCH.ECOUNT, ramp === 0 ? 0 : n);
      this.writeReg16(ES5506_DISPATCH.K1, this.filterK1(voice));
    }
  }

  /** Set a panel parameter (0-1). Applies to the next note and live to sounding voices. */
  setParam(key: string, value: number): void {
    if (!Number.isFinite(value)) return;
    const fx = /^fx(\d+)$/.exec(key);
    if (fx && +fx[1] >= 1 && +fx[1] <= VFX_EFFECT_FIELDS) {
      this.fx[+fx[1] - 1] = Math.max(0, Math.min(1, value));
      const effect = this.effectTable?.[vfxEffectFromUnit(this.params.effect)];
      const field = effect?.fields[+fx[1] - 1];
      if (effect && field && this.handle !== 0 && this.loaded) this.sendSetting(effect, field.setting);
      return;
    }
    if (!(key in VFX_PARAM_DEFAULTS)) return;
    const k = key as VFXParamKey;
    this.params[k] = Math.max(0, Math.min(1, value));
    if (this.handle === 0) return;
    if (k === 'effect') { this.sendEffect(); return; }
    for (let i = 0; i < this.voices.length; i++) {
      const voice = this.voices[i];
      if (voice.stage === 'off') continue;
      switch (k) {
        case 'pitch': case 'fine':
          this.setPage(i); this.writeFC(voice); break;
        case 'resonance':
          this.setPage(i); this.writeReg16(ES5506_DISPATCH.K2, vfxFilterK(this.params.resonance)); break;
        case 'wave': case 'output':
          this.setPage(i); this.writeReg16(ES5506_DISPATCH.CONTROL, this.controlWord()); break;
        case 'wave_start': case 'wave_end': {
          const { start, end } = this.loopWords();
          this.setPage(i + 0x20);
          this.writeReg32(ES5506_DISPATCH.HP_START, (start << 11) >>> 0);
          this.writeReg32(ES5506_DISPATCH.HP_END, (end << 11) >>> 0);
          break;
        }
        // cutoff, filter_env, filter_vel and the envelope keys are applied by tick()
      }
    }
  }

  /** MIDI CC path (parameterRouter flush calls set(param, value)). */
  set(key: string, value: number): void {
    this.setParam(key, value);
  }

  /** Apply stored instrument parameters (unknown keys are ignored). */
  applyParameters(parameters: Record<string, unknown> | undefined): void {
    if (!parameters) return;
    for (const [key, value] of Object.entries(parameters)) {
      if (typeof value === 'number') this.setParam(key, value);
    }
  }

  getHandle(): number {
    return this.handle;
  }

  /**
   * Trigger a note with automatic release
   */
  triggerAttackRelease(note: string | number, duration: string | number = 0.5, time?: number, velocity: number = 0.8): void {
    this.triggerAttack(note, time, velocity);

    // The release is queued like the attack, at the attack time plus the duration
    const durationSeconds = typeof duration === 'string' ? timeToSeconds(duration) : duration;
    this.triggerRelease(note, (time ?? this.audioContext.currentTime) + durationSeconds);
  }

  /**
   * Trigger a note off
   */
  triggerRelease(note: string | number, time?: number): void {
    this.whenLoaded(() => this.mameEngine.scheduleAt(this.handle, time, () => this.keyOff(note)));
  }

  private keyOff(note: string | number): void {

    const midiNote = typeof note === 'string' ? noteToMidi(note) : note;
    const voiceIndex = this.voices.findIndex(v => v.active && v.note === midiNote);

    if (voiceIndex === -1) return;

    const voice = this.voices[voiceIndex];
    voice.active = false;
    voice.stage = 'release';  // tick() fades it out and stops it
  }

  /**
   * Release all active voices (panic button, song stop, etc.)
   */
  releaseAll(): void {
    this.whenLoaded(() => {
      this.mameEngine.cancelScheduled(this.handle);
      for (const voice of this.voices.filter(v => v.active)) {
        this.triggerRelease(voice.note);
      }
    });
  }

  /**
   * Get status
   */
  getStatus(): { initialized: boolean; romLoaded: boolean; activeVoices: number } {
    return {
      initialized: this.isInitialized,
      romLoaded: this.romLoaded,
      activeVoices: this.voices.filter(v => v.stage !== 'off').length
    };
  }

  dispose(): void {
    if (this.handle !== 0) {
      this.mameEngine.deleteInstance(this.handle);
      this.handle = 0;
    }
    this.output.disconnect();
  }
}

// VFX Factory Presets (simplified)
export const VFX_FACTORY_PRESETS: VFXPatch[] = [
  { name: 'Piano', voices: [] },
  { name: 'VeloStrings', voices: [] },
  { name: 'BrassSection', voices: [] },
  { name: 'DigitalSaw', voices: [] },
  { name: 'BellPad', voices: [] },
  { name: 'SynthBass', voices: [] },
  { name: 'OrganLayer', voices: [] },
  { name: 'TransWave', voices: [] },
];

export default VFXSynth;
