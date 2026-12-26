/**
 * commandStreamEffectGlyphs.ts - Riff Raff and Howie Davies stream commands as grid effects.
 *
 * SINGLE SOURCE OF TRUTH for the effTyp integers these two formats' commands occupy in the tracker grid. None is
 * an XM effect; each keeps its own id and its operand verbatim (low byte), named in the player's terms
 * (third-party/nuade/players/{riffraff,howiedavies}). `effTyp` is a GLOBAL id space shared by every format's
 * display path (xmEffectToString + TrackerGLRenderer + TrackerCanvas2DRenderer); the blocks are 0x510..0x517, 0x520..0x521, 0x530..0x531, 0x534..0x537, 0x538..0x53a, 0x540..0x542, 0x544..0x546, 0x548..0x54a, 0x550..0x554, 0x557..0x55e, 0x560..0x56F, 0x5b0..0x5b9, 0x5c0..0x5cf, 0x5d0..0x5d4, 0x5d5..0x5de, 0x5e0..0x5ff 0x630..0x639 and 0x640
 * (beathovenEffectGlyphs.ts holds 0x500..0x503).
 *
 * ZERO imports on purpose - imported by the renderer workers.
 */

export const RR_FX_BASE = 0x510;
/** Riff Raff pattern commands that change a voice's state (riffraff.c rr_run_command; Modulation and Loop do nothing in the player). */
export const RR_FX = {
  /** V: set volume. */
  setVolume: RR_FX_BASE,
  /** S: volume slide target (first argument byte). */
  volumeSlide: RR_FX_BASE + 1,
  /** R: volume slide rate (second argument byte). */
  volumeSlideRate: RR_FX_BASE + 2,
  /** F: master fade target (first argument byte). */
  masterFade: RR_FX_BASE + 3,
  /** G: master fade rate (second argument byte). */
  masterFadeRate: RR_FX_BASE + 4,
  /** P: pitch slide step, high byte (the 16-bit signed step is P then Q). */
  pitchSlide: RR_FX_BASE + 5,
  /** Q: pitch slide step, low byte. */
  pitchSlideLow: RR_FX_BASE + 6,
  /** O: pitch slide off. */
  pitchSlideOff: RR_FX_BASE + 7,
} as const;

export const HD_FX_BASE = 0x520;
/** Howie Davies pattern commands (howiedavies.c run_command). */
export const HD_FX = {
  /** S: speed, replayer ticks per sequencer step, for all voices. */
  speed: HD_FX_BASE,
  /** V: maximum volume. */
  maxVolume: HD_FX_BASE + 1,
} as const;

export const HC_FX_BASE = 0x530;
/** Jochen Hippel CoSo note parameter (hippel.c step_voice; MCMD uses the same two, mcmd.c INFO_PORTAMENTO / INFO_ALT_FSEQ, shown with these ids): the byte after the info byte, read when info bits 5-7 are set. */
export const HC_FX = {
  /** P: portamento rate (info bit 5, the byte feeds hip_portamento_apply). */
  portamento: HC_FX_BASE,
  /** F: frequency sequence number replacing the instrument's own (info bit 6). */
  altSequence: HC_FX_BASE + 1,
} as const;

export const DSR_FX_BASE = 0x534;
/** Desire track commands that a grid row shows (third-party/nuade/players/desire/dsr_driver.c run_sequencer). */
export const DSR_FX = {
  /** V: volume of the voice (0x8B). */
  volume: DSR_FX_BASE,
  /** S: speed of the slide from the last note to the next, 0 = none (0x86). */
  slideSpeed: DSR_FX_BASE + 1,
  /** P: signed pitch offset in 96ths of an octave (0x8A). */
  pitchOffset: DSR_FX_BASE + 2,
  /** M: number of the modulation (vibrato, arpeggio) table, 0 to F (0x9x). */
  modulationTable: DSR_FX_BASE + 3,
} as const;

export const THM_FX_BASE = 0x538;
/** Thomas Hermann row commands and note flags (thomasHermannGrid.ts). */
export const THM_FX = {
  /** S: how the note starts. 1 = slide from the last pitch, 2 = the voice is not stopped the tick before, 3 = both. */
  start: THM_FX_BASE,
  /** R: the instrument starts again at its own pitch. */
  retrigger: THM_FX_BASE + 1,
  /** X: the voice stops. */
  stop: THM_FX_BASE + 2,
} as const;

