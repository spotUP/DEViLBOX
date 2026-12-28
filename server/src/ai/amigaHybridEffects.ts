// Single source for the "amiga-hybrid-effects" help topic: the pattern commands of Amiga Hybrid songs (.hyb), from section 10
// of thoughts/shared/plans/2026-12-23-amiga-hybrid-synth-format.md and the player amiga-hybrid/core/hy_core.s, with the
// parameter numbers from the table the editors use. Feeds get_mcp_help and docs/formats/amiga-hybrid-effects.md (kept
// equal by src/utils/__tests__/amigaHybridEffects.test.ts).
import { HYBRID_PARAMS, HYBRID_SONG_PARAMS } from '../../../src/engine/amigahybrid/amigaHybridParams';

export const AMIGA_HYBRID_TOPIC = 'amiga-hybrid-effects';

/** [effTyp, name, parameters and behaviour] */
export const AMIGA_HYBRID_COMMANDS: ReadonlyArray<readonly [number, string, string]> = [
  [0x01, 'slide up', 'eff:eff2 = step in 1/64 semitone, added on every tick; the note stays there'],
  [0x02, 'slide down', 'eff:eff2 = step in 1/64 semitone, taken off on every tick; the note stays there'],
  [0x03, 'slide to note', 'eff:eff2 = step in 1/64 semitone per tick towards the note of the cell; without a sounding note the note starts normally'],
  [0x04, 'vibrato', 'eff = rate, added to the phase on every tick (256 is one cycle); eff2 = depth; sine'],
  [0x05, 'arpeggio', 'the ticks go round note, note + eff, note + eff2, in semitones'],
  [0x06, 'volume slide', 'on every tick eff is added and eff2 taken off; held from 0 to 64'],
  [0x07, 'set pan', 'eff = 0; eff2 = pan, 0 left, 128 centre, 255 right; does nothing in a song with four channels'],
  [0x08, 'note cut', 'eff = 0; eff2 = tick on which the note is cut'],
  [0x09, 'note delay', 'eff = 0; eff2 = tick on which the whole cell is played'],
  [0x0a, 'sample offset', 'eff:eff2 x 256 bytes into the sample; sample instruments only; behind the end it goes to the end'],
  [0x0b, 'jump to order', 'eff:eff2 = order position, below the number of orders'],
  [0x0c, 'pattern break', 'eff = 0; eff2 = row of the next pattern'],
  [0x0d, 'ticks per row', 'eff = 0; eff2 = 1 to 255'],
  [0x0e, 'samples per tick', 'eff:eff2 = 1 or more; the tempo at the mix rate of the song'],
  [0x10, 'set parameter', 'eff = parameter number (list below), eff2 = value, held inside the range of the parameter'],
  [0x11, 'slide parameter', 'eff = parameter number, eff2 = signed step (0x80 to 0xFF go down) on every tick; held from 0 to the limit'],
  [0x12, 'acid note', 'eff = 0; eff2 = 1 accent, 2 slide, 3 both; read when the note of the cell starts'],
  [0x13, 'ProTracker slide up', 'eff = 0; eff2 = ProTracker periods taken off on every tick but the first, down to 113'],
  [0x14, 'ProTracker slide down', 'eff = 0; eff2 = ProTracker periods added on every tick but the first, up to 856'],
  [0x15, 'ProTracker slide to note', 'eff = 0; eff2 = ProTracker periods per tick towards the note of the cell, on every tick but the first; 0 takes the last speed, no note goes on to the last one'],
  [0x16, 'ProTracker vibrato', 'eff = 0; eff2 = speed in the high digit, depth in the low digit; a digit 0 takes the last one; not on the first tick'],
  [0x17, 'ProTracker volume slide', 'eff = 0; eff2 = up in the high digit, down in the low digit; up wins; on every tick but the first'],
  [0x18, 'ProTracker slide to note and volume slide', 'eff = 0; eff2 = the volume slide as in 0x17; the slide to note goes on as with 0x15 and 0'],
  [0x19, 'ProTracker vibrato and volume slide', 'eff = 0; eff2 = the volume slide as in 0x17; the vibrato goes on as with 0x16 and 0'],
  [0x1a, 'pattern loop', 'eff = 0; eff2 = 0 marks the row where the loop of this track begins, 1 to 15 goes back to it that many times'],
  [0x1b, 'step sample start', 'eff:eff2 = signed step x 256 bytes from the last sample start of the track, which 0x0A sets; past the end it starts at 0, before the beginning at the last whole step; sample instruments only'],
];

