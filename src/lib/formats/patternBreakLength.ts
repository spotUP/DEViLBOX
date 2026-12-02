/**
 * Formats that store every pattern as 64 rows end a shorter one with a pattern break (effect D, row 0) on its last
 * row; that is how their replayers play a short pattern. The exporter writes the break, the parser reads it back
 * as the pattern's length, so a pattern the user shortens survives export + reload.
 */
import type { TrackerSong } from '@engine/TrackerReplayer';
import type { Pattern, TrackerCell } from '@/types';

const ROWS = 64;
const BREAK = 0x0d;

const isBreak = (c: TrackerCell | undefined) => c?.effTyp === BREAK || c?.effTyp2 === BREAK;
const isEmpty = (c: TrackerCell | undefined) =>
  !c || (!c.note && !c.instrument && !c.volume && !c.effTyp && !c.eff && !c.effTyp2 && !c.eff2);

/** Export side: the song with a pattern break on the last row of every pattern shorter than 64 rows. */
export function withPatternBreaks(song: TrackerSong, warnings: string[]): TrackerSong {
  const patterns = song.patterns.map((pat, p) => {
    const last = pat.length - 1;
    if (pat.length >= ROWS || last < 0 || pat.channels.some((ch) => isBreak(ch.rows[last]))) return pat;
    const ch = pat.channels.findIndex((c) => !c.rows[last]?.effTyp);
    if (ch < 0) {
      warnings.push(`Pattern ${p}: no free effect slot on row ${last} for the pattern break; it plays 64 rows.`);
      return pat;
    }
    const channels = pat.channels.map((c, i) => i !== ch ? c : {
      ...c,
      rows: c.rows.map((cell, r) => r === last ? { ...cell, effTyp: BREAK, eff: 0 } : cell),
    });
    return { ...pat, channels };
  });
  return { ...song, patterns };
}

/**
 * Import side: a 64-row pattern whose first pattern break has only empty rows after it is as long as the rows up to
 * the break. Songs with a break into a later row (D with a row) stay at 64 rows, so every break target exists.
 */
export function trimAtPatternBreaks(patterns: Pattern[]): void {
  if (patterns.some((p) => p.channels.some((ch) => ch.rows.some((c) => (c.effTyp === BREAK && c.eff) || (c.effTyp2 === BREAK && c.eff2))))) return;
  for (const pat of patterns) {
    if (pat.length !== ROWS) continue;
    let end = -1;
    for (let r = 0; r < ROWS - 1 && end < 0; r++) if (pat.channels.some((ch) => isBreak(ch.rows[r]))) end = r + 1;
    if (end < 0) continue;
    if (!pat.channels.every((ch) => ch.rows.slice(end).every(isEmpty))) continue;
    pat.length = end;
    for (const ch of pat.channels) ch.rows = ch.rows.slice(0, end);
  }
}

/** Every pattern shorter than 64 rows padded with empty rows, for exporters that patch the loaded module's 64-row cells. */
export function padTo64Rows(patterns: readonly Pattern[]): Pattern[] {
  return patterns.map((pat) => pat.length >= ROWS ? pat : {
    ...pat,
    length: ROWS,
    channels: pat.channels.map((ch) => ({
      ...ch,
      rows: Array.from({ length: ROWS }, (_, r) => ch.rows[r] ?? { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 }),
    })),
  });
}
