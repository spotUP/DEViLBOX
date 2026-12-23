/**
 * TFMX Adapter — Maps TFMXNativeData to format-agnostic FormatChannel[].
 *
 * Single source of truth for TFMX data display. The editor views
 * consume FormatChannel[] from these functions — no logic duplication.
 */

import type { ColumnDef, FormatCell, FormatChannel } from '@/components/shared/format-editor-types';
import type { TFMXNativeData, TFMXPatternCommand, TFMXTrackstepEntry } from '@/types/tfmxNative';
import { TFMX_NOP_EFFTYP, TFMX_STOP_EFFTYP, TFMX_FADE_EFFTYP, TFMX_FLAG_EFFTYP, TFMX_NOTE_EFFTYP, TFMX_MACRO_EFFTYP, TFMX_VOLUME_EFFTYP, TFMX_KEYUP_EFFTYP, TFMX_DELAY_EFFTYP } from '@/types/tfmxNative';
import { headerChars } from '@/lib/tracker/caretGeometry';
import type { EffectCellDescription } from '@/utils/effectCellDescription';

// ── Helpers ──────────────────────────────────────────────────────────────────

const NOTE_NAMES = ['C-', 'C#', 'D-', 'D#', 'E-', 'F-', 'F#', 'G-', 'G#', 'A-', 'A#', 'B-'];

/** Convert TFMX note index (0-63) to display string */
export function tfmxNoteToString(noteIdx: number): string {
  if (noteIdx < 0 || noteIdx > 63) return '---';
  const octave = Math.floor(noteIdx / 12);
  const semitone = noteIdx % 12;
  return `${NOTE_NAMES[semitone]}${octave}`;
}

function hex2(val: number): string {
  if (val < 0) return '--';
  return val.toString(16).toUpperCase().padStart(2, '0');
}

// ── Source command names (TFMX editor manual, checked against libtfmxaudiodecoder) ──

/**
 * Trackstep EFFE commands. 3 is TIMESHARE in the 4-voice player and 7-VOICE in the 7-voice
 * player (the decoder runs both as trackCmd_7V); any command above 4 plays as STOP.
 */
export function tfmxTrackstepCommandName(cmd: number, sevenVoice: boolean): string {
  switch (cmd) {
    case 0: return 'STOP';
    case 1: return 'LOOP';
    case 2: return 'SPEED';
    case 3: return sevenVoice ? '7-VOICE' : 'TIMESHARE';
    case 4: return 'FADE';
    default: return 'STOP';
  }
}

/**
 * An EFFE step in source words with its parameters. word1/word2 are the step's third and
 * fourth 16-bit words. LOOP: target step, count (0 = forever). SPEED: speed, rate.
 * FADE: speed and target volume in the low bytes. 7-VOICE: signed fine speed in word2's low byte.
 */
export function effeCommandToString(cmd: number, word1: number, word2 = 0, sevenVoice = false): string {
  const name = tfmxTrackstepCommandName(cmd, sevenVoice);
  switch (cmd) {
    case 1: return `${name} to step ${word1} ${word2 === 0 ? 'forever' : `${word2} times`}`;
    case 2: return `${name} ${word1} rate ${word2}`;
    case 3: { const x = (word2 & 0xFF) > 127 ? (word2 & 0xFF) - 256 : (word2 & 0xFF); return `${name} fine ${x}`; }
    case 4: return `${name} to ${word2 & 0xFF} speed ${word1 & 0xFF}`;
    default: return name;
  }
}

const EFFE_CODES = ['ST', 'LP', 'SP', '7V', 'FD'];

export interface TFMXTrackstepCellText { pat: string; trans: string }

/**
 * Matrix text of one trackstep cell (2 + 3 characters). Pattern byte $80 continue (CO),
 * $FE clear the voice named by the transpose byte (CL + voice), $FF empty (--).
 * An EFFE step shows its command code and first word on track 1, its second word on track 2;
 * a LOOP shows its target step there, the loop-target marker.
 */
/** Per trackstep row: this voice starts `patternIdx` there (the matrix highlights those cells). */
export function tfmxPatternHighlightRows(steps: readonly TFMXTrackstepEntry[], voiceIdx: number, patternIdx: number): boolean[] {
  return steps.map(s => !s.isEFFE && s.voices[voiceIdx]?.patternNum === patternIdx);
}

