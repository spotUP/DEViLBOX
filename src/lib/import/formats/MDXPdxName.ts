/**
 * The PDX file an MDX header names, read from the header's first bytes only (title up to 0D 0A 1A, then the name
 * up to 00, as MDXmini mdxfile.c reads it), '.pdx' added when the name has no extension. '' when the song names none
 * or the bytes end before the name does. Kept apart from MDXParser so the companion resolver can use it without
 * pulling in the parser.
 */
export function mdxPdxNameFromHead(buf: Uint8Array): string {
  let pos = -1;
  for (let i = 0; i + 2 < buf.length; i++) {
    if (buf[i] === 0x0D && buf[i + 1] === 0x0A && buf[i + 2] === 0x1A) { pos = i + 3; break; }
  }
  if (pos < 0) return '';
  let name = '';
  while (pos < buf.length && buf[pos] !== 0x00) name += String.fromCharCode(buf[pos++]);
  if (pos >= buf.length) return '';
  name = name.trim();
  return name && !/\.[^./\\]+$/.test(name) ? `${name}.pdx` : name;
}
