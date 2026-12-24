/** Which song files come from an Amiga tracker or player: their keyboard starts at C-3 (owner, 2026-12-23). */
import { detectFormat } from './formatFilenameMatcher';

/** Listed with the Amiga players in the registry, made on another machine. */
const NOT_AMIGA = new Set(['digitalSymphony', 'graoumfTracker2', 'chuckBiscuits', 'quartet', 'tcbTracker', 'jochenHippelST',
  'robHubbardST', 'uade_rhst', 'uade_agi', 'ams', 'jxs', 'kdm', 'buz', 'monotone', 'sawteeth', 'kt']);
/** Amiga formats the registry lists with the PC trackers. */
const AMIGA_ELSEWHERE = new Set(['mod', 'unic', 'nru', 'stk', 'stp', 'nst']);

/** A file the registry does not know plays through UADE, which plays Amiga music only; except these: the app's own songs, 303 patterns, PC projects, and the Atari ST twin of Special FX. */
const NOT_AMIGA_FILES = /\.(dbx|json|xml|seq|sqs|td3|dbpat|rns|als|umx|bmx|bmw|prg|doda)$/i;

export function isAmigaFile(filename: string): boolean {
  if (NOT_AMIGA_FILES.test(filename)) return false;
  const format = detectFormat(filename);
  if (!format) return true;
  return AMIGA_ELSEWHERE.has(format.key) || ((format.family === 'amiga-native' || format.family === 'uade-only') && !NOT_AMIGA.has(format.key));
}
