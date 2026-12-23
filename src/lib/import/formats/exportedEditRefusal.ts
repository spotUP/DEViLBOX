/**
 * exportedEditRefusal.ts - per-cell refusal for the formats whose grid edits are only checked by their exporter
 * (Riff Raff, Howie Davies, Sound Programming Language, Beathoven, Paul Summers, Mark Cooksey, Sean Connolly, Mark II, PMD, Ashley Hogg, SCUMM, Jason Page, Paul Robotham). The exporter's own apply function is run on the
 * grid as it would be after the edit; a "not written" warning for that cell is the refusal. No second copy of the
 * encoding rules lives here.
 */
import type { Pattern } from '@/types';
import { applyAshleyHoggGridEdits } from './AshleyHoggOldGrid';
import { applyDesireGridEdits } from './desireGrid';
import { applyRiffRaffGridEdits } from './riffRaffEdits';
import { applyHowieDaviesGridEdits } from './howieDaviesEdits';
import { applyMusicMakerGridEdits } from '@lib/export/MusicMakerExporter';
import { applySplGridEdits } from './soundProgrammingLanguageEdits';
import { applyBeathovenGridEdits } from './beathovenEdits';
import { applyJasonPageGridEdits } from './jasonPageGrid';
import { applyMarkCookseyGridEdits } from './markCookseyGrid';
import { applyMarkIIGridEdits } from './markIIEdits';
import { applyMikeDaviesGridEdits } from './MikeDaviesGrid';
import { applyPRGridEdits } from './paulRobothamGrid';
import { applyPaulSummersGridEdits } from './paulSummersGrid';
import { applyPmdGridEdits } from './PMDGrid';
import { applyScummGridEdits } from './SCUMMGrid';
import { applySeanConnollyGridEdits } from './SeanConnollyGrid';
import { applyStrcGridEdits } from './strcGrid';
import { applyThePlayer40GridEdits } from './thePlayer40Codec';

type Apply = (original: Uint8Array, patterns: readonly Pattern[], subsong: number) => { warnings: string[] };

const APPLY: Record<string, Apply> = {
  ayStructured: applyStrcGridEdits,
  ashleyHogg: applyAshleyHoggGridEdits,
  desire: applyDesireGridEdits,
  riffRaff: applyRiffRaffGridEdits,
  howieDavies: applyHowieDaviesGridEdits,
  soundProgrammingLanguage: applySplGridEdits,
  beathoven: applyBeathovenGridEdits,
  thePlayer40: applyThePlayer40GridEdits,
  paulRobotham: applyPRGridEdits,
  paulSummers: applyPaulSummersGridEdits,
  markCooksey: applyMarkCookseyGridEdits,
  scumm: applyScummGridEdits,
  seanConnolly: applySeanConnollyGridEdits,
  markII: applyMarkIIGridEdits,
  mikeDavies: applyMikeDaviesGridEdits,
  pmd: applyPmdGridEdits,
  jasonPage: applyJasonPageGridEdits,
  musicMaker: applyMusicMakerGridEdits,
};

// One export per grid state: a bulk edit checks every changed cell against the same patterns array.
let cache: { patterns: readonly Pattern[]; original: ArrayBuffer; warnings: string[] } | null = null;

/** Why the edit of this cell in `patterns` is not written by the format's exporter, or null (also for other formats). */
export function exportedEditRefusal(
  formatId: string | undefined, original: ArrayBuffer | null, patterns: readonly Pattern[],
  pattern: number, channel: number, row: number, subsong = 0,
): string | null {
  const apply = formatId ? APPLY[formatId] : undefined;
  if (!apply || !original) return null;
  if (cache?.patterns !== patterns || cache.original !== original) cache = { patterns, original, warnings: apply(new Uint8Array(original), patterns, subsong).warnings };
  // Every one of these exporters names a cell as `voice N, pattern P, row R:` (their `where`).
  const tag = ` voice ${channel + 1}, pattern ${pattern}, row ${row}: `;
  const hit = cache.warnings.find((w) => w.includes(tag) && /not written\.?$/.test(w));
  if (!hit) return null;
  // The reason alone: the store's notice adds "the edit was not written".
  return hit.slice(hit.indexOf(tag) + tag.length).replace(/;\s*(?:the|this|that|it)\b[^;]*not written\.?$/, '');
}
