/**
 * SynthEffectProcessor — Tick-level effect processing for synth instruments in hybrid mode.
 *
 * When a module instrument is replaced with a synth (TB-303, FM, etc.), libopenmpt still
 * processes the audio for those channels internally, but the user hears ToneEngine synths.
 * This processor reads pattern data and applies tick-level effects (portamento, vibrato,
 * arpeggio, volume slides) to the synth channels, matching XM/IT behavior.
 *
 * Driven by the worklet's position callbacks (~344/sec at 44.1kHz). Detects row changes
 * to initialize effect state, then computes tick positions from timing to apply effects.
 */

import { VIBRATO_TABLE } from './PeriodTables';
import { decodeVolumeColumn, VOLUME_COLUMN_MAX } from '@lib/tracker/volumeColumn';

// XM effect types (matching effTyp from TrackerCell)
const FX_ARPEGGIO = 0;
const FX_PORTA_UP = 1;
const FX_PORTA_DOWN = 2;
const FX_TONE_PORTA = 3;
const FX_VIBRATO = 4;
const FX_TONE_PORTA_VOL_SLIDE = 5;
const FX_VIBRATO_VOL_SLIDE = 6;
const FX_TREMOLO = 7;
const FX_VOLUME_SLIDE = 0xA;
const FX_SET_VOLUME = 0xC;
const FX_EXTENDED = 0xE;

// Main effects
const FX_SET_PAN = 0x8;

// Extended effects (E sub-commands)
/** True when an effect column command is tone portamento (3xx, 5xy): the row's note is a glide target, not a new note. */
export function isTonePortamentoEffect(effTyp: number | undefined): boolean {
  return effTyp === FX_TONE_PORTA || effTyp === FX_TONE_PORTA_VOL_SLIDE;
}

const EFX_FINE_PORTA_UP = 0x1;
const EFX_FINE_PORTA_DOWN = 0x2;
const EFX_VIBRATO_WAVEFORM = 0x4;
const EFX_TREMOLO_WAVEFORM = 0x7;
const EFX_NOTE_RETRIGGER = 0x9;
const EFX_FINE_VOLUME_UP = 0xA;
const EFX_FINE_VOLUME_DOWN = 0xB;
const EFX_NOTE_CUT = 0xC;
const EFX_NOTE_DELAY = 0xD;

// XM linear period → frequency: period change of 1 = 2^(1/768) frequency ratio
// Porta speed of N → N*4 period units per tick in XM
const FREQ_RATIO_PER_PERIOD_UNIT = Math.pow(2, 1 / 768);

/** Pattern cell data needed for effect processing */
export interface EffectPatternCell {
  note: number;
  instrument: number;
  effTyp: number;
  eff: number;
  volume: number;
  flag1?: number;
  flag2?: number;
  flag3?: number;
  flag4?: number;
  effTyp2?: number;
  eff2?: number;
  effTyp3?: number;
  eff3?: number;
  effTyp4?: number;
  eff4?: number;
}

/** Dependencies injected from TrackerReplayer */
export interface SynthEffectDeps {
  /** Get the set of instrument IDs that are synth-replaced */
  getReplacedInstruments(): Set<number>;
  /** Get pattern cell data for a given channel and row */
  getPatternCell(channel: number, row: number): EffectPatternCell | null;
  /** Get the number of channels */
  getChannelCount(): number;
  /** The format store's editor mode: decides whether `volume` is an XM byte (0x10-0x50) or a raw 0-64 level */
  getEditorMode(): string | null;
  /** Set frequency on a synth channel via ToneEngine at the audio time of the tick (rows are reported ahead of their sound) */
  applySynthFrequency(instrumentId: number, frequency: number, channelIndex: number, rampTime: number | undefined, time: number): void;
  /** The instrument's default volume (0-64): where a note with that instrument starts */
  getInstrumentDefaultVolume(instrumentId: number): number;
  /** Does this instrument's note velocity carry the note's volume (a SoundFont or SFZ player)? */
  noteVolumeIsVelocity(instrumentId: number): boolean;
  /** Set volume on a channel's gain node (0-1 linear) */
  setChannelGain(channelIndex: number, gain: number, time: number): void;
  /** A volume slide or note cut moved the channel's volume (0-64): a later note without an instrument number starts there. */
  channelVolumeSlid?(channelIndex: number, volume: number): void;
  /** Set panning on a channel (0=full left, 128=center, 255=full right) */
  setChannelPan(channelIndex: number, pan: number): void;
  /** Get the last triggered frequency for a channel from ToneEngine */
  getChannelBaseFrequency(channelIndex: number): number;
  /** Get the instrument ID currently active on a channel */
  getChannelInstrumentId(channelIndex: number): number;
  /** Retrigger the currently playing note on a channel (E9x) */
  retriggerNote(channelIndex: number, time: number): void;
  /** Trigger a delayed note at tick N (EDx) */
  triggerDelayedNote(channelIndex: number, xmNote: number, instrumentId: number, volume: number, time: number): void;
}

