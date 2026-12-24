/**
 * TFMX Native Data Types — preserves the hierarchical structure for the TFMX editor.
 *
 * TFMX (The Final Music eXpander) stores music as:
 *   1. A trackstep matrix assigning patterns to 4 voices per song step
 *   2. A pool of up to 128 independent pattern command streams
 *   3. Macro instruments (volume + sound mod sequences)
 */

// ── Voice Assignment ─────────────────────────────────────────────────────────

export interface TFMXVoiceAssignment {
  /** Pattern number from the pool (-1 if stop/hold) */
  patternNum: number;
  /** Signed transpose value (low byte of trackstep entry) */
  transpose: number;
  /** 0x80 = hold previous pattern (don't restart) */
  isHold: boolean;
  /** 0xFF/0xFE = stop this voice */
  isStop: boolean;
  /** The step's pattern byte as stored: $80 continue, $FE clear the voice named by the transpose byte, $FF empty. */
  patternByte: number;
}

// ── Trackstep Entry ──────────────────────────────────────────────────────────

export interface TFMXTrackstepEntry {
  /** Absolute step index in the trackstep table */
  stepIndex: number;
  /** Voice assignments (4 for standard TFMX, 7 for 7-voice mode) */
  voices: TFMXVoiceAssignment[];
  /** True if this line is an EFFE control command, not voice data */
  isEFFE: boolean;
  /** EFFE sub-command: 0 STOP, 1 LOOP, 2 SPEED, 3 TIMESHARE / 7-VOICE, 4 FADE (tfmxTrackstepCommandName) */
  effeCommand?: number;
  /** EFFE first parameter word (LOOP target step, SPEED speed, FADE speed in the low byte) */
  effeParam?: number;
  /** EFFE second parameter word (LOOP count, SPEED rate, FADE target volume, 7-VOICE fine speed in the low byte) */
  effeParam2?: number;
}

// ── Pattern Command ──────────────────────────────────────────────────────────

export type TFMXCommandType =
  | 'note'        // byte0 < 0x80: note + immediate fetch
  | 'noteWait'    // byte0 0x80-0xBF: note + wait
  | 'portamento'  // byte0 0xC0-0xEF: portamento to note
  | 'end'         // F0: end pattern
  | 'loop'        // F1: loop
  | 'cont'        // F2: CONT, continue at pattern/step
  | 'wait'        // F3: wait N jiffies
  | 'stop'        // F4: stop player
  | 'keyup'       // F5: key-up (note off)
  | 'vibrato'     // F6: vibrato
  | 'envelope'    // F7: envelope
  | 'command';    // F8-FF: GSPT ROPT FADE PPAT FXPR FLAG STOP NOP! (TFMX_PATTERN_COMMAND_NAMES)

export interface TFMXPatternCommand {
  /** Original 4-byte big-endian command as u32 */
  raw: number;
  /** File byte offset of this command */
  fileOffset: number;
  /** Individual bytes for display */
  byte0: number;
  byte1: number;
  byte2: number;
  byte3: number;
  /** Semantic command type */
  type: TFMXCommandType;
  /** TFMX note index (0-63) — only for note/noteWait/portamento */
  note?: number;
  /** Macro/instrument number — only for note/noteWait/portamento */
  macro?: number;
  /** Wait time in jiffies — for noteWait and wait commands */
  wait?: number;
  /** Detune value — for note (immediate fetch) commands */
  detune?: number;
  /** Relative volume (0-15) — for note/noteWait/portamento */
  relVol?: number;
  /** F-command code (0-F) — for pattern commands */
  commandCode?: number;
  /** Command parameter byte(s) */
  commandParam?: number;
}