export function tfmxTrackstepCellText(step: TFMXTrackstepEntry, voiceIdx: number): TFMXTrackstepCellText {
  if (step.isEFFE) {
    const cmd = (step.effeCommand ?? 0) > 4 ? 0 : (step.effeCommand ?? 0);
    const w1 = step.effeParam ?? 0;
    const w2 = step.effeParam2 ?? 0;
    if (voiceIdx === 0) {
      if (cmd === 0) return { pat: 'ST', trans: '...' };
      if (cmd === 1) return { pat: 'LP', trans: `>${hex2(w1 & 0xFF)}` };
      if (cmd === 4) return { pat: 'FD', trans: ` ${hex2(w2 & 0xFF)}` };
      return { pat: EFFE_CODES[cmd], trans: ` ${hex2((cmd === 3 ? w2 : w1) & 0xFF)}` };
    }
    if (voiceIdx === 1 && (cmd === 1 || cmd === 2 || cmd === 4)) {
      return { pat: '..', trans: ` ${hex2((cmd === 4 ? w1 : w2) & 0xFF)}` };
    }
    return { pat: '..', trans: '...' };
  }
  const voice = step.voices[voiceIdx];
  if (!voice) return { pat: '--', trans: '...' };
  const byte = voice.patternByte;
  if (byte === 0x80) return { pat: 'CO', trans: '...' };
  if (byte === 0xFE) return { pat: 'CL', trans: ` ${hex2(voice.transpose & 0xFF)}` };
  if (byte >= 0xFE) return { pat: '--', trans: '...' };
  return { pat: hex2(voice.patternNum), trans: `${voice.transpose < 0 ? '-' : '+'}${hex2(Math.abs(voice.transpose))}` };
}

/** Pattern commands $F0-$FF by low nibble, names as in the TFMX editor. */
export const TFMX_PATTERN_COMMAND_NAMES: readonly string[] = [
  'END', 'LOOP', 'CONT', 'WAIT', 'STOP', 'KUP^', 'VIBR', 'ENVE',
  'GSPT', 'ROPT', 'FADE', 'PPAT', 'FXPR', 'FLAG', 'STOP', 'NOP!',
];

// ── Pattern command type descriptions ────────────────────────────────────────

const CMD_NAMES: Record<string, string> = {
  note: 'Note',
  noteWait: 'Note+Wait',
  portamento: 'Porta',
};

function commandEffectString(cmd: TFMXPatternCommand): string {
  if (cmd.byte0 >= 0xF0) {
    const name = TFMX_PATTERN_COMMAND_NAMES[cmd.byte0 & 0x0F];
    if (cmd.type === 'wait') return `${name} ${cmd.byte1}`;
    if (cmd.type === 'vibrato' || cmd.type === 'envelope' || cmd.type === 'loop' || cmd.type === 'cont'
      || cmd.byte0 === 0xF8 || cmd.byte0 === 0xFA || cmd.byte0 === 0xFB) {
      return `${name} ${hex2(cmd.byte1)}:${hex2(cmd.byte3)}`;
    }
    return name;
  }
  return CMD_NAMES[cmd.type] ?? cmd.type;
}

// ── Trackstep Matrix Columns ─────────────────────────────────────────────────

function makeVoiceColumn(voiceIdx: number): ColumnDef {
  return {
    key: `v${voiceIdx}`,
    label: `TRACK${voiceIdx + 1}`,
    charWidth: 7,
    type: 'hex' as const,
    color: '#e0a050',
    emptyColor: '#404040',
    emptyValue: -1,
    hexDigits: 2,
    formatter: (val: number) => {
      if (val === -1) return '  ---  ';
      if (val === -2) return ' HOLD  ';
      // val encodes: patternNum in bits 15-8, transpose in bits 7-0
      const pat = (val >> 8) & 0xFF;
      const transByte = val & 0xFF;
      const trans = transByte > 127 ? transByte - 256 : transByte;
      const sign = trans >= 0 ? '+' : '-';
      return `P${pat.toString().padStart(2, '0')}:${sign}${hex2(Math.abs(trans))}`;
    },
  };
}

export const TFMX_TRACKSTEP_COLUMNS: ColumnDef[] = [
  makeVoiceColumn(0),
  makeVoiceColumn(1),
  makeVoiceColumn(2),
  makeVoiceColumn(3),
];

// ── Pattern Editor Columns ───────────────────────────────────────────────────