interface EffectChannelState {
  instrumentId: number;

  // Base state (from note trigger)
  baseFrequency: number;
  /** The channel's real pitch: the note plus portamento. Vibrato and arpeggio sound offsets from it. */
  currentFrequency: number;
  /** The pitch last sent to the synth, offsets included; 0 before anything was sent. */
  sentFrequency: number;
  baseVolume: number;       // 0-64
  currentVolume: number;    // 0-64
  /** The volume the sounding note's velocity carries (0-64), or null when the lane carries it all. */
  velocityVolume: number | null;

  // Portamento
  portaSpeed: number;
  portaTarget: number;      // Hz, for tone portamento
  portaActive: boolean;

  // Vibrato
  vibratoSpeed: number;
  vibratoDepth: number;
  vibratoPos: number;       // 0-255 phase
  vibratoWaveform: number;  // 0=sine, 1=ramp, 2=square

  // Tremolo
  tremoloSpeed: number;
  tremoloDepth: number;
  tremoloPos: number;
  tremoloWaveform: number;

  // Arpeggio
  arpeggioX: number;        // semitones up for tick phase 1
  arpeggioY: number;        // semitones up for tick phase 2

  // Volume slide
  volSlideSpeed: number;    // +x up, -y down (with memory)

  // Fine portamento (effect memory)
  finePortaUpSpeed: number;
  finePortaDownSpeed: number;

  // Panning
  currentPan: number;            // 0=left, 128=center, 255=right

  // Note retrigger (E9x): retrigger every N ticks
  retriggerInterval: number;     // 0 = inactive
  retriggerCounter: number;      // countdown; fires when it reaches 0

  // Note delay (EDx): delay note trigger by N ticks
  noteDelayTick: number;         // 0 = no delay; >0 = fire at this tick
  noteDelayXmNote: number;       // XM note number to trigger
  noteDelayInstrumentId: number; // instrument ID for delayed trigger
  noteDelayVolume: number;       // volume for delayed trigger (0-64)

  // Current effect
  effectType: number;
  effectParam: number;
}

export class SynthEffectProcessor {
  private deps: SynthEffectDeps;

  // Tick timing
  private lastRow = -1;
  private lastOrder = -1;
  private rowStartTime = 0;
  private lastProcessedTick = -1;
  private speed = 6;
  private tempo = 125;

  // Per-channel effect state (sparse — only replaced instrument channels)
  private channels = new Map<number, EffectChannelState>();
  /** The pitch last sent to each instrument by each channel (`channel:instrument`). */
  private sentPitches = new Map<string, number>();

  constructor(deps: SynthEffectDeps) {
    this.deps = deps;
  }

  /** Called on every worklet position callback (~344/sec) */
  process(audioTime: number, row: number, order: number, speed: number, tempo: number): void {
    this.speed = speed;
    this.tempo = tempo;

    const isRowChange = (row !== this.lastRow || order !== this.lastOrder);

    if (isRowChange) {
      this.lastRow = row;
      this.lastOrder = order;
      this.rowStartTime = audioTime;
      this.lastProcessedTick = 0;
      // Tick 0 — note triggering is handled by fireHybridNotesForRow(),
      // we only initialize effect state here
      this.initRowEffects(row, audioTime);
    } else {
      // Compute tick from elapsed time since row start
      const tickDuration = 2.5 / this.tempo;
      const elapsed = audioTime - this.rowStartTime;
      const newTick = Math.min(
        Math.floor(elapsed / tickDuration),
        this.speed - 1
      );

      // Process any new ticks (tick 1+ only — tick 0 is handled on row change)
      while (this.lastProcessedTick < newTick) {
        this.lastProcessedTick++;
        this.processEffectTick(this.lastProcessedTick, audioTime);
      }
    }
  }

