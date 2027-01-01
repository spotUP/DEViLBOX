/**
 * The pattern columns of a TFMX song are the Amiga's Paula voices and are named "Voice N" (owner, 2027-01-01); the
 * importer named them "Track N" before schema 42, which in TFMX means a track of the arrangement. Only the importer's own
 * name of that very column is replaced: any other name was typed.
 */
import type { Pattern } from '@/types/tracker';

/** Mutates its argument. Patterns of other formats (MusicMaker, MED ... also name tracks "Track N") stay. */
export function migrateTFMXVoiceNames(patterns: Pattern[]): void {
  for (const pattern of patterns) {
    if (pattern.importMetadata?.sourceFormat !== 'TFMX') continue;
    pattern.channels.forEach((channel, i) => {
      if (channel.name === `Track ${i + 1}`) channel.name = `Voice ${i + 1}`;
    });
  }
}