export const TFMX_PATTERN_COLUMNS: ColumnDef[] = [
  {
    key: 'raw',
    label: 'Raw',
    charWidth: 9,
    type: 'hex',
    color: '#808080',
    emptyColor: '#303030',
    emptyValue: undefined,
    hexDigits: 4,
    formatter: (val: number) => {
      const b0 = (val >>> 24) & 0xFF;
      const b1 = (val >>> 16) & 0xFF;
      const b2 = (val >>> 8) & 0xFF;
      const b3 = val & 0xFF;
      return `${hex2(b0)} ${hex2(b1)} ${hex2(b2)}${hex2(b3)}`;
    },
  },
  {
    key: 'note',
    label: 'Note',
    charWidth: 3,
    type: 'note',
    color: '#e0c060',
    emptyColor: '#404030',
    emptyValue: -1,
    formatter: (val: number) => val < 0 ? '---' : tfmxNoteToString(val),
  },
  {
    key: 'macro',
    label: 'Macro',
    headerChars: headerChars('Macro'),
    charWidth: 2,
    type: 'hex',
    color: '#60e060',
    emptyColor: '#304030',
    emptyValue: -1,
    hexDigits: 2,
    formatter: (val: number) => val < 0 ? '--' : hex2(val),
  },
  {
    key: 'wait',
    label: 'Wait',
    headerChars: headerChars('Wait'),
    charWidth: 2,
    type: 'hex',
    color: '#60c0e0',
    emptyColor: '#303840',
    emptyValue: -1,
    hexDigits: 2,
    formatter: (val: number) => val < 0 ? '--' : hex2(val),
  },
  {
    key: 'detune',
    label: 'Detune',
    headerChars: headerChars('Detune'),
    charWidth: 2,
    type: 'hex',
    color: '#c080e0',
    emptyColor: '#383040',
    emptyValue: -1,
    hexDigits: 2,
    formatter: (val: number) => val < 0 ? '--' : hex2(val),
  },
  {
    key: 'effect',
    label: 'Effect',
    charWidth: 9,
    type: 'hex',
    color: '#a0a0a0',
    emptyColor: '#383838',
    emptyValue: 0,
    hexDigits: 2,
    formatter: () => '',  // effect text is handled by commandEffectString in the cell
  },
];

// ── Trackstep → FormatChannel[] ──────────────────────────────────────────────

/**
 * Convert the trackstep matrix for the active subsong into FormatChannel[].
 * Returns one FormatChannel per voice (4 channels), where each row is a trackstep entry.
 * EFFE rows are encoded with a special flag value in all voice cells.
 */
export function tfmxTrackstepToChannels(native: TFMXNativeData): FormatChannel[] {
  const channels: FormatChannel[] = [];
  const activeSteps = native.tracksteps;

  for (let v = 0; v < native.numVoices; v++) {
    const rows: FormatCell[] = [];

    for (const step of activeSteps) {
      if (step.isEFFE) {
        // EFFE command: encode as special value in all voice columns
        // Use -3 to distinguish from hold (-2) and stop (-1)
        rows.push({
          [`v${v}`]: -3,
          effeCommand: step.effeCommand ?? 0,
          effeParam: step.effeParam ?? 0,
          stepIndex: step.stepIndex,
        });
      } else {
        const voice = step.voices[v];
        if (!voice || voice.isStop) {
          rows.push({ [`v${v}`]: -1, stepIndex: step.stepIndex });
        } else if (voice.isHold) {
          rows.push({ [`v${v}`]: -2, stepIndex: step.stepIndex });
        } else {
          // Pack pattern number + transpose into single value
          const transByte = voice.transpose < 0 ? voice.transpose + 256 : voice.transpose;
          rows.push({
            [`v${v}`]: (voice.patternNum << 8) | (transByte & 0xFF),
            stepIndex: step.stepIndex,
          });
        }
      }
    }

    channels.push({
      label: `TRACK${v + 1}`,
      patternLength: rows.length,
      rows,
      isPatternChannel: true,
    });
  }

  return channels;
}

/**
 * Get the trackstep entries for the active subsong (for matrix rendering).
 */
export function tfmxGetActiveSteps(native: TFMXNativeData): TFMXTrackstepEntry[] {
  return native.tracksteps;
}

// ── Pattern → FormatChannel[] ────────────────────────────────────────────────

/**
 * Convert a single TFMX pattern from the pool into FormatChannel[] for the pattern editor.
 * Returns a single FormatChannel with TFMX_PATTERN_COLUMNS.
 */