  /** Reset state (on stop/seek). `sentPitches` stays: the synths keep their bend, so the next note must return it. */
  reset(): void {
    this.channels.clear();
    this.lastRow = -1;
    this.lastOrder = -1;
    this.lastProcessedTick = -1;
  }

  // ============================================================
  // Row-level initialization (tick 0)
  // ============================================================

  private initRowEffects(row: number, time: number): void {
    const replaced = this.deps.getReplacedInstruments();
    const numChannels = this.deps.getChannelCount();

    for (let ch = 0; ch < numChannels; ch++) {
      const instId = this.deps.getChannelInstrumentId(ch);
      if (!instId || !replaced.has(instId)) {
        this.channels.delete(ch);
        continue;
      }

      const cell = this.deps.getPatternCell(ch, row);
      if (!cell) continue;

      let state = this.channels.get(ch);
      if (!state) {
        state = createDefaultState(instId);
        this.channels.set(ch, state);
      }

      state.instrumentId = instId;

      // Reset per-row transient state (retrigger counter, note delay) on each new row
      state.retriggerInterval = 0;
      state.retriggerCounter = 0;
      state.noteDelayTick = 0;
      state.noteDelayXmNote = 0;
      state.noteDelayInstrumentId = 0;
      state.noteDelayVolume = 64;

      // Only reset base/current frequency when a new note triggers (not on empty rows).
      // For tone portamento (3xx/5xy), the note sets portaTarget instead — don't reset.
      const fx = cell.effTyp ?? 0;
      const hasNote = cell.note > 0 && cell.note < 97;
      const isTonePorta = isTonePortamentoEffect(fx);

      if (hasNote && !isTonePorta) {
        const baseFreq = this.deps.getChannelBaseFrequency(ch);
        if (baseFreq > 0) {
          state.baseFrequency = baseFreq;
          state.currentFrequency = baseFreq;
          // A note trigger does not clear a pitch the effects left on the voice: synths that
          // take setFrequency as a pitch bend (VST bridge, DX7, sfizz, OPL3 ...) keep the bend
          // across noteOn. So after a slide, vibrato or arpeggio the new note's own pitch is
          // sent, or the new note would start slid away from it.
          // Asked per instrument and kept over stop and seek: the synth holds the bend, not the channel.
          const sent = this.sentPitches.get(pitchKey(ch, instId)) ?? 0;
          if (sent > 0 && sent !== baseFreq) {
            this.sendFrequency(ch, state, baseFreq, time);
          } else {
            state.sentFrequency = baseFreq;
            this.sentPitches.set(pitchKey(ch, instId), baseFreq);
          }
        }
      } else if (state.sentFrequency > 0 && state.sentFrequency !== state.currentFrequency) {
        // Like FT2 and ProTracker, every row starts at the real pitch: a vibrato or arpeggio offset
        // left by the previous row must not stay on the voice once the effect stops.
        this.sendFrequency(ch, state, state.currentFrequency, time);
      }

      // An instrument number sets the channel to that instrument's default volume, also on a row without a note
      // (rowVolume.ts); a note without one keeps the channel's volume.
      if (cell.instrument && (!cell.note || hasNote)) {
        state.baseVolume = this.deps.getInstrumentDefaultVolume(cell.instrument);
        state.currentVolume = state.baseVolume;
        if (!hasNote) this.sendVolume(ch, state, state.currentVolume, time);
      }

      // Volume column: an XM byte (0x10-0x50) in classic mode, a raw 0-64 level in native-replayer
      // modes. The decoder owns that convention; null means the cell sets no volume.
      const columnVolume = this.readVolumeColumn(cell);
      if (columnVolume !== null) {
        state.baseVolume = columnVolume;
        state.currentVolume = columnVolume;
        // FT2: a volume column with no note sets the sounding note's level at tick 0, as Cxx does
        // (a note sets its own in startNoteVolume)
        if (!hasNote) this.sendVolume(ch, state, columnVolume, time);
      }

      // Parse primary effect column
      const param = cell.eff ?? 0;
      state.effectType = fx;
      state.effectParam = param;
      this.initEffect(ch, state, fx, param, cell, time);

      // Check additional effect columns (IT multi-column)
      if (cell.effTyp2 && cell.eff2 !== undefined) {
        this.initEffect(ch, state, cell.effTyp2, cell.eff2, cell, time);
      }

      // This gain is the channel's only synth volume (the note velocity does not carry it),
      // so every new note sets it: no Cxx, slide or tremolo from an earlier note carries
      // into the next one. A delayed note (EDx) sets it when it fires.
      if (hasNote && state.noteDelayTick === 0) {
        this.startNoteVolume(ch, state, cell.instrument || state.instrumentId, time);
      }
    }
  }