export const SPL_FX_BASE = 0x540;
/** Sound Programming Language extra note bytes (spl.c step_voice): an instrument record whose flags say so makes a note command carry 1 or 3 more note bytes, each started in the same step. The operand is the stream byte verbatim (octave nibble, semitone nibble). */
export const SPL_FX = {
  /** N: second note byte of the command. */
  extraNote1: SPL_FX_BASE,
  /** N: third note byte of the command. */
  extraNote2: SPL_FX_BASE + 1,
  /** N: fourth note byte of the command. */
  extraNote3: SPL_FX_BASE + 2,
} as const;

export const PSA_FX_BASE = 0x544;
/** Professional Sound Artists: the amounts the standard Fxx and Axy have no room for (psaGrid.ts). */
export const PSA_FX = {
  /** S: ticks per row, 32 and up. */
  speed: PSA_FX_BASE,
  /** U: the volume rises by the parameter on every tick, 16 and up. */
  volumeUp: PSA_FX_BASE + 1,
  /** D: the volume falls by the parameter on every tick, 16 and up. */
  volumeDown: PSA_FX_BASE + 2,
} as const;

export const MC_FX_BASE = 0x548;
/** Mark Cooksey stream commands (third-party/nuade/players/{markcooksey,markcooksey_old}). */
export const MC_FX = {
  /** V: volume of the voice (0x63; old player 0x0C). */
  volume: MC_FX_BASE,
  /** P: portamento to every next note, its length in ticks (0x69). */
  portamento: MC_FX_BASE + 1,
  /** O: portamento off (0x6B). */
  portamentoOff: MC_FX_BASE + 2,
} as const;

export const RK_FX_BASE = 0x550;
/** Ron Klaren track commands that precede a note (NostalgicPlayer RonKlaren): the operand is the stream argument byte verbatim. */
export const RK_FX = {
  /** A: SetArpeggio (0x80), arpeggio number. */
  arpeggio: RK_FX_BASE,
  /** P: SetPortamento (0x81), end note index. */
  portamentoEnd: RK_FX_BASE + 1,
  /** P: SetPortamento (0x81), increment per tick. */
  portamentoIncrement: RK_FX_BASE + 2,
  /** W: SetPortamento (0x81), wait count. */
  portamentoWait: RK_FX_BASE + 3,
  /** S: ChangeAdsrSpeed (0x84), speed. */
  adsrSpeed: RK_FX_BASE + 4,
} as const;

/**
 * ZXAY STRC note commands 7 to 14 (third-party/bbmp/ay/stc_cr.cpp Player::row): the note plays on the AY's hardware
 * envelope. effTyp = STRC_FX_BASE + the command, which is the envelope shape (register 13); eff = the envelope period
 * (register 11). The glyph is the command's hex digit.
 */
export const STRC_FX_BASE = 0x550;

/** Grid id of a typed effect letter in a STRC song: 7 to E are its envelope shapes, else unchanged. */
export function strcTypedEffect(effTyp: number): number {
  return effTyp >= 7 && effTyp <= 14 ? STRC_FX_BASE + effTyp : effTyp;
}
export const STRC_FX = {
  envelope7: STRC_FX_BASE + 7, envelope8: STRC_FX_BASE + 8, envelope9: STRC_FX_BASE + 9, envelopeA: STRC_FX_BASE + 10,
  envelopeB: STRC_FX_BASE + 11, envelopeC: STRC_FX_BASE + 12, envelopeD: STRC_FX_BASE + 13, envelopeE: STRC_FX_BASE + 14,
} as const;

export const ST_FX_BASE = 0x560;
/**
 * Sawteeth part-step effect byte (Step.Eff: "4 bits eff, 4 bits value"): effTyp = ST_FX_BASE + the high nibble (0..15; high nibble 0 with a value still shows, as ST_FX_BASE itself),
 * eff = the low nibble. The glyph is the high nibble's hex digit. The nibble meanings are not in the repo's replayer
 * source (NostalgicPlayer's loader only reads Eff), so they are named by number, not guessed.
 */
