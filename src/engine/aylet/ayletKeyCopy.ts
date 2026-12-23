/**
 * ayletKeyCopy.ts - a song the aylet wasm plays, cut down to one note, for a key on one of its instruments.
 *
 * The song's own tables stay, so the replayer makes the sound. The key sounds as the song first plays the instrument:
 * with that note's ornament or envelope (and, in PT3, its volume and noise), which the instrument does not store.
 */
import type { Pattern, TrackerCell } from '@/types';
import { applyStrcGridEdits, strcSongInfo } from '@/lib/import/formats/strcGrid';
import { ayContainerType, embeddedPt3Module } from '@/lib/import/formats/AYParser';
import { pt3AyBuild, pt3Key, type CreatePt3Edit } from '@/engine/pt3/pt3EditWasm';

const isStrc = (file: Uint8Array) => ayContainerType(file.slice().buffer) === 'STRC';
/** The PT3 module of the file's first song (a .pt3 song plays from such a file too). */
const pt3Module = (file: Uint8Array) => embeddedPt3Module(file, file[17] <= file[16] ? file[17] : 0);

/** False for a tune that is only a program: it stores no instruments a key could play. */
export function hasAyletInstruments(file: Uint8Array): boolean {
  return isStrc(file) || pt3Module(file) !== null;
}

/** The file to load for a key on `sample`; null when the format has no such note or sample. */
export async function ayletKeyCopy(
  file: Uint8Array, patterns: readonly Pattern[], order: readonly number[], sample: number, xmNote: number, create?: CreatePt3Edit,
): Promise<ArrayBuffer | null> {
  if (isStrc(file)) return strcKeyCopy(file, patterns, order, sample, xmNote);
  const at = pt3Module(file);
  const module = at && await pt3Key(file.slice(at.offset, at.offset + at.length), sample, xmNote, create);
  return module && pt3AyBuild(module, create);
}

type Setting = Pick<TrackerCell, 'ornament' | 'effTyp' | 'eff'>;

/** The first note on `sample` that names its ornament or envelope; else the ornament its first note takes over. */
function strcSetting(patterns: readonly Pattern[], order: readonly number[], sample: number): Setting {
  const held = [0, 1, 2].map(() => ({ sample: 0, ornament: 0 }));
  let takenOver: Setting | null = null;
  for (const p of order) for (let row = 0; row < (patterns[p]?.length ?? 0); row++) for (let ch = 0; ch < 3; ch++) {
    const cell = patterns[p].channels[ch]?.rows[row];
    if (!cell) continue;
    if (cell.note === 97) { held[ch].sample = 0; continue; }
    if (cell.instrument) held[ch].sample = cell.instrument;
    const names = (cell.ornament ?? -1) >= 0 || !!cell.effTyp;
    if (names) held[ch].ornament = cell.effTyp ? 0 : cell.ornament!;
    if ((!cell.note && !cell.instrument) || held[ch].sample !== sample) continue;
    if (names) return { ornament: cell.effTyp ? -1 : cell.ornament, effTyp: cell.effTyp, eff: cell.eff };
    takenOver ??= { ornament: held[ch].ornament, effTyp: 0, eff: 0 };
  }
  return takenOver ?? { ornament: 0, effTyp: 0, eff: 0 };
}

function strcKeyCopy(file: Uint8Array, patterns: readonly Pattern[], order: readonly number[], sample: number, xmNote: number): ArrayBuffer | null {
  const info = strcSongInfo(file);
  if (!info?.order.length) return null;
  const empty = { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };
  const key: TrackerCell = { ...empty, note: xmNote, instrument: sample, ...strcSetting(patterns, order, sample) };
  const rows = file[info.speedAt + 1];
  const pattern = {
    length: rows,
    channels: [key, { ...empty, note: 97 }, { ...empty, note: 97 }]
      .map((first) => ({ rows: Array.from({ length: rows }, (_, row) => (row ? empty : first)) })),
  } as unknown as Pattern;
  const only: Pattern[] = [];
  only[info.order[0]] = pattern;
  const { bytes, warnings } = applyStrcGridEdits(file, only);
  if (warnings.length) return null;
  const positions = info.speedAt + 162;
  bytes[info.speedAt] = 255;  // ticks per row: the note holds for minutes
  bytes[positions + 6] = 0;   // the first position's transpose
  bytes[positions + 8] = 0;   // the list ends after its first position
  return bytes.slice().buffer;
}