  /** The cell's volume column as a 0-64 level, or null when the cell sets no volume. */
  private readVolumeColumn(cell: EffectPatternCell): number | null {
    const level = decodeVolumeColumn(cell.volume, this.deps.getEditorMode());
    return level === null ? null : level * VOLUME_COLUMN_MAX;
  }

  private initEffect(ch: number, state: EffectChannelState, fx: number, param: number,
    cell: EffectPatternCell, time: number): void {
    switch (fx) {
      case FX_SET_PAN:
        state.currentPan = param;
        this.deps.setChannelPan(ch, param);
        break;

      case FX_ARPEGGIO:
        if (param !== 0) {
          state.arpeggioX = (param >> 4) & 0x0F;
          state.arpeggioY = param & 0x0F;
        } else {
          state.arpeggioX = 0;
          state.arpeggioY = 0;
        }
        break;

      case FX_PORTA_UP:
        if (param !== 0) state.portaSpeed = param;
        break;

      case FX_PORTA_DOWN:
        if (param !== 0) state.portaSpeed = param;
        break;

      case FX_TONE_PORTA:
        if (param !== 0) state.portaSpeed = param;
        if (cell.note > 0 && cell.note < 97) {
          state.portaTarget = xmNoteToFreq(cell.note);
          state.portaActive = true;
        }
        break;

      case FX_VIBRATO:
        if ((param >> 4) !== 0) state.vibratoSpeed = (param >> 4) & 0x0F;
        if ((param & 0x0F) !== 0) state.vibratoDepth = param & 0x0F;
        break;

      case FX_TONE_PORTA_VOL_SLIDE:
        if (param !== 0) initVolSlide(state, param);
        break;

      case FX_VIBRATO_VOL_SLIDE:
        if (param !== 0) initVolSlide(state, param);
        break;

      case FX_TREMOLO:
        if ((param >> 4) !== 0) state.tremoloSpeed = (param >> 4) & 0x0F;
        if ((param & 0x0F) !== 0) state.tremoloDepth = param & 0x0F;
        break;

      case FX_VOLUME_SLIDE:
        if (param !== 0) initVolSlide(state, param);
        break;

      case FX_SET_VOLUME:
        state.currentVolume = Math.min(64, param);
        state.baseVolume = state.currentVolume;
        this.sendVolume(ch, state, state.currentVolume, time);
        break;

      case FX_EXTENDED: {
        const subCmd = (param >> 4) & 0x0F;
        const subParam = param & 0x0F;
        switch (subCmd) {
          case EFX_FINE_PORTA_UP:
            if (subParam !== 0) state.finePortaUpSpeed = subParam;
            state.currentFrequency *= Math.pow(FREQ_RATIO_PER_PERIOD_UNIT, state.finePortaUpSpeed * 4);
            this.sendFrequency(ch, state, state.currentFrequency, time, 0.002);
            break;
          case EFX_FINE_PORTA_DOWN:
            if (subParam !== 0) state.finePortaDownSpeed = subParam;
            state.currentFrequency /= Math.pow(FREQ_RATIO_PER_PERIOD_UNIT, state.finePortaDownSpeed * 4);
            this.sendFrequency(ch, state, state.currentFrequency, time, 0.002);
            break;
          case EFX_VIBRATO_WAVEFORM:
            state.vibratoWaveform = subParam & 0x03;
            break;
          case EFX_TREMOLO_WAVEFORM:
            state.tremoloWaveform = subParam & 0x03;
            break;
          case EFX_NOTE_RETRIGGER:
            if (subParam > 0) {
              state.retriggerInterval = subParam;
              state.retriggerCounter = subParam;
            }
            break;
          case EFX_NOTE_DELAY:
            // Only delay if the row has a note to defer
            if (subParam > 0 && cell.note > 0 && cell.note < 97) {
              state.noteDelayTick = subParam;
              state.noteDelayXmNote = cell.note;
              state.noteDelayInstrumentId = cell.instrument || state.instrumentId;
              state.noteDelayVolume = this.readVolumeColumn(cell) ?? state.currentVolume;
            }
            break;
          case EFX_FINE_VOLUME_UP:
            state.currentVolume = Math.min(64, state.currentVolume + subParam);
            state.baseVolume = state.currentVolume;
            this.slideVolume(ch, state, time);
            break;
          case EFX_FINE_VOLUME_DOWN:
            state.currentVolume = Math.max(0, state.currentVolume - subParam);
            state.baseVolume = state.currentVolume;
            this.slideVolume(ch, state, time);
            break;
          case EFX_NOTE_CUT:
            // EC0 fires immediately on tick 0 (FT2 behavior)
            if (subParam === 0) {
              state.currentVolume = 0;
              this.slideVolume(ch, state, time);
            }
            break;
        }
        break;
      }
    }
  }

