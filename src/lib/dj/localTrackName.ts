/**
 * A playlist row or deck names a file the user added from the device as `local:<file name>`: the
 * prefix tells the loaders to take the bytes from the audio cache instead of asking for the file.
 *
 * The prefix is written through these two functions only, so a name that already carries it never
 * gets a second one ("local:local:song.mod" reached a row and a deck, 2026-12-30).
 */
export const LOCAL_PREFIX = 'local:';

/** The file's own name: every leading `local:` taken off. */
export function bareLocalName(name: string): string {
  let bare = name;
  while (bare.startsWith(LOCAL_PREFIX)) bare = bare.slice(LOCAL_PREFIX.length);
  return bare;
}

/** The name with exactly one `local:` in front, whether or not it had one (or several). */
export function localTrackName(name: string): string {
  return LOCAL_PREFIX + bareLocalName(name);
}