export const ST_FX = {
  effect0: ST_FX_BASE, effect1: ST_FX_BASE + 1, effect2: ST_FX_BASE + 2, effect3: ST_FX_BASE + 3, effect4: ST_FX_BASE + 4, effect5: ST_FX_BASE + 5,
  effect6: ST_FX_BASE + 6, effect7: ST_FX_BASE + 7, effect8: ST_FX_BASE + 8, effect9: ST_FX_BASE + 9, effectA: ST_FX_BASE + 10,
  effectB: ST_FX_BASE + 11, effectC: ST_FX_BASE + 12, effectD: ST_FX_BASE + 13, effectE: ST_FX_BASE + 14, effectF: ST_FX_BASE + 15,
} as const;

export const HS_FX_BASE = 0x570;
/** Jochen Hippel ST (.hst/.sog/.soc) note event: info bit $20 sets a portamento; the event's extra byte is the speed per tick (Hippel ST replayer, lbC000854). */
export const HS_FX = {
  /** P: portamento, speed per tick (the extra byte of a note whose info has $20). */
  portamento: HS_FX_BASE,
} as const;

export const PR_FX_BASE = 0x580;
/**
 * Paul Robotham voice-stream commands (0x80..0xff, jump-table index = byte & 0x1f; docs in the header of paulRobothamGrid.ts):
 * effTyp = PR_FX_BASE + the command index, eff = its first operand byte (0 for a command without operand). The instrument
 * command (15) is the instrument column, so it has no id. Command 22 has two operands: the second is `masterFadeTicks`.
 * Names from the replayer (third-party/nuade/players/paulrobotham/paulrobotham.c command_run).
 */
export const PR_FX = {
  loopStart: PR_FX_BASE + 1,
  loopEnd: PR_FX_BASE + 2,
  vibratoDepth: PR_FX_BASE + 7,
  vibratoSpeed: PR_FX_BASE + 8,
  portamento: PR_FX_BASE + 9,
  vibratoTable: PR_FX_BASE + 11,
  envelopeTable: PR_FX_BASE + 12,
  volume: PR_FX_BASE + 13,
  tempo: PR_FX_BASE + 14,
  options: PR_FX_BASE + 19,
  /** Commands 20 and 21: one operand that nothing reads. */
  unused20: PR_FX_BASE + 20,
  unused21: PR_FX_BASE + 21,
  masterFade: PR_FX_BASE + 22,
  fadeStart: PR_FX_BASE + 23,
  fadeStep: PR_FX_BASE + 24,
  ledOff: PR_FX_BASE + 25,
  ledOn: PR_FX_BASE + 26,
  masterFadeTicks: PR_FX_BASE + 27,
} as const;

export const MD_FX_BASE = 0x5a0;
/**
 * Medley track-stream commands (medley.c mdl_run_command; byte 0x80 | command, then the parameter byte): effTyp = MD_FX_BASE +
 * the command number, eff = the parameter byte verbatim. Instrument is the instrument column; End, Call and the loop
 * commands are structure, not shown.
 */
export const MD_FX = {
  /** Command 2: voice volume table scale (the replayer builds the table from param >> 1). */
  volume: MD_FX_BASE + 2,
  /** Command 4: jump to a track picked at random from the list of (byte, track) pairs that follows; the parameter is the pair count. The pick is made at run time. */
  randomTrack: MD_FX_BASE + 4,
  /** Command 8: voice note offset added to every note (unsigned byte, wraps). */
  transpose: MD_FX_BASE + 8,
  /** A tied note (bit 7 of its duration byte): the pitch changes without a new attack. No value. */
  tie: MD_FX_BASE + 0x10 - 1,
} as const;

export const AMC_FX_BASE = 0x5b0;
/** AM-Composer effect entries the standard columns cannot hold (AmComposerParser.ts amcEffectCell). */
export const AMC_FX = {
  /** J: arpeggio whose eight periods are not a 0xy chord (a zero or off-scale period); the loaded periods are kept, eff is 0. */
  arpeggio: AMC_FX_BASE,
} as const;