  // ============================================================
  // Tick-level processing (tick 1+)
  // ============================================================

  private processEffectTick(tick: number, time: number): void {
    this.channels.forEach((state, ch) => {
      switch (state.effectType) {
        case FX_ARPEGGIO:
          if (state.arpeggioX !== 0 || state.arpeggioY !== 0) {
            this.processArpeggio(ch, state, tick, time);
          }
          break;
        case FX_PORTA_UP:
          this.processPortaUp(ch, state, time);
          break;
        case FX_PORTA_DOWN:
          this.processPortaDown(ch, state, time);
          break;
        case FX_TONE_PORTA:
          this.processTonePorta(ch, state, time);
          break;
        case FX_VIBRATO:
          this.processVibrato(ch, state, time);
          break;
        case FX_TONE_PORTA_VOL_SLIDE:
          this.processTonePorta(ch, state, time);
          this.processVolSlide(ch, state, time);
          break;
        case FX_VIBRATO_VOL_SLIDE:
          this.processVibrato(ch, state, time);
          this.processVolSlide(ch, state, time);
          break;
        case FX_TREMOLO:
          this.processTremolo(ch, state, time);
          break;
        case FX_VOLUME_SLIDE:
          this.processVolSlide(ch, state, time);
          break;
        case FX_EXTENDED: {
          const subCmd = (state.effectParam >> 4) & 0x0F;
          const subParam = state.effectParam & 0x0F;
          if (subCmd === EFX_NOTE_CUT && tick === subParam) {
            state.currentVolume = 0;
            this.slideVolume(ch, state, time);
          }
          if (subCmd === EFX_NOTE_RETRIGGER && state.retriggerInterval > 0) {
            state.retriggerCounter--;
            if (state.retriggerCounter <= 0) {
              state.retriggerCounter = state.retriggerInterval;
              this.deps.retriggerNote(ch, time);
            }
          }
          if (subCmd === EFX_NOTE_DELAY && state.noteDelayTick > 0 && tick === state.noteDelayTick) {
            const delayNote = state.noteDelayXmNote;
            const delayInst = state.noteDelayInstrumentId;
            const delayVol = state.noteDelayVolume;
            state.noteDelayTick = 0;
            state.baseVolume = delayVol;
            state.currentVolume = delayVol;
            this.startNoteVolume(ch, state, delayInst, time);
            this.deps.triggerDelayedNote(ch, delayNote, delayInst, delayVol, time);
          }
          break;
        }
      }
    });
  }