/** What the name of a parameter does not say, by its label. */
const NOTES: Readonly<Record<string, string>> = {
  Grit: 'a gain of 64^(value/255) into the saturation after the ladder. What the gain adds in loudness is taken back, so the line stays about as loud as without Grit; at the top the accents sit 4 to 5 dB over the body.',
};

const hex = (n: number): string => n.toString(16).toUpperCase().padStart(2, '0');

interface Row { offset: number; label: string; group: string; bit?: number; options?: ReadonlyArray<string | { label: string }> }
function numbers(params: readonly Row[], base: number): string {
  return [...params].sort((a, b) => a.offset - b.offset || (a.bit ?? 0) - (b.bit ?? 0)).map((p) => {
    const group = p.group.replace(/([A-Z0-9]+)/g, ' $1').toLowerCase();
    const names = p.options?.map((o, i) => `${i} ${typeof o === 'string' ? o : o.label}`).join(', ');
    return `- ${hex(base + p.offset)}${p.bit === undefined ? '' : ` bit ${p.bit}`}: ${p.label} (${group})${names ? `: ${names}` : ''}${NOTES[p.label] ? `: ${NOTES[p.label]}` : ''}`;
  }).join('\n');
}

export const AMIGA_HYBRID_DOC = `# Amiga Hybrid pattern commands (.hyb)

Up to four commands per cell. In set_cell and set_cells: effTyp = command, eff = first parameter byte, eff2 = second parameter
byte. Extra commands: effTyp3 with eff3 and eff4, effTyp5 with eff5 and eff6, effTyp7 with eff7 and eff8. effTyp2, effTyp4, effTyp6
and effTyp8 stay 0. Commands 0x03, 0x09, 0x15 and 0x18 work only as the first one. "eff:eff2" is one 16-bit number, eff x 256 + eff2.

Note 1 to 96, 97 is note off. Volume column 0x10 to 0x50 is volume 0 to 64; 0 is no volume.

## Commands

${AMIGA_HYBRID_COMMANDS.map(([n, name, text]) => `- effTyp ${n} (0x${hex(n)}): ${name}. ${text}.`).join('\n')}

There is no command 0x0F. Commands 0x01 to 0x12 have no memory: a parameter of 0 is 0, not the last value. 0x15, 0x16, 0x18 and
0x19 have the memory of ProTracker. Command 0 with a parameter, a number not listed, or a parameter out of the range above is
refused by the player: the cell is not saved and the export names it.

Commands 0x13 to 0x1A do on every tick what effects 1, 2, 3, 4, A, 5, 6 and E6 of ProTracker do. The pitch commands count in
ProTracker periods and know notes 37 to 72 (C-1 to B-3 of ProTracker). Do not mix them with 0x01 to 0x04 on one note. Bit 2 of the
song flags gives every note the exact pitch of the ProTracker period table, with Fine Tune in steps of 8 for its finetune.

## Codes in the grid and in cell text

The grid and the cell text of the MCP (\`effStr\`) write a cell as ProTracker writes an effect: one character for the command, then
eff2 as two hex digits, or eff and eff2 as four where the command uses both. \`effHelp\` is the same cell in words. effTyp, eff and
eff2 in set_cell stay the numbers above; the code is only how the cell is shown and typed. The table is \`HYBRID_CODE_ROWS\` in
\`src/engine/amigahybrid/amigaHybridCommands.ts\`. A command that does what a ProTracker effect does has that effect's digit.
Pattern loop is written E6x. A command number the format does not have is written \`?\`.

- \`U\` Slide Up (0x01): four digits
- \`L\` Slide Down (0x02): four digits
- \`G\` Slide to Note (0x03): four digits
- \`H\` Vibrato (0x04): four digits
- \`0\` Arpeggio (0x05): four digits
- \`V\` Volume Slide (0x06): four digits
- \`8\` Pan (0x07): two digits
- \`K\` Note Cut (0x08): two digits
- \`W\` Note Delay (0x09): two digits
- \`9\` Sample Offset (0x0A): four digits
- \`B\` Jump to Order (0x0B): four digits
- \`D\` Pattern Break (0x0C): two digits
- \`F\` Ticks per Row (0x0D): two digits
- \`T\` Samples per Tick (0x0E): four digits
- \`S\` Set a Knob (0x10): four digits
- \`Z\` Slide a Knob (0x11): four digits
- \`Q\` Acid Note (0x12): two digits
- \`1\` ProTracker Slide Up (0x13): two digits
- \`2\` ProTracker Slide Down (0x14): two digits
- \`3\` ProTracker Slide to Note (0x15): two digits
- \`4\` ProTracker Vibrato (0x16): two digits
- \`A\` ProTracker Volume Slide (0x17): two digits
- \`5\` ProTracker Glide and Volume (0x18): two digits
- \`6\` ProTracker Vibrato and Volume (0x19): two digits
- \`E\` Pattern Loop (0x1A): two digits
- \`O\` Step Sample Start (0x1B): four digits

\`C\` is not a command of the file. Typed in an effect column with two digits (00 to 40), it empties that effect column and sets the
volume of the row, as ProTracker's Cxx. The volume column shows it: C00 as 10, C40 as 50.

The grid shows the knob codes S and Z of a track in a knob column of their own, left of the effect columns; the hover help
gives the knob name and the value. That is the look only: in the file and in set_cell a knob command stays in the command place
it has. A code typed in an effect column of a row with a knob code goes to the next free command place of the row. The codes 3, 5,
G and W work only from the first command place: beside a knob code they take that place and the knob code moves to the second.
Another command in the first place keeps them out.

Accent and slide of an acid note are not written in the effect cell: they are the marks A and S of the flag columns (set_cell
flag1 = 1 accent, flag2 = 2 slide), as on a DB303 track, and are saved as command 0x12. The marks take one of the four
commands of the cell, the first free one; a row with more is not saved in full, and the export says so. \`Q\` shows only an acid note without a mark.

## From a ProTracker module

\`amiga-hybrid-wasm/src/mod_to_hyb.c\` turns a module of 4 channels and 31 samples into a song file. Notes, instrument numbers, orders and
sample bytes stay; the commands become: 0xy 0x05, 1xx 0x13, 2xx 0x14, 3xx 0x15, 4xy 0x16, 5xy 0x18, 6xy 0x19, 9xx 0x0A, Axy 0x17, Bxx 0x0B,
Cxx the volume column, Dxx 0x0C, E6x 0x1A, ECx 0x08, EDx 0x09, Fxx 0x0D or from 0x20 up 0x0E. 7xy, 8xx, and every other Exy that does
something are left out. Every cell that will not sound as in ProTracker is in the report of the converter (\`MOD_REPORT_TEXTS\` in
\`src/lib/import/formats/amigaHybridWasm.ts\`), and the export dialog shows it.

## Parameter numbers of commands 0x10 and 0x11

00 to 2F change the instrument parameters of the track, until the next instrument number in that track loads them again. They
do nothing before the track has an instrument. 80 and up change the effects of the whole song. Other numbers do nothing.
A byte with bits holds several switches: write all of them at once.

### Sample instrument

${numbers(HYBRID_PARAMS[0], 0)}

### Synth instrument

${numbers(HYBRID_PARAMS[1], 0)}

### Acid instrument

${numbers(HYBRID_PARAMS[2], 0)}

### Song effects

${numbers(HYBRID_SONG_PARAMS.filter((p) => p.block === 0 && !p.toggle), 0x80)}
`;