export const SC_FX_BASE = 0x5b1;
/** Sean Connolly v2 stream and pattern commands (third-party/nuade/players/seanconnolly/sc_v2.c), one id per argument byte. */
export const SC_FX = {
  /** S: the note slides from this stored note (0xFE). */
  slideStart: SC_FX_BASE,
  /** R: slide rate, the second argument of 0xFE. */
  slideRate: SC_FX_BASE + 1,
  /** J: arpeggio table (0xFD in a pattern). */
  arpeggioTable: SC_FX_BASE + 2,
  /** T: transposition of wave sequences (0xF8). */
  sequenceTranspose: SC_FX_BASE + 3,
  /** H: length of a wave chunk, high byte (0xFB). */
  chunkHigh: SC_FX_BASE + 4,
  /** L: length of a wave chunk, low byte. */
  chunkLow: SC_FX_BASE + 5,
  /** K: notes keep the instrument running (0xFA). */
  keepInstrument: SC_FX_BASE + 6,
  /** I: notes start the instrument again (0xF9). */
  restartInstrument: SC_FX_BASE + 7,
  /** F: volume fade of all voices (0xFD in a stream). */
  fade: SC_FX_BASE + 8,
} as const;

export const SBR_FX_BASE = 0x5c0;
/**
 * Steve Barrett note-event commands (sbr_module.c sbr_decode_event): command byte $7A..$7F -> SBR_FX_BASE + its low
 * nibble, eff = its parameter byte verbatim; the envelope prefix $C0..$DF -> SBR_FX_BASE, eff = the envelope number.
 * A $7D chord of two notes shows as standard 0xy instead (SteveBarrettParser.ts steveBarrettChordArpeggio).
 */
export const SBR_FX = {
  /** E: envelope prefix; picks the note's volume envelope and vibrato (stevebarrett.c start_env). */
  envelope: SBR_FX_BASE,
  /** D: $7A vibrato delay, ticks before the vibrato starts. */
  vibratoDelay: SBR_FX_BASE + 0xa,
  /** X: $7B, a slide or glide the player port does not model. */
  slideB: SBR_FX_BASE + 0xb,
  /** H: $7C held chord; the parameter is the chord table bit mask, played as an arpeggio on this note and the next ones. */
  chordHold: SBR_FX_BASE + 0xc,
  /** C: $7D chord on this note whose notes are not a 0xy (bit mask of the chord table). */
  chord: SBR_FX_BASE + 0xd,
  /** Y: $7E, a slide or glide the player port does not model. */
  slideE: SBR_FX_BASE + 0xe,
  /** Z: $7F, a slide or glide the player port does not model. */
  slideF: SBR_FX_BASE + 0xf,
} as const;

export const SS_FX_BASE = 0x5d0;
/**
 * Speedy System cell bytes (speedysystem.c start_note / start_effect). The period slides 0x50 (add) and 0x51 (subtract)
 * are the standard 2xx and 1xx with the low byte of their 16-bit amount, as in Speedy A1 System.
 */
export const SS_FX = {
  /** D: second byte of a note: attack delay nibble, release delay nibble; FF starts no sound. */
  delays: SS_FX_BASE,
  /** H: high byte of the 16-bit slide amount, beside 1xx or 2xx. */
  amountHigh: SS_FX_BASE + 1,
  /** E: opcode 0x52..0x8F, ends the slide; the parameter is the opcode. */
  slideEnd: SS_FX_BASE + 2,
  /** X: third byte of a note above 0x30, which starts no sample. */
  noSample: SS_FX_BASE + 3,
  /** N: a note byte outside the player's period table; the parameter is the byte. */
  unknownNote: SS_FX_BASE + 4,
} as const;

export const MK2_FX_BASE = 0x5d5;
/** Mark II step and song row flags (markii.c play_column); every step value is the player's own, read-only in the grid. */
export const MK2_FX = {
  /** K: the DMA runs on, so the note or sample changes without a new start of the sample. */
  keep: MK2_FX_BASE,
  /** U: no note, the voice's last period goes up by the parameter (a lower pitch). */
  periodUp: MK2_FX_BASE + 1,
  /** D: no note, the voice's last period goes down by the parameter (a higher pitch). */
  periodDown: MK2_FX_BASE + 2,
  /** H: no note, the voice keeps its period. */
  hold: MK2_FX_BASE + 3,
  /** P: the second tick of the step plays the note this many semitones higher. */
  stepUp: MK2_FX_BASE + 4,
  /** Q: the second tick of the step plays the note this many semitones lower. */
  stepDown: MK2_FX_BASE + 5,
  /** W: the column changes Paula channels with the column to its right, until the next swap (no effect on voice 4). */
  swap: MK2_FX_BASE + 6,
  /** I: song row flag 0x20, on the first step: the volume ramps in over the steps. */
  fadeIn: MK2_FX_BASE + 7,
  /** O: song row flag 0x40, on the first step: the volume ramps out over the steps. */
  fadeOut: MK2_FX_BASE + 8,
  /** N: a note byte 0x60..0x7F, past the notes the grid can show; the parameter is the byte. */
  noteByte: MK2_FX_BASE + 9,
} as const;