  // ============================================================
  // Individual effect processors
  // ============================================================

  private processArpeggio(ch: number, state: EffectChannelState, tick: number, time: number): void {
    const phase = tick % 3;
    let freq = state.currentFrequency;
    if (phase === 1) freq *= Math.pow(2, state.arpeggioX / 12);
    else if (phase === 2) freq *= Math.pow(2, state.arpeggioY / 12);

    this.sendFrequency(ch, state, freq, time);
  }

  private sendFrequency(ch: number, state: EffectChannelState, freq: number, time: number, rampTime?: number): void {
    state.sentFrequency = freq;
    this.sentPitches.set(pitchKey(ch, state.instrumentId), freq);
    this.deps.applySynthFrequency(state.instrumentId, freq, ch, rampTime, time);
  }

  private processPortaUp(ch: number, state: EffectChannelState, time: number): void {
    state.currentFrequency *= Math.pow(FREQ_RATIO_PER_PERIOD_UNIT, state.portaSpeed * 4);
    state.currentFrequency = Math.min(state.currentFrequency, 22050);
    this.sendFrequency(ch, state, state.currentFrequency, time, 0.002);
  }

  private processPortaDown(ch: number, state: EffectChannelState, time: number): void {
    state.currentFrequency /= Math.pow(FREQ_RATIO_PER_PERIOD_UNIT, state.portaSpeed * 4);
    state.currentFrequency = Math.max(state.currentFrequency, 1);
    this.sendFrequency(ch, state, state.currentFrequency, time, 0.002);
  }

  private processTonePorta(ch: number, state: EffectChannelState, time: number): void {
    if (!state.portaActive || state.portaTarget <= 0) return;

    const slideAmount = Math.pow(FREQ_RATIO_PER_PERIOD_UNIT, state.portaSpeed * 4);

    if (state.currentFrequency < state.portaTarget) {
      state.currentFrequency *= slideAmount;
      if (state.currentFrequency >= state.portaTarget) {
        state.currentFrequency = state.portaTarget;
        state.portaActive = false;
      }
    } else if (state.currentFrequency > state.portaTarget) {
      state.currentFrequency /= slideAmount;
      if (state.currentFrequency <= state.portaTarget) {
        state.currentFrequency = state.portaTarget;
        state.portaActive = false;
      }
    }

    this.sendFrequency(ch, state, state.currentFrequency, time, 0.002);
  }

  private processVibrato(ch: number, state: EffectChannelState, time: number): void {
    // Advance phase (XM: speed is multiplied by 4 internally)
    state.vibratoPos = (state.vibratoPos + state.vibratoSpeed * 4) & 0xFF;

    const phase = (state.vibratoPos >> 2) & 0x1F;
    let waveValue: number;
    switch (state.vibratoWaveform) {
      case 1: // Ramp down
        waveValue = (phase << 3);
        if (state.vibratoPos & 0x80) waveValue = 255 - waveValue;
        break;
      case 2: // Square
        waveValue = 255;
        break;
      default: // Sine
        waveValue = VIBRATO_TABLE[phase & 31] ?? 0;
        break;
    }

    // Convert period delta to frequency multiplier
    const periodDelta = (waveValue * state.vibratoDepth) >> 5;
    // In XM, positive period delta (first half 0-127) → period UP → freq DOWN,
    // so we negate: freq multiplier uses -periodDelta for the first half.
    const sign = (state.vibratoPos & 0x80) ? 1 : -1;
    const freqMultiplier = Math.pow(FREQ_RATIO_PER_PERIOD_UNIT, sign * periodDelta);

    const freq = state.currentFrequency * freqMultiplier;
    this.sendFrequency(ch, state, freq, time, 0.002);
  }

