/**
 * SFZ bundle: one .sfz plus the files it needs, packed into one blob so the user SoundFont store (content hash, decision
 * D1) keeps it like an .sf2. Layout: u32 little-endian header length, JSON header { sfz, files: [{ path, len }] },
 * then the file bytes in header order. Paths are relative to the drop or folder root, so `../Samples/x.wav` in the
 * .sfz resolves once Sfizz writes every file under one directory.
 */

export interface SfzBundleFile {
  path: string;
  data: Uint8Array;
}

export interface SfzBundle {
  /** Path of the .sfz among files. */
  sfz: string;
  files: SfzBundleFile[];
}

const AUDIO = /\.(wav|flac|ogg|mp3|aiff?)$/i;

const pathOf = (f: File): string => (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;

const baseName = (p: string): string => p.slice(p.lastIndexOf('/') + 1);

/**
 * The .sfz and the companions it names: #include headers named in the .sfz, and audio files named in the .sfz or
 * those headers, so a folder of many programs does not copy every sample
 * into each one.
 * shortcut: a sample named only through #define variables is missed; parse the opcodes in Sfizz if that shows up.
 */
export async function packSfzBundle(sfzFile: File, companions: File[]): Promise<{ bytes: Uint8Array; files: number; missing: boolean }> {
  const decoder = new TextDecoder();
  const sfzBytes = new Uint8Array(await sfzFile.arrayBuffer());
  const sfzText = decoder.decode(sfzBytes).toLowerCase();
  const named = (f: File, text: string) => text.includes(baseName(f.name).toLowerCase());
  // #include headers the .sfz names (one level); big non-audio files (docs, pictures) are never sfz text
  const texts = companions.filter((f) => !AUDIO.test(f.name) && f.size < 256 * 1024 && named(f, sfzText));
  const textBytes = await Promise.all(texts.map(async (f) => new Uint8Array(await f.arrayBuffer())));
  const allText = [sfzText, ...textBytes.map((b) => decoder.decode(b).toLowerCase())].join('\n');
  const samples = companions.filter((f) => AUDIO.test(f.name) && named(f, allText));
  const files: SfzBundleFile[] = [
    { path: pathOf(sfzFile), data: sfzBytes },
    ...texts.map((f, i) => ({ path: pathOf(f), data: textBytes[i] })),
    ...(await Promise.all(samples.map(async (f) => ({ path: pathOf(f), data: new Uint8Array(await f.arrayBuffer()) })))),
  ];
  return { bytes: encodeSfzBundle({ sfz: pathOf(sfzFile), files }), files: files.length, missing: /\bsample\s*=/i.test(allText) && samples.length === 0 };
}

export function encodeSfzBundle(bundle: SfzBundle): Uint8Array {
  const header = new TextEncoder().encode(JSON.stringify({ sfz: bundle.sfz, files: bundle.files.map((f) => ({ path: f.path, len: f.data.length })) }));
  const out = new Uint8Array(4 + header.length + bundle.files.reduce((n, f) => n + f.data.length, 0));
  new DataView(out.buffer).setUint32(0, header.length, true);
  out.set(header, 4);
  let at = 4 + header.length;
  for (const f of bundle.files) { out.set(f.data, at); at += f.data.length; }
  return out;
}

export function decodeSfzBundle(bytes: Uint8Array): SfzBundle {
  const headerLen = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0, true);
  const header = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + headerLen))) as { sfz: string; files: Array<{ path: string; len: number }> };
  let at = 4 + headerLen;
  return {
    sfz: header.sfz,
    files: header.files.map(({ path, len }) => {
      const data = bytes.subarray(at, at + len);
      at += len;
      return { path, data };
    }),
  };
}