export const JB_FX_BASE = 0x5e0;
/**
 * Jason Brooke stream commands (third-party/nuade/players/jasonbrooke: jb_a.c run_command, jb_b.c sequence_step). One effect
 * per argument byte; a command without an argument has eff 0. Envelope and pitch sequence are opcode ranges: eff is the number.
 */
export const JB_FX = {
  /** C: clears the slide, vibrato, note steps, tie and envelope flags of the voice. */
  clearFlags: JB_FX_BASE,
  /** P: pitch slide: the signed step (version B), or the high byte of the 16-bit step (version A). */
  slideStep: JB_FX_BASE + 0x1,
  /** P: version A: the low byte of the 16-bit slide step. */
  slideStepLow: JB_FX_BASE + 0x2,
  /** W: the delay of the pitch slide. */
  slideDelay: JB_FX_BASE + 0x3,
  /** D: the note goes down one semitone per step of the row. */
  noteDown: JB_FX_BASE + 0x4,
  /** U: the note goes up one semitone per step of the row. */
  noteUp: JB_FX_BASE + 0x5,
  /** S: vibrato: the speed byte. */
  vibratoSpeed: JB_FX_BASE + 0x6,
  /** H: vibrato: the depth byte. */
  vibratoDepth: JB_FX_BASE + 0x7,
  /** X: stops the song for all voices when this row has ended. */
  stop: JB_FX_BASE + 0x8,
  /** T: transposes the voice. */
  transpose: JB_FX_BASE + 0x9,
  /** K: the Paula modulation bits (AdkCon); the player reads the byte and does nothing with it. */
  modulation: JB_FX_BASE + 0xa,
  /** I: ties the next note to the one before. */
  tie: JB_FX_BASE + 0xb,
  /** J: ties the next note and does not restart the envelope. */
  tieNoEnvelope: JB_FX_BASE + 0xc,
  /** N: the next note does not restart the envelope. */
  noEnvelope: JB_FX_BASE + 0xd,
  /** L: pulse-width sample: the first level byte. */
  pulseHigh: JB_FX_BASE + 0xe,
  /** M: pulse-width sample: the second level byte. */
  pulseLow: JB_FX_BASE + 0xf,
  /** G: pulse-width sample: its length byte. */
  pulseLength: JB_FX_BASE + 0x10,
  /** V: the volume of the voice. */
  volume: JB_FX_BASE + 0x11,
  /** Z: a byte the player skips. */
  unusedByte: JB_FX_BASE + 0x12,
  /** O: transposes all voices. */
  globalTranspose: JB_FX_BASE + 0x13,
  /** B: the tempo: a step lasts 256 / tempo ticks. */
  tempo: JB_FX_BASE + 0x14,
  /** A: selects the pitch sequence (arpeggio) program. */
  sequenceProgram: JB_FX_BASE + 0x15,
  /** R: starts a loop in the stream. */
  loopStart: JB_FX_BASE + 0x16,
  /** R: starts a loop that plays twice. */
  loopTwice: JB_FX_BASE + 0x17,
  /** F: ends the loop. */
  loopEnd: JB_FX_BASE + 0x18,
  /** Q: selects the pitch sequence (arpeggio) by its number. */
  pitchSequence: JB_FX_BASE + 0x19,
  /** E: selects the volume envelope. */
  envelope: JB_FX_BASE + 0x1a,
  /** Y: version B command 0x8A..0x8F: the player ignores it. */
  unknown: JB_FX_BASE + 0x1b,
} as const;

export const PS_FX_BASE = 0x5fc;
/** Paul Summers stream commands (third-party/nuade/players/paulsummers/paulsummers.c run_command), one per argument byte. */
export const PS_FX = {
  /** V: volume of the voice (0xE). */
  volume: PS_FX_BASE,
  /** N: how many notes below the note played a slide starts (0x9). */
  slideSteps: PS_FX_BASE + 1,
  /** P: position of a slide, 0 = its start, 64 = the note played (0x8, first argument byte). */
  slideStep: PS_FX_BASE + 2,
  /** W: ticks before that position is set (0x8, second argument byte). */
  slideDelay: PS_FX_BASE + 3,
} as const;