  private processTremolo(ch: number, state: EffectChannelState, time: number): void {
    state.tremoloPos = (state.tremoloPos + state.tremoloSpeed * 4) & 0xFF;

    const phase = (state.tremoloPos >> 2) & 0x1F;
    let waveValue: number;
    switch (state.tremoloWaveform) {
      case 1:
        waveValue = (phase << 3);
        if (state.tremoloPos & 0x80) waveValue = 255 - waveValue;
        break;
      case 2:
        waveValue = 255;
        break;
      default:
        waveValue = VIBRATO_TABLE[phase & 31] ?? 0;
        break;
    }

    const tremDelta = (waveValue * state.tremoloDepth) >> 6;
    let vol: number;
    if (state.tremoloPos & 0x80) {
      vol = Math.max(0, state.baseVolume - tremDelta);
    } else {
      vol = Math.min(64, state.baseVolume + tremDelta);
    }

    state.currentVolume = vol;
    this.sendVolume(ch, state, vol, time);
  }

  /**
   * A new note's volume. A SoundFont or SFZ player takes it as the note velocity (as OpenMPT
   * gives a plugin instrument the note row's volume), so its velocity curve, filter and layers
   * apply; the lane then stays neutral. Any other synth takes it on the lane.
   */
  private startNoteVolume(ch: number, state: EffectChannelState, instrumentId: number, time: number): void {
    state.velocityVolume = this.deps.noteVolumeIsVelocity(instrumentId) ? state.currentVolume : null;
    this.sendVolume(ch, state, state.currentVolume, time);
  }

  /** A 0-64 channel volume to the lane: relative to what the note velocity already carries. */
  private sendVolume(ch: number, state: EffectChannelState, volume: number, time: number): void {
    const carried = state.velocityVolume;
    const gain = carried === null ? volume / 64 : carried > 0 ? volume / carried : 0;
    this.deps.setChannelGain(ch, gain, time);
  }

  /** state.currentVolume moved without a level in the cell: tell the synth and the replayer's channel. */
  private slideVolume(ch: number, state: EffectChannelState, time: number): void {
    this.sendVolume(ch, state, state.currentVolume, time);
    this.deps.channelVolumeSlid?.(ch, state.currentVolume);
  }

  private processVolSlide(ch: number, state: EffectChannelState, time: number): void {
    state.currentVolume += state.volSlideSpeed;
    state.currentVolume = Math.max(0, Math.min(64, state.currentVolume));
    this.slideVolume(ch, state, time);
  }
}

// ============================================================
// Helpers (module-level for performance — no allocations)
// ============================================================

function initVolSlide(state: EffectChannelState, param: number): void {
  const hi = (param >> 4) & 0x0F;
  const lo = param & 0x0F;
  if (hi > 0) state.volSlideSpeed = hi;
  else if (lo > 0) state.volSlideSpeed = -lo;
}

function xmNoteToFreq(xmNote: number): number {
  // XM note 49 = C-4 = MIDI 60 = 261.63 Hz
  const midiNote = xmNote + 11;
  return 440 * Math.pow(2, (midiNote - 69) / 12);
}

const pitchKey = (ch: number, instrumentId: number): string => `${ch}:${instrumentId}`;

function createDefaultState(instrumentId: number): EffectChannelState {
  return {
    instrumentId,
    baseFrequency: 440,
    sentFrequency: 0,
    currentFrequency: 440,
    baseVolume: 64,
    currentVolume: 64,
    velocityVolume: null,
    portaSpeed: 0,
    portaTarget: 0,
    portaActive: false,
    vibratoSpeed: 0,
    vibratoDepth: 0,
    vibratoPos: 0,
    vibratoWaveform: 0,
    tremoloSpeed: 0,
    tremoloDepth: 0,
    tremoloPos: 0,
    tremoloWaveform: 0,
    arpeggioX: 0,
    arpeggioY: 0,
    volSlideSpeed: 0,
    finePortaUpSpeed: 0,
    finePortaDownSpeed: 0,
    currentPan: 128,
    retriggerInterval: 0,
    retriggerCounter: 0,
    noteDelayTick: 0,
    noteDelayXmNote: 0,
    noteDelayInstrumentId: 0,
    noteDelayVolume: 64,
    effectType: 0,
    effectParam: 0,
  };
}
