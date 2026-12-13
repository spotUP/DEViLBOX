/**
 * DirkBialluchExporter.ts - save an edited Dirk Bialluch song ("tpu.<name>").
 *
 * Starts from the loaded file and rewrites only the events whose grid cells differ from what the parser shows
 * (DirkBialluchParser.ts readDirkBialluch), so an unedited song saves byte-exact.
 *
 * - Note, program or volume changed on a note: the event's bytes change in place.
 * - Note cleared: a note with a wait becomes a wait of the same length; a plain note becomes the no-op event $B2.
 * - Note typed on the first row of a wait event ($80): that event becomes a note with the same wait, in place.
 * - Note typed on a later row of an event that waits: the wait is cut there and a new note-with-wait event takes
 *   the rest. That inserts 3 bytes, so the pattern table, the loop and jump targets the song reaches, and the
 *   word alignment of the tags that follow are fixed up.
 *
 * - Note typed on a row where the voice idles (its pattern ran out before the step ended): a wait for the idle rows
 *   before it and a note-with-wait event go in front of the idle event, with the same fix-ups.
 *
 * Not stored (a warning says so): effect columns, a volume on a note with a wait (it always plays at 64), a note
 * on a row no event owns (loop and jump rows, and rows whose events the player reads again every turn).
 */
import type { TrackerSong } from '@/engine/TrackerReplayer';
import {
  readDirkBialluch, dbPatternAddress, DB_EVENT_BYTES, DB_MAX_NOTE_CODE, DB_NOTE_BASE, DB_VOICES, DB_VOLUME_BASE,
} from '@/lib/import/formats/DirkBialluchParser';

const MAX_PATTERN_BYTES = 255; // a voice's pattern position is one byte