export function tfmxPatternToChannels(
  native: TFMXNativeData,
  patternIdx: number,
): FormatChannel[] {
  if (patternIdx < 0 || patternIdx >= native.patterns.length) {
    return [{
      label: `Pattern ${patternIdx} (empty)`,
      patternLength: 0,
      rows: [],
      columns: TFMX_PATTERN_COLUMNS,
      isPatternChannel: true,
    }];
  }

  const commands = native.patterns[patternIdx];
  const rows: FormatCell[] = commands.map(cmd => ({
    raw: cmd.raw,
    note: cmd.note ?? -1,
    macro: cmd.macro ?? -1,
    wait: cmd.wait !== undefined ? cmd.wait : -1,
    detune: cmd.detune !== undefined ? cmd.detune : -1,
    effect: 0,  // placeholder — the actual text comes from commandEffectString
  }));

  return [{
    label: `Pattern ${patternIdx.toString().padStart(3, '0')} (${commands.length} cmds)`,
    patternLength: rows.length,
    rows,
    columns: TFMX_PATTERN_COLUMNS,
    isPatternChannel: true,
  }];
}

/**
 * Get a human-readable effect description for a pattern command.
 */
export { commandEffectString as tfmxCommandEffectString };

/**
 * What a trackstep matrix cell edit writes for one voice: the pattern number and signed transpose
 * setTFMXTrackstepVoice takes, or null when the edit has nothing to write (EFFE command step, or a
 * transpose typed on a voice with no pattern).
 *
 * A stopped (--) or held (HD) voice takes a pattern typed into it: it plays that pattern from this
 * step, untransposed. Songs that start with only some voices running (turrican_bonus starts on two
 * of eight) need this to put patterns on the other voices.
 */
export function tfmxTrackstepCellEdit(
  step: TFMXTrackstepEntry,
  voiceIdx: number,
  columnKey: string,
  value: number,
): { patNum: number; transpose: number } | null {
  if (step.isEFFE) return null;
  const voice = step.voices[voiceIdx];
  if (!voice) return null;
  const silent = voice.isStop || voice.isHold;
  if (columnKey === 'pat') return { patNum: value & 0xFF, transpose: silent ? 0 : voice.transpose };
  if (columnKey === 'trans') {
    if (silent) return null;
    return { patNum: voice.patternNum, transpose: ((value & 0x100) ? -1 : 1) * (value & 0xFF) };
  }
  return null;
}

/** Grid cell fields the TFMX parser fills (TFMXParser.ts cell build). */
interface TFMXGridCell { note?: number; effTyp?: number; eff?: number; effTyp2?: number; eff2?: number }

const TFMX_CELL_MEANINGS: Record<number, string> = {
  0x1: 'Loop back in the pattern.', 0x2: 'Continue in another pattern.',
  0x8: 'Glide the pitch (GSPT).', 0x9: 'Portamento to a note offset (ROPT).', 0xB: 'Play a pattern (PPAT).',
  0xC: 'Lock the note (FXPR).', 0xE: 'Stop a custom pattern.',
};

/**
 * Hover description of a TFMX grid effect slot: inverts the parser's XM-style cell encoding back to
 * the TFMX note-byte class or pattern command. Display only; the cell stays as typed.
 */