export const MM_FX_BASE = 0x600;
/** MusicMaker V8 events (third-party/nuade/players/musicmaker/mm_event.c run_event, note_step, start_glide). */
export const MM_FX = {
  /** R01: the note plays the sample's loop (bit 7 of its second byte). */
  loop: MM_FX_BASE,
  /** N: the stored note, 0 to 63, where it is a quarter tone the note column cannot name. */
  storedNote: MM_FX_BASE + 1,
  /** L: the note changes pitch and volume without starting a sample. */
  legato: MM_FX_BASE + 2,
  /** G: the same with slides per tick, high nibble volume, low nibble period, both signed (0xF2). */
  glide: MM_FX_BASE + 3,
  /** H: G with the period slide doubled (0xFB). */
  glideDouble: MM_FX_BASE + 4,
  /** T: the same, gliding to this stored note over the length of the event. */
  glideTo: MM_FX_BASE + 5,
  /** U: the volume level (0 to 16) that glide ends on. */
  glideLevel: MM_FX_BASE + 6,
  /** M: 8 voices, the place in the sample is kept for a later note of instrument 37 (0xF1). */
  mark: MM_FX_BASE + 7,
  /** V: volume by note on or off (0xF4). */
  volumeByNote: MM_FX_BASE + 8,
  /** B: signed pitch bend speed, 0 = off (0xF6). */
  bend: MM_FX_BASE + 9,
  /** C: pitch scale, 0 = highest, else normal (0xF7). */
  pitchScale: MM_FX_BASE + 10,
  /** P: signed period slide per tick (0xF9). */
  periodSlide: MM_FX_BASE + 11,
  /** S: signed volume slide per tick (0xF9). */
  volumeSlide: MM_FX_BASE + 12,
  /** X: slide that changes sign every second tick, 0x80 up = of the volume, else of the period (0xF9). */
  alternate: MM_FX_BASE + 13,
  /** E: instrument (high nibble) gets vibrato and tremolo table (low nibble, 0 = none) (0xFA). */
  table: MM_FX_BASE + 14,
  /** I: number added to the instrument of E (0xF8). */
  tableBank: MM_FX_BASE + 15,
  /** Q: tempo as the song's tempo times the high nibble over the low one (0xFC). */
  tempoRatio: MM_FX_BASE + 16,
  /** Z: an event that does nothing in the player but takes time (0xF5, 0xFD). */
  nothing: MM_FX_BASE + 17,
} as const;

export const JT_FX_BASE = 0x620;
/** Jeroen Tel track entries (third-party/nuade/players/jeroentel/jeroentel.c read_note). */
export const JT_FX = {
  /** J: arpeggio list the note plays. */
  arpeggio: JT_FX_BASE,
  /** S: slide speed, period units per tick, from the note of the row to the note of T. */
  slideSpeed: JT_FX_BASE + 1,
  /** T: stored note the slide ends on, 0 = C-1. */
  slideTarget: JT_FX_BASE + 2,
  /** L: the note does not start the instrument again. */
  legato: JT_FX_BASE + 3,
  /** V: the note vibrates at once, without the instrument's vibrato delay (bit 7 of the note). */
  vibrato: JT_FX_BASE + 4,
} as const;

export const OKT_FX_BASE = 0x630;
/** Oktalyzer commands without an exact standard effect (third-party/nuade/players/oktalyzer/oktalyzer.c do_channel_effect). */
export const OKT_FX = {
  /** X: arpeggio 1 (command A), note - high nibble, note, note + low nibble, in the order of the player's table. */
  arpeggio1: OKT_FX_BASE,
  /** Y: arpeggio 2 (command B), note, note + low nibble, note, note - high nibble. */
  arpeggio2: OKT_FX_BASE + 1,
  /** Z: arpeggio 3 (command C), as X in the order of the player's second table. */
  arpeggio3: OKT_FX_BASE + 2,
  /** D: semitones down on every tick. */
  noteDownTick: OKT_FX_BASE + 3,
  /** U: semitones up on every tick. */
  noteUpTick: OKT_FX_BASE + 4,
  /** L: semitones down once. */
  noteDownLine: OKT_FX_BASE + 5,
  /** H: semitones up once. */
  noteUpLine: OKT_FX_BASE + 6,
  /** R: the sample leaves its loop and plays its end. */
  release: OKT_FX_BASE + 7,
  /** O: the volume of the tick before, then the argument as a volume command. */
  oldVolume: OKT_FX_BASE + 8,
  /** N: a command the player ignores. */
  nothing: OKT_FX_BASE + 9,
} as const;

