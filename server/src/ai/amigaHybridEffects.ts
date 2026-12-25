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
];

const hex = (n: number): string => n.toString(16).toUpperCase().padStart(2, '0');

interface Row { offset: number; label: string; group: string; bit?: number; options?: ReadonlyArray<string | { label: string }> }
function numbers(params: readonly Row[], base: number): string {
  return [...params].sort((a, b) => a.offset - b.offset || (a.bit ?? 0) - (b.bit ?? 0)).map((p) => {
    const group = p.group.replace(/([A-Z0-9]+)/g, ' $1').toLowerCase();
    const names = p.options?.map((o, i) => `${i} ${typeof o === 'string' ? o : o.label}`).join(', ');
    return `- ${hex(base + p.offset)}${p.bit === undefined ? '' : ` bit ${p.bit}`}: ${p.label} (${group})${names ? `: ${names}` : ''}`;
  }).join('\n');
}

export const AMIGA_HYBRID_DOC = `# Amiga Hybrid pattern commands (.hyb)

One command per cell. In set_cell and set_cells: effTyp = command, eff = first parameter byte, eff2 = second parameter byte.
effTyp2 stays 0: there is no second effect column. "eff:eff2" is one 16-bit number, eff x 256 + eff2.

Note 1 to 96, 97 is note off. Volume column 0x10 to 0x50 is volume 0 to 64; 0 is no volume.

## Commands

${AMIGA_HYBRID_COMMANDS.map(([n, name, text]) => `- effTyp ${n} (0x${hex(n)}): ${name}. ${text}.`).join('\n')}

There is no command 0x0F. No command has a memory: a parameter of 0 is 0, not the last value. Command 0 with a parameter, a
number not listed, or a parameter out of the range above is refused by the player: the cell is not saved and the export names it.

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