export async function exportDirkBialluch(song: TrackerSong): Promise<{ data: Uint8Array; filename: string; warnings: string[] }> {
  if (!song.uadeEditableFileData || song.uadeVariableLayout?.formatId !== 'dirkBialluch') {
    throw new Error('Not a Dirk Bialluch song loaded for editing');
  }
  const src = new Uint8Array(song.uadeEditableFileData);
  const m = readDirkBialluch(src);
  if (!m) throw new Error('Loaded file is not a Dirk Bialluch song');
  const l = m.layout;
  const warnings: string[] = [];
  const work = src.slice();
  const patch = new Map<number, number[]>();
  /** Event offset -> row of its wait -> [note code, program] typed there. */
  const splits = new Map<number, Map<number, [number, number]>>();
  /** Idle event offset -> idle row -> [note code, program] typed there. */
  const idles = new Map<number, Map<number, [number, number]>>();
  let effects = false;

  const setPatch = (at: number, bytes: number[], where: string): void => {
    const prev = patch.get(at);
    if (prev && prev.some((x, i) => x !== bytes[i])) warnings.push(`${where}: the same event shows in another cell with a different edit; kept the first`);
    else patch.set(at, bytes);
  };

  m.steps.forEach((step, pi) => {
    for (let r = 0; r < step.rows; r++) {
      for (let v = 0; v < DB_VOICES; v++) {
        const cell = song.patterns[pi]?.channels[v]?.rows[r];
        if (!cell) continue;
        if (cell.effTyp || cell.eff || cell.effTyp2 || cell.eff2) effects = true;
        const shown = step.cells[r][v];
        if (cell.note === shown.note && cell.instrument === shown.instrument && cell.volume === shown.volume) continue;
        const where = `Step ${pi} row ${r} channel ${v + 1}`;
        const ref = step.refs[r][v];
        const code = cell.note - DB_NOTE_BASE;
        if (cell.note !== 0 && (code < 1 || code > DB_MAX_NOTE_CODE)) { warnings.push(`${where}: note is outside C-1..B-4; not stored`); continue; }
        if (cell.instrument >= l.programCount) { warnings.push(`${where}: program ${cell.instrument} does not exist; not stored`); continue; }
        if (!ref) { warnings.push(`${where}: no event owns this row; edit not stored`); continue; }
        if (ref.kind === 'note') {
          const hasWait = src[ref.at] >= 0x41;
          if (cell.note === 0) setPatch(ref.at, hasWait ? [0x80, 0, src[ref.at + 1]] : [0xb2, 0, 0], where);
          else if (hasWait) {
            if (cell.volume !== 0) warnings.push(`${where}: a note with a wait always plays at volume 64; volume not stored`);
            setPatch(ref.at, [0x40 + code, src[ref.at + 1], cell.instrument], where);
          } else {
            let level = src[ref.at + 1];
            if (cell.volume !== shown.volume) {
              if (cell.volume >= DB_VOLUME_BASE && cell.volume <= DB_VOLUME_BASE + 64) level = cell.volume - DB_VOLUME_BASE;
              else warnings.push(`${where}: volume is not 0..64; not stored`);
            }
            setPatch(ref.at, [code, level, cell.instrument], where);
          }
          continue;
        }
        if (cell.note === 0) { warnings.push(`${where}: program or volume without a note; not stored`); continue; }
        if (cell.volume !== 0) warnings.push(`${where}: a typed note plays at volume 64; volume not stored`);
        const program = cell.instrument || ref.program || 1;
        if (ref.kind === 'hold' && ref.k === 0) {
          if (src[ref.at] === 0x80) setPatch(ref.at, [0x40 + code, src[ref.at + 2], program], where);
          else warnings.push(`${where}: this row holds a volume or signal event; note not stored`);
          continue;
        }
        if (ref.k > 255) { warnings.push(`${where}: too far into an idle voice; note not stored`); continue; }
        const typed = ref.kind === 'idle' ? idles : splits;
        const rows = typed.get(ref.at) ?? new Map<number, [number, number]>();
        const prev = rows.get(ref.k);
        if (prev && (prev[0] !== code || prev[1] !== program)) warnings.push(`${where}: the same row shows in another cell with a different note; kept the first`);
        else rows.set(ref.k, [code, program]);
        typed.set(ref.at, rows);
      }
    }
  });
  if (effects) warnings.push('Effect columns are not stored in Dirk Bialluch songs');
  for (const [at, bytes] of patch) work.set(bytes, at);

  // cut waits: the event keeps the rows before the first typed note, each new note takes the rows up to the next
  /** `before`: the bytes belong to the event at `at`, so a pattern start or jump target there stays in front of them. */
  const inserts: Array<{ at: number; bytes: number[]; before?: boolean }> = [];
  const cut = work.slice();
  for (const [at, rows] of splits) {
    const waitAt = at + (cut[at] === 0x80 ? 2 : 1);
    const wait = cut[waitAt];
    const ks = [...rows.keys()].sort((a, b) => a - b);
    cut[waitAt] = ks[0] - 1;
    const bytes: number[] = [];
    ks.forEach((k, i) => { const [code, program] = rows.get(k)!; bytes.push(0x40 + code, (ks[i + 1] ?? wait + 1) - k - 1, program); });
    inserts.push({ at: at + DB_EVENT_BYTES, bytes });
  }
  for (const [at, rows] of idles) {
    const ks = [...rows.keys()].sort((a, b) => a - b);
    const bytes: number[] = ks[0] > 0 ? [0x80, 0, ks[0] - 1] : [];
    ks.forEach((k, i) => { const [code, program] = rows.get(k)!; bytes.push(0x40 + code, (ks[i + 1] ?? k + 1) - k - 1, program); });
    inserts.push({ at, bytes, before: true });
  }
  inserts.sort((a, b) => a.at - b.at); // stable: a cut wait's rest stays in front of the idle rows after it
  const shift = (o: number): number => inserts.reduce((n, ins) => ((ins.before ? ins.at < o : ins.at <= o) ? n + ins.bytes.length : n), o);

  let fits = inserts.length > 0;
  if (fits) {
    for (let i = 0; i < l.patternEntries && fits; i++) {
      const address = dbPatternAddress(src, l, i);
      if (address > l.patternsEnd) continue;
      const offset = shift(address) - l.patternData;
      if (offset > 0xffff) fits = false;
      cut[l.patternTable + i * 2] = offset >> 8;
      cut[l.patternTable + i * 2 + 1] = offset & 0xff;
    }
    for (const [at, base] of m.loops) {
      if (base < 0) { fits = false; break; }
      cut[at + 2] = (shift(base + src[at + 2] * DB_EVENT_BYTES) - shift(base)) / DB_EVENT_BYTES;
    }
    for (const at of m.jumps) {
      const target = dbPatternAddress(src, l, src[at + 2]);
      cut[at + 1] = (shift(target + src[at + 1] * DB_EVENT_BYTES) - shift(target)) / DB_EVENT_BYTES;
    }
    for (const [base, end] of m.extents) if (shift(base + end) - shift(base) > MAX_PATTERN_BYTES) fits = false;
    if (!fits) warnings.push('A typed note needs a new event, and its pattern has no room left (255 bytes) or is shared in a way that cannot move; those notes are not stored');
  }
  if (!fits) return { data: work, filename: fileName(song), warnings };

  const out: number[] = [];
  let from = 0;
  for (const ins of inserts) { out.push(...cut.subarray(from, ins.at), ...ins.bytes); from = ins.at; }
  out.push(...cut.subarray(from, l.patternsEnd));
  if (out.length & 1) out.push(0); // the tags that follow are searched at even offsets
  out.push(...cut.subarray(l.patternsEnd));
  return { data: Uint8Array.from(out), filename: fileName(song), warnings };
}

function fileName(song: TrackerSong): string {
  const name = song.uadeEditableFileName ?? 'tpu.song';
  return name.split('/').pop() ?? name;
}