// ── Macro Command (Huelsbeck TFMX instrument format) ────────────────────────
//
// TFMX Huelsbeck instruments are 4-byte longword command streams indexed via
// the macro pointer table. Each command has:
//   byte 0 = command number (low 6 bits 0x00-0x29) + flags in top 2 bits
//   byte 1 = bb (first arg)
//   byte 2 = cd (second arg high)
//   byte 3 = ee (second arg low / third byte)
//
// Many commands combine cd:ee into a 16-bit word or bb:cd:ee into a 24-bit
// address. See TFMX_MACRO_COMMANDS for the per-command parameter layout.
//
// Reference: third-party/libtfmxaudiodecoder-main/src/Chris/Macro.cpp
//            third-party/libtfmxaudiodecoder-main/src/Chris/TFMXDecoder.h

export type TFMXMacroParamLayout =
  | 'none'        // command takes no parameters
  | 'addr24'      // bb:cd:ee — 24-bit address
  | 'word16'      // cd:ee — 16-bit word
  | 'byte_word'   // bb / cd:ee — byte + word (e.g. count + step)
  | 'byte'        // bb only — single byte
  | 'note_detune' // bb=note, cd:ee=signed detune
  | 'env'         // bb=speed, cd=count, ee=target volume
  | 'vibrato'     // bb=time, ee=intensity
  | 'volume'      // ee=volume only
  | 'addvol_note' // bb=note, cd=0xFE flag, ee=volume
  | 'wave'        // ee=sample number
  | 'wave_mod'    // bb=sample, cd:ee=other args
  | 'split'       // bb=threshold, cd:ee=step target
  | 'random'      // bb=macro, cd=speed, ee=mode
  | 'play_macro'  // bb=macro, cd=channel|noteVol, ee=detune
  | 'sid_speed'   // aa:bb=speed, cd:ee=delta
  | 'sid_op1';    // bb=speed, cd=interMod, ee=interDelta

export interface TFMXMacroCommandDef {
  /** Command opcode (0x00-0x29) */
  opcode: number;
  /** Short mnemonic (e.g. 'DMAoff', 'SetBegin', 'AddNote') */
  mnemonic: string;
  /** Human-readable description */
  description: string;
  /** Parameter layout for the editor */
  layout: TFMXMacroParamLayout;
}

