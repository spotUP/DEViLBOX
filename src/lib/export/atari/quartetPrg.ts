/**
 * Quartet ST song (.4v / qts.*) -> Atari ST TOS program (.prg) that runs the original Atari Quartet player.
 * Same shape as sndhPrg.ts: a small runner in front of the real 68000 driver, no conversion, no register capture.
 *
 * Layout: header, text = runner (quartetPrgStub.s) + original player text (0x3dd4 bytes) + .4v song (even)
 * + .set sample bank (even), no data/BSS/symbols, then the player's own relocation table with its first
 * offset moved by the runner length. The runner writes the song and set pointers into the player
 * (player +0xc / +0x10) and calls its +0 entry, which installs its Timer C sequencer (200 Hz), Timer A digi
 * and IKBD handlers, plays until Space and restores the machine.
 */
/** Runner, assembled from quartetPrgStub.s with `vasmm68k_mot -m68000 -Fbin`. SETOFF long at 4. */
const STUB_HEX =
  '6000000600000000487a00263f3c00094e415c8f41fa004c43e83dd42149000cd3faffe2214900106100003842674e411b45' +
  '444556694c424f58205175617274657420706c617965720d0a507265737320537061636520746f2073746f702e0d0a00';
const STUB = Uint8Array.from(STUB_HEX.match(/../g) ?? [], (h) => parseInt(h, 16));
const SETOFF_AT = 4;
/** Player text length in the original program header. */
export const QUARTET_TEXT_LEN = 0x3dd4;

/** Null when the original player can play the song, else why not. The player's sequencer runs at a fixed 200 Hz. */
export function quartetPrgRefusal(song: Uint8Array): string | null {
  if (song.length < 18) return 'The Quartet song is too short.';
  const hz = (song[14] << 8) | song[15];
  if (hz !== 0 && hz !== 200) return `This Quartet song is tagged for ${hz} Hz; the original Atari player runs at 200 Hz only.`;
  return null;
}

/** `orig` = the original player program (quartetStReplay.ts), passed in so the dialog's availability check stays out of its 16K. */
export function packQuartetPrg(song: Uint8Array, set: Uint8Array, orig: Uint8Array): Uint8Array {
  const refusal = quartetPrgRefusal(song);
  if (refusal) throw new Error(refusal);
  const songLen = song.length + (song.length & 1);
  const setLen = set.length + (set.length & 1);
  const textLen = STUB.length + QUARTET_TEXT_LEN + songLen + setLen;
  const reloc = orig.subarray(28 + QUARTET_TEXT_LEN);
  const prg = new Uint8Array(28 + textLen + reloc.length);
  const dv = new DataView(prg.buffer);
  dv.setUint16(0, 0x601a);
  dv.setUint32(2, textLen);
  prg.set(STUB, 28);
  dv.setUint32(28 + SETOFF_AT, songLen);
  let at = 28 + STUB.length;
  prg.set(orig.subarray(28, 28 + QUARTET_TEXT_LEN), at);
  at += QUARTET_TEXT_LEN;
  prg.set(song, at);
  prg.set(set, at + songLen);
  const relocAt = 28 + textLen;
  prg.set(reloc, relocAt);
  dv.setUint32(relocAt, dv.getUint32(relocAt) + STUB.length);
  // The player's absolute longs are TEXT-relative; its text now starts after the runner, so each fixed-up long moves too.
  for (const at of relocOffsets(prg.subarray(relocAt))) dv.setUint32(28 + at, dv.getUint32(28 + at) + STUB.length);
  return prg;
}

/** TEXT offsets of a TOS relocation table: first long, then byte deltas (1 = +254 without a fixup, 0 = end). */
export function relocOffsets(table: Uint8Array): number[] {
  let at = new DataView(table.buffer, table.byteOffset).getUint32(0);
  if (!at) return [];
  const out = [at];
  for (let i = 4; i < table.length && table[i]; i++) {
    if (table[i] === 1) { at += 254; continue; }
    at += table[i];
    out.push(at);
  }
  return out;
}

/** The live song is a Quartet ST module with its sample bank. */
export function quartetPrgAvailable(fileName: string | null | undefined, companions: Map<string, ArrayBuffer> | null | undefined): boolean {
  return !!fileName && /\.4v$|^qts\./i.test(fileName.split('/').pop() ?? '') && !!companions && companions.size > 0;
}

/** The loaded Quartet ST song, with the grid's note edits, as an Atari ST program. */
export async function exportQuartetStPrg(): Promise<{ prg: Uint8Array }> {
  const { liveTrackerSong } = await import('@/lib/song/liveSong');
  const { exportQuartet } = await import('@/lib/export/QuartetExporter');
  const { findQuartetSamples } = await import('@/lib/import/formats/QuartetParser');
  const { quartetStReplay } = await import('./quartetStReplay');
  const song = liveTrackerSong();
  const name = (song.uadeEditableFileName ?? '').split('/').pop() ?? '';
  const set = findQuartetSamples(name, song.uadeCompanionFiles);
  if (!set) throw new Error('The Quartet sample bank (SMP.set) is not loaded with this song.');
  const { data } = await exportQuartet(song);
  return { prg: packQuartetPrg(data, set, quartetStReplay()) };
}

/** The live song is a Quartet PSG module (quartetPsgPrg.ts packs it; kept here so the dialog's check loads no grid code). */
export function quartetPsgPrgAvailable(fileName: string | null | undefined): boolean {
  return !!fileName && /\.sqt$|^sqt\./i.test(fileName.split('/').pop() ?? '');
}
