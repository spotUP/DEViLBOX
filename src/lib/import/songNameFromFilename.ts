/**
 * Song-name fallback from a file name. Amiga modules are named either way round:
 * `song.mod` (suffix) or `med.sadman` (prefix). A known format prefix is dropped,
 * otherwise the last suffix is.
 */
import { FORMAT_REGISTRY } from './formatRegistryData';
import { firstSegment, getBasename } from './formatFilenameMatcher';
import { UADE_EXTENSIONS } from './uadeExtensions';

function isFormatPrefix(head: string): boolean {
  if (UADE_EXTENSIONS.has(head)) return true;
  return FORMAT_REGISTRY.some(fmt =>
    fmt.prefixes?.includes(`${head}.`) || (fmt.matchMode !== 'prefix' && fmt.extRegex?.test(`.${head}`)));
}

export function songNameFromFilename(filename: string): string {
  const base = getBasename(filename);
  const head = firstSegment(base);
  if (head && base.length > head.length + 1 && isFormatPrefix(head.toLowerCase())) {
    return base.slice(head.length + 1);
  }
  return base.replace(/\.[^.]+$/, '');
}