/** Master table of all 42 TFMX Huelsbeck macro commands. */
export const TFMX_MACRO_COMMANDS: TFMXMacroCommandDef[] = [
  { opcode: 0x00, mnemonic: 'DMAoff',     description: 'DMAoff + Reset (stop sample, clear all)',         layout: 'none' },
  { opcode: 0x01, mnemonic: 'DMAon',      description: 'DMAon (start sample at selected begin)',          layout: 'byte' },
  { opcode: 0x02, mnemonic: 'SetBegin',   description: 'Set sample start address',                        layout: 'addr24' },
  { opcode: 0x03, mnemonic: 'SetLen',     description: 'Set sample length (words)',                       layout: 'word16' },
  { opcode: 0x04, mnemonic: 'Wait',       description: 'Wait N VBI ticks',                                layout: 'word16' },
  { opcode: 0x05, mnemonic: 'Loop',       description: 'Repeat block N times',                            layout: 'byte_word' },
  { opcode: 0x06, mnemonic: 'Cont',       description: 'Continue at another macro',                       layout: 'byte_word' },
  { opcode: 0x07, mnemonic: 'Stop',       description: 'End macro',                                       layout: 'none' },
  { opcode: 0x08, mnemonic: 'AddNote',    description: 'Note + detune (added to current note)',           layout: 'note_detune' },
  { opcode: 0x09, mnemonic: 'SetNote',    description: 'Set absolute note + detune',                      layout: 'note_detune' },
  { opcode: 0x0A, mnemonic: 'Reset',      description: 'Reset vibrato/portamento/envelope',               layout: 'none' },
  { opcode: 0x0B, mnemonic: 'Portamento', description: 'Start portamento (count + speed)',                layout: 'byte_word' },
  { opcode: 0x0C, mnemonic: 'Vibrato',    description: 'Vibrato (speed + intensity)',                     layout: 'vibrato' },
  { opcode: 0x0D, mnemonic: 'AddVolume',  description: 'Add to volume',                                   layout: 'volume' },
  { opcode: 0x0E, mnemonic: 'SetVolume',  description: 'Set absolute volume (0-3F)',                      layout: 'volume' },
  { opcode: 0x0F, mnemonic: 'Envelope',   description: 'Envelope (speed/count/target volume)',            layout: 'env' },
  { opcode: 0x10, mnemonic: 'LoopKeyUp',  description: 'Loop until key-up',                               layout: 'byte_word' },
  { opcode: 0x11, mnemonic: 'AddBegin',   description: 'Add offset to sample start',                      layout: 'byte_word' },
  { opcode: 0x12, mnemonic: 'AddLen',     description: 'Add to sample length (signed)',                   layout: 'word16' },
  { opcode: 0x13, mnemonic: 'StopSample', description: 'DMAoff without clear (optional volume)',          layout: 'volume' },
  { opcode: 0x14, mnemonic: 'WaitKeyUp',  description: 'Wait until key-up',                               layout: 'byte' },
  { opcode: 0x15, mnemonic: 'Gosub',      description: 'Goto submacro (saves return)',                    layout: 'byte_word' },
  { opcode: 0x16, mnemonic: 'Return',     description: 'Return to saved macro/step',                      layout: 'none' },
  { opcode: 0x17, mnemonic: 'SetPeriod',  description: 'Set Paula period directly',                       layout: 'word16' },
  { opcode: 0x18, mnemonic: 'SampleLoop', description: 'Shift sample start, halve length',                layout: 'addr24' },
  { opcode: 0x19, mnemonic: 'OneShot',    description: 'Force 1-sample one-shot',                         layout: 'none' },
  { opcode: 0x1A, mnemonic: 'WaitOnDMA',  description: 'Wait N wave cycles (loops)',                      layout: 'word16' },
  { opcode: 0x1B, mnemonic: 'RandomPlay', description: 'Random play (macro/speed/mode)',                  layout: 'random' },
  { opcode: 0x1C, mnemonic: 'SplitKey',   description: 'Branch on note threshold',                        layout: 'split' },
  { opcode: 0x1D, mnemonic: 'SplitVol',   description: 'Branch on volume threshold',                      layout: 'split' },
  { opcode: 0x1E, mnemonic: 'RndMask',    description: 'Set random mask byte',                            layout: 'byte' },
  { opcode: 0x1F, mnemonic: 'PrevNote',   description: 'AddNote using previous note as base',             layout: 'note_detune' },
  { opcode: 0x20, mnemonic: 'NOP',        description: 'Undefined / NOP',                                 layout: 'none' },
  { opcode: 0x21, mnemonic: 'PlayMacro',  description: 'Trigger macro on a channel',                      layout: 'play_macro' },
  { opcode: 0x22, mnemonic: 'SIDsetbeg',  description: 'SID source sample start',                         layout: 'addr24' },
  { opcode: 0x23, mnemonic: 'SIDsetlen',  description: 'SID buffer + source lengths',                     layout: 'sid_speed' },
  { opcode: 0x24, mnemonic: 'SIDop3ofs',  description: 'SID op3 offset',                                  layout: 'addr24' },
  { opcode: 0x25, mnemonic: 'SIDop3frq',  description: 'SID op3 speed + amplitude',                       layout: 'sid_speed' },
  { opcode: 0x26, mnemonic: 'SIDop2ofs',  description: 'SID op2 offset',                                  layout: 'addr24' },
  { opcode: 0x27, mnemonic: 'SIDop2frq',  description: 'SID op2 speed + amplitude',                       layout: 'sid_speed' },
  { opcode: 0x28, mnemonic: 'SIDop1',     description: 'SID op1 speed/interMod/delta',                    layout: 'sid_op1' },
  { opcode: 0x29, mnemonic: 'SIDstop',    description: 'Stop SID mode',                                   layout: 'byte' },
];