export const TING_FX_BASE = 0x640;
/** Up Rough Ting (our own instrument, no file format): what a pad note carries beside the pad. */
export const TING_FX = {
  /** K: the key the pad plays at, a MIDI note number read against the pad's root note. No K: the pad's own pitch. */
  key: TING_FX_BASE,
} as const;

export const CS_FX_MIN = RR_FX_BASE;
export const CS_FX_MAX = TING_FX.key;

export const CS_EFFECT_GLYPH: Record<number, string> = {
  [RR_FX.setVolume]: 'V', [RR_FX.volumeSlide]: 'S', [RR_FX.volumeSlideRate]: 'R', [RR_FX.masterFade]: 'F',
  [RR_FX.masterFadeRate]: 'G', [RR_FX.pitchSlide]: 'P', [RR_FX.pitchSlideLow]: 'Q', [RR_FX.pitchSlideOff]: 'O',
  [HD_FX.speed]: 'S', [HD_FX.maxVolume]: 'V',
  [HC_FX.portamento]: 'P', [HC_FX.altSequence]: 'F',
  [RK_FX.arpeggio]: 'A', [RK_FX.portamentoEnd]: 'P', [RK_FX.portamentoIncrement]: 'P', [RK_FX.portamentoWait]: 'W', [RK_FX.adsrSpeed]: 'S',
  ...Object.fromEntries(Object.values(ST_FX).map((id) => [id, (id - ST_FX_BASE).toString(16).toUpperCase()])),
  ...Object.fromEntries(Object.values(STRC_FX).map((id) => [id, (id - STRC_FX_BASE).toString(16).toUpperCase()])),
  [HS_FX.portamento]: 'P',
  [PR_FX.loopStart]: 'L', [PR_FX.loopEnd]: 'E', [PR_FX.vibratoDepth]: 'H', [PR_FX.vibratoSpeed]: 'I', [PR_FX.portamento]: 'P',
  [PR_FX.vibratoTable]: 'Y', [PR_FX.envelopeTable]: 'Z', [PR_FX.volume]: 'V', [PR_FX.tempo]: 'T', [PR_FX.options]: 'F',
  [PR_FX.unused20]: 'M', [PR_FX.unused21]: 'X', [PR_FX.masterFade]: 'D', [PR_FX.masterFadeTicks]: 'G', [PR_FX.fadeStart]: 'U',
  [PR_FX.fadeStep]: 'K', [PR_FX.ledOff]: 'J', [PR_FX.ledOn]: 'N',
  [MD_FX.volume]: 'V', [MD_FX.randomTrack]: 'R', [MD_FX.transpose]: 'T', [MD_FX.tie]: 'L',
  [SPL_FX.extraNote1]: 'N', [SPL_FX.extraNote2]: 'N', [SPL_FX.extraNote3]: 'N',
  [AMC_FX.arpeggio]: 'J',
  [SBR_FX.envelope]: 'E', [SBR_FX.vibratoDelay]: 'D', [SBR_FX.slideB]: 'X', [SBR_FX.chordHold]: 'H', [SBR_FX.chord]: 'C',
  [SBR_FX.slideE]: 'Y', [SBR_FX.slideF]: 'Z',
  [SS_FX.delays]: 'D', [SS_FX.amountHigh]: 'H', [SS_FX.slideEnd]: 'E', [SS_FX.noSample]: 'X', [SS_FX.unknownNote]: 'N',
  [MK2_FX.keep]: 'K', [MK2_FX.periodUp]: 'U', [MK2_FX.periodDown]: 'D', [MK2_FX.hold]: 'H', [MK2_FX.stepUp]: 'P',
  [MK2_FX.stepDown]: 'Q', [MK2_FX.swap]: 'W', [MK2_FX.fadeIn]: 'I', [MK2_FX.fadeOut]: 'O', [MK2_FX.noteByte]: 'N',
  [JB_FX.clearFlags]: 'C', [JB_FX.slideStep]: 'P', [JB_FX.slideStepLow]: 'P', [JB_FX.slideDelay]: 'W',
  [JB_FX.noteDown]: 'D', [JB_FX.noteUp]: 'U', [JB_FX.vibratoSpeed]: 'S', [JB_FX.vibratoDepth]: 'H', [JB_FX.stop]: 'X',
  [JB_FX.transpose]: 'T', [JB_FX.modulation]: 'K', [JB_FX.tie]: 'I', [JB_FX.tieNoEnvelope]: 'J', [JB_FX.noEnvelope]:
  'N', [JB_FX.pulseHigh]: 'L', [JB_FX.pulseLow]: 'M', [JB_FX.pulseLength]: 'G', [JB_FX.volume]: 'V',
  [JB_FX.unusedByte]: 'Z', [JB_FX.globalTranspose]: 'O', [JB_FX.tempo]: 'B', [JB_FX.sequenceProgram]: 'A',
  [JB_FX.loopStart]: 'R', [JB_FX.loopTwice]: 'R', [JB_FX.loopEnd]: 'F', [JB_FX.pitchSequence]: 'Q', [JB_FX.envelope]:
  'E', [JB_FX.unknown]: 'Y',
  [SC_FX.slideStart]: 'S', [SC_FX.slideRate]: 'R', [SC_FX.arpeggioTable]: 'J', [SC_FX.sequenceTranspose]: 'T',
  [SC_FX.chunkHigh]: 'H', [SC_FX.chunkLow]: 'L', [SC_FX.keepInstrument]: 'K', [SC_FX.restartInstrument]: 'I', [SC_FX.fade]: 'F',
  [PSA_FX.speed]: 'S', [PSA_FX.volumeUp]: 'U', [PSA_FX.volumeDown]: 'D',
  [MC_FX.volume]: 'V', [MC_FX.portamento]: 'P', [MC_FX.portamentoOff]: 'O',
  [DSR_FX.volume]: 'V', [DSR_FX.slideSpeed]: 'S', [DSR_FX.pitchOffset]: 'P', [DSR_FX.modulationTable]: 'M',
  [THM_FX.start]: 'S', [THM_FX.retrigger]: 'R', [THM_FX.stop]: 'X',
  [MM_FX.loop]: 'R', [MM_FX.storedNote]: 'N', [MM_FX.legato]: 'L', [MM_FX.glide]: 'G', [MM_FX.glideDouble]: 'H',
  [MM_FX.glideTo]: 'T', [MM_FX.glideLevel]: 'U', [MM_FX.mark]: 'M', [MM_FX.volumeByNote]: 'V', [MM_FX.bend]: 'B',
  [MM_FX.pitchScale]: 'C', [MM_FX.periodSlide]: 'P', [MM_FX.volumeSlide]: 'S', [MM_FX.alternate]: 'X', [MM_FX.table]: 'E',
  [MM_FX.tableBank]: 'I', [MM_FX.tempoRatio]: 'Q', [MM_FX.nothing]: 'Z',
  [JT_FX.arpeggio]: 'J', [JT_FX.slideSpeed]: 'S', [JT_FX.slideTarget]: 'T', [JT_FX.legato]: 'L', [JT_FX.vibrato]: 'V',
  [OKT_FX.arpeggio1]: 'X', [OKT_FX.arpeggio2]: 'Y', [OKT_FX.arpeggio3]: 'Z', [OKT_FX.noteDownTick]: 'D', [OKT_FX.noteUpTick]: 'U',
  [OKT_FX.noteDownLine]: 'L', [OKT_FX.noteUpLine]: 'H', [OKT_FX.release]: 'R', [OKT_FX.oldVolume]: 'O', [OKT_FX.nothing]: 'N',
  [PS_FX.volume]: 'V', [PS_FX.slideSteps]: 'N', [PS_FX.slideStep]: 'P', [PS_FX.slideDelay]: 'W',  [TING_FX.key]: 'K',
};

/** A command of these formats as a 3-char grid token, or null outside the blocks. */
export function commandStreamEffectToString(effTyp: number, eff: number): string | null {
  const glyph = CS_EFFECT_GLYPH[effTyp];
  if (glyph === undefined) return null;
  return `${glyph}${(eff & 0xff).toString(16).toUpperCase().padStart(2, '0')}`;
}