export function tfmxDescribeCell(cell: object | undefined, slot: number): EffectCellDescription | null {
  if (!cell) return null;
  const c = cell as TFMXGridCell;
  const typ = (slot === 0 ? c.effTyp : c.effTyp2) ?? 0;
  const val = (slot === 0 ? c.eff : c.eff2) ?? 0;
  if (!typ && !val) return null;
  const hex = (v: number) => v.toString(16).toUpperCase().padStart(2, '0');
  const command = `${typ.toString(16).toUpperCase()}${hex(val)}`;
  const hasNote = (c.note ?? 0) > 0 && c.note !== 97;
  if (typ === TFMX_NOTE_EFFTYP) return { command: `K${hex(val)}`, name: 'Second note', meaning: 'A second note of this voice on the same tick.', value: `Note index ${val}` };
  if (typ === TFMX_MACRO_EFFTYP) return { command: `M${hex(val)}`, name: 'Second note macro', meaning: 'The macro of the second note.', value: `Macro ${val}` };
  if (typ === TFMX_VOLUME_EFFTYP) return { command: `L${hex(val)}`, name: 'Second note volume', meaning: 'The relative volume of the second note.', value: `Volume ${val}` };
  if (typ === TFMX_DELAY_EFFTYP) {
    const ticks = val << 24 >> 24; // a signed byte
    return { command: `T${hex(val)}`, name: 'Delay', meaning: 'The commands from this column on play this many ticks after the row starts, or before it (FF is 1 tick before). Editing it moves them.', value: ticks < 0 ? `${-ticks} ticks before` : `${ticks} ticks` };
  }
  if (typ === TFMX_KEYUP_EFFTYP) return { command: `U${hex(val)}`, name: 'Key-up (F5)', meaning: 'A key-up of this voice on the same tick as the row\'s note.', value: 'None' };
  if (hasNote && slot === 0 && typ === 0x0F) return { command, name: 'Note with wait ($80-$BF)', meaning: 'Plays the note, then waits before the next pattern step.', value: `Wait ${val} jiffies` };
  if (hasNote && slot === 0 && typ === 0x03) return { command, name: 'Portamento note ($C0-$EF)', meaning: 'Slides from the current pitch to this note.', value: `Speed ${val}` };
  if (hasNote && slot === 1 && typ === 0x0E) return { command, name: 'Note with detune', meaning: 'Plays the note detuned; no wait.', value: `Detune ${val}` };
  if (hasNote) return null;
  if (typ === TFMX_NOP_EFFTYP) return { command: `N${hex(val)}`, name: 'NOP (FF)', meaning: 'No operation; takes no time.', value: 'None' };
  if (typ === 0x0F) return { command, name: 'WAIT (F3)', meaning: 'Waits before the next pattern step.', value: `${val} jiffies` };
  if (typ === 0x04) return { command, name: 'VIBR (F6)', meaning: 'Vibrato.', value: `Speed ${val >> 4}, depth ${val & 0x0F}` };
  if (typ === TFMX_STOP_EFFTYP) return { command: `S${hex(val)}`, name: 'STOP (F4)', meaning: 'Stop this voice.', value: 'None' };
  if (typ === TFMX_FADE_EFFTYP) return { command: `V${hex(val)}`, name: 'FADE (FA)', meaning: 'Fade the master volume.', value: `Value ${val}` };
  if (typ === TFMX_FLAG_EFFTYP) return { command: `G${hex(val)}`, name: 'FLAG (FD)', meaning: 'Set a flag.', value: `Parameter ${val}` };
  if (typ === 0x0A) return { command, name: 'ENVE (F7)', meaning: 'Volume envelope.', value: `Target volume ${val}` };
  if (typ === 0x0D) return { command, name: 'END (F0)', meaning: 'Ends the pattern; the trackstep advances.', value: 'None' };
  const name = TFMX_PATTERN_COMMAND_NAMES[typ];
  return name ? { command, name: `${name} (F${typ.toString(16).toUpperCase()})`, meaning: TFMX_CELL_MEANINGS[typ] ?? '', value: `Parameter ${val}` } : null;
}

// ── Pattern pool ─────────────────────────────────────────────────────────────

export interface TFMXPoolEntry {
  index: number;
  /** Commands in the pattern, END included. */
  commands: number;
  /** Ticks of one straight pass: the sum of note+wait and WAIT holds; LOOP and CONT are not followed. */
  ticks: number;
  /** Trackstep voices (all subsongs, EFFE lines skipped) that start this pattern. */
  uses: number;
  /** First trackstep that starts this pattern, -1 when none does. */
  firstStep: number;
}

/** One entry per pattern in the pool, in pool order. */
export function tfmxPatternPool(native: TFMXNativeData): TFMXPoolEntry[] {
  const pool: TFMXPoolEntry[] = native.patterns.map((cmds, index) => ({
    index,
    commands: cmds.length,
    ticks: cmds.reduce((sum, c) => sum + (c.wait ?? 0), 0),
    uses: 0,
    firstStep: -1,
  }));
  for (const step of native.tracksteps) {
    if (step.isEFFE) continue;
    for (const v of step.voices) {
      const entry = !v.isHold && !v.isStop ? pool[v.patternNum] : undefined;
      if (!entry) continue;
      entry.uses++;
      if (entry.firstStep < 0) entry.firstStep = step.stepIndex;
    }
  }
  return pool;
}

/** One pattern command as text: note, macro and wait or detune, or the F-command by its TFMX editor name. */
export function tfmxPatternCommandText(cmd: TFMXPatternCommand): string {
  if (cmd.byte0 >= 0xF0) return commandEffectString(cmd);
  const head = `${tfmxNoteToString(cmd.note ?? -1)} ${hex2(cmd.macro ?? -1)}`;
  if (cmd.type === 'noteWait') return `${head} Wait ${cmd.wait}`;
  if (cmd.type === 'portamento') return `${head} Portamento ${cmd.byte3}`;
  return cmd.detune ? `${head} Detune ${cmd.detune}` : head;
}