export interface TFMXMacroCommand {
  /** Step index within the macro (0-based) */
  step: number;
  /** Original 4-byte command as u32 (raw display) */
  raw: number;
  /** File byte offset of this command (for chip RAM patching) */
  fileOffset: number;
  /** Individual bytes */
  byte0: number;
  byte1: number;
  byte2: number;
  byte3: number;
  /** Command opcode (byte0 & 0x3F) */
  opcode: number;
  /** Command flags (byte0 & 0xC0, top 2 bits) */
  flags: number;
}

export interface TFMXMacro {
  /** Macro index in the pointer table (0-127) */
  index: number;
  /** File offset where the macro command stream starts */
  fileOffset: number;
  /** Number of 4-byte commands in this macro (including terminator) */
  length: number;
  /** Decoded command list (terminated by 0x07 Stop or end-of-data) */
  commands: TFMXMacroCommand[];
}

// ── Native Data ──────────────────────────────────────────────────────────────

export interface TFMXNativeData {
  /** Song name extracted from filename */
  songName: string;
  /** Text area lines (up to 6 × 40 chars) */
  textLines: string[];
  /** 32 subsong start step indices */
  songStarts: number[];
  /** 32 subsong end step indices */
  songEnds: number[];
  /** 32 subsong tempo values */
  songTempos: number[];
  /** Full trackstep table (all entries, not just active subsong) */
  tracksteps: TFMXTrackstepEntry[];
  /** Decoded pattern pool — index = TFMX pattern number */
  patterns: TFMXPatternCommand[][];
  /** File offsets for each pattern pointer (for reference) */
  patternPointers: number[];
  /** Number of voices: 4 (standard) or 7 (7-voice mode) */
  numVoices: number;
  /** Currently active subsong index (0-31) */
  activeSubsong: number;
  /** First trackstep index for the active subsong */
  firstStep: number;
  /** Last trackstep index for the active subsong */
  lastStep: number;
  /** Decoded macro instruments (Huelsbeck format: 4-byte command streams) */
  macros: TFMXMacro[];
  /** File offset of the macro pointer table */
  macroPointerTableOffset: number;
  /** File offset of trackstep 0 (an entry is 16 bytes: 8 voices of pattern byte + transpose byte) */
  trackstepOffset?: number;
  /** The trackstep index each grid pattern shows, by grid pattern index. Every trackstep line from
   *  firstStep has a grid pattern (an EFFE command line or all-stop step an empty one-row pattern), so
   *  the grid position is the row of `tracksteps`: one song position for every view. Maps the step
   *  the decoder plays to the grid. */
  gridSteps: number[];
  /** Every pass the song makes of a trackstep, in playing order (the visits of walkTfmxSong): the grid pattern that shows
   *  it and its time in the song, in seconds. Only in a song where a step stands in `gridSteps` more than once, because
   *  a later pass (EFFE 0001) plays commands of a held track that the first does not. */
  gridPasses?: { step: number; pattern: number; start: number; end: number }[];
  /** gridRowTicks[gridPattern][row] = the tick (from the step's start) the row starts at in the pattern's longest
   *  column (gridChannelRowTicks): the pattern's own rows, for the gutter, the cursor row and the timing table. */
  gridRowTicks: number[][];
  /** The ruler row in pattern ticks, one for every column of the song: the wait the song plays most often
   *  (tfmxRulerUnit). Rows are drawn at one height per unit, so a tick is the same height in every column. */
  gridTicksPerRow?: number;
  /** gridDelays[gridPattern] = flat [fileOffset, delay, column, ...]: the commands of a column that play
   *  `delay` ticks after their row's own tick (gridChannelRowTicks), or before it when `delay` is below 0. */
  gridDelays?: number[][];
  /** gridDelayRows[gridPattern][i] = the row of gridDelays entry i (its i-th triple). A command a loop plays again
   *  sits in several rows of a column, and each pass has its own delay; the row tells the passes apart. */
  gridDelayRows?: number[][];
  /** gridStackOffsets[gridPattern] = flat [fileOffset, column, row, ...]: the commands stacked in a row
   *  after its first one (the first is UADEPatternLayout.getCellFileOffset). */
  gridStackOffsets?: number[][];
  /** gridRepeats[gridPattern] = flat [row, column, ...]: the cells that hold only later loop passes of their
   *  commands (a TFMX track loop laid out again, pass by pass). Drawn like any cell (owner 2026-12-18); same stored command as the first pass. */
  gridRepeats?: number[][];
  /** File offsets of the commands shown in more than one grid cell (loop passes, or one TFMX pattern in several
   *  steps): an edit of any of those cells lays the grid out again so every copy shows it (tfmxWaitRelayout). */
  gridSharedOffsets?: number[];
  /** gridChannelRowTicks[gridPattern][column][row] = the pattern tick (from the step's start) that column's own
   *  row starts at. Every column has a row on every ruler line (gridTicksPerRow) and one on every tick it runs
   *  commands. Only a column's own rows are listed; the grid pattern is as long as
   *  its longest column and pads the others with empty cells. */
  gridChannelRowTicks?: number[][][];
  /** Pattern ticks each grid pattern's step lasts: the tick its columns' last rows end at. */
  gridStepTicks?: number[];
  /** Rows whose commands need more than the 8 effect columns of a cell, so some are not shown (bytes kept). 0 in every demo song. */
  gridHiddenStacks?: number;
  /** Jiffies (1/50 s) one pattern tick lasts, by grid pattern. */
  gridJiffiesPerTick?: number[];
}

/** Grid effTyp for TFMX FF (NOP): base-36 'N', so it never shares 0x0F ("F", F3 WAIT). */
export const TFMX_NOP_EFFTYP = 23;
/** Grid effTyp for TFMX F4 (STOP): base-36 'S'; the raw nibble 4 is the F6 vibrato code. */
export const TFMX_STOP_EFFTYP = 28;
/** Grid effTyp for TFMX FA (FADE): base-36 'V' (master volume); the raw nibble 0x0A is the F7 envelope code. */
export const TFMX_FADE_EFFTYP = 31;
/** Grid effTyp for TFMX FD (FLAG): base-36 'G'; the raw nibble 0x0D is the F0 END code. */
export const TFMX_FLAG_EFFTYP = 16;

/** Grid effTyps of a note the row's one note column has no room for (a second note of the same voice on the same
 *  tick), raw from its bytes: base-36 'K' the note index (byte 0 & $3F), 'M' the macro (byte 1), 'L' the volume
 *  (byte 2 high nibble). A second key-up shows as 'U'. */
export const TFMX_NOTE_EFFTYP = 20;
export const TFMX_VOLUME_EFFTYP = 21;
export const TFMX_MACRO_EFFTYP = 22;
export const TFMX_KEYUP_EFFTYP = 30;
/** Grid effTyp of a row delay, base-36 'T': the pattern ticks after the row's own tick that the row's commands
 *  from this column on (up to the next 'T') play at; in front of every other column it also holds for the note
 *  column. A signed byte (FE = 2 ticks before the row). Stands where commands play too close for a text row
 *  each, so a channel needs one note column only. Editing it moves those commands. */
export const TFMX_DELAY_EFFTYP = 29;

/** Grid effTyp of a TFMX pattern command byte (F0-FF) shown as its raw nibble, with the colliding ones moved to their own codes. */
export function tfmxCommandEffTyp(b0: number): number {
  switch (b0) {
    case 0xF4: return TFMX_STOP_EFFTYP;
    case 0xFA: return TFMX_FADE_EFFTYP;
    case 0xFD: return TFMX_FLAG_EFFTYP;
    case 0xFF: return TFMX_NOP_EFFTYP;
    default: return b0 & 0x0F;
  }
}
