/**
 * Song metadata as standard audio tags, so music players show it with no setup.
 *
 * - MP3: an ID3v2.4 tag (UTF-8 text) in front of the frames.
 * - WAV: the same ID3v2.4 tag as an "id3 " chunk (foobar2000, Music, VLC and
 *   Mp3tag read it), plus a LIST/INFO chunk as the fallback for older readers
 *   (INFO has no cover).
 * Fields without a standard frame go into TXXX frames.
 */
import type { ProjectMetadata } from '@typedefs/project';
import type { AudioFormat } from './audioExport';

type Meta = Pick<ProjectMetadata, 'name' | 'author' | 'description' | 'info'>;

const utf8 = new TextEncoder();
const ENC_UTF8 = 3;

function clean(v: string | undefined): string {
  const t = v?.trim() ?? '';
  return t === 'Unknown' || t === 'Untitled' ? '' : t;
}

function latin1(s: string): Uint8Array {
  return Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

function synchsafe(n: number): Uint8Array {
  return Uint8Array.of((n >> 21) & 0x7f, (n >> 14) & 0x7f, (n >> 7) & 0x7f, n & 0x7f);
}

function frame(id: string, body: Uint8Array): Uint8Array {
  return concat([latin1(id), synchsafe(body.length), Uint8Array.of(0, 0), body]);
}

const Z = Uint8Array.of(0);
const text = (id: string, v: string) => frame(id, concat([Uint8Array.of(ENC_UTF8), utf8.encode(v)]));
const txxx = (desc: string, v: string) => frame('TXXX', concat([Uint8Array.of(ENC_UTF8), utf8.encode(desc), Z, utf8.encode(v)]));
/** COMM and USLT: encoding, 3-letter language, empty description, text. */
const langText = (id: string, lang: string, v: string) =>
  frame(id, concat([Uint8Array.of(ENC_UTF8), latin1(lang), Z, utf8.encode(v)]));

function language(meta: Meta): string {
  const l = clean(meta.info?.language).toLowerCase();
  return /^[a-z]{3}$/.test(l) ? l : 'eng';
}

function base64Bytes(b64: string): Uint8Array {
  const bin = atob(b64);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

/** "m:ss" or "h:mm:ss" as milliseconds (ID3 TLEN), or undefined when it does not parse. */
export function durationMs(d: string | undefined): string | undefined {
  const parts = d?.trim().split(':') ?? [];
  if (parts.length < 2 || parts.some((x) => !/^\d+(\.\d+)?$/.test(x))) return undefined;
  return String(Math.round(parts.reduce((s, x) => s * 60 + Number(x), 0) * 1000));
}

/** The ID3v2.4 tag for the song, or an empty array when the song has nothing to tag. */
export function buildId3v24(meta: Meta): Uint8Array {
  const i = meta.info ?? {};
  const frames: Uint8Array[] = [];
  const add = (id: string, v: string | undefined) => { const t = clean(v); if (t) frames.push(text(id, t)); };
  add('TIT2', meta.name);
  add('TPE1', meta.author);
  add('TPE2', i.albumArtist);
  add('TALB', i.album);
  add('TDRC', i.releaseDate);
  add('TCON', i.genre);
  add('TCOM', i.composer);
  add('TCOP', i.copyright);
  add('TPUB', i.label);
  add('TRCK', i.trackNumber);
  add('TBPM', i.bpm);
  add('TLEN', durationMs(i.duration));
  add('TMED', i.sourceFormat);
  add('TKEY', i.musicalKey);
  add('TLAN', i.language);
  const extra: Array<[string, string | undefined]> = [
    ['ARRANGER', i.arranger], ['GROUP', i.group], ['LICENSE', i.license], ['CONTACT', i.contact],
    ['GREETINGS', i.greetings], ['PLATFORM', i.platform], ['TAGS', i.tags],
  ];
  for (const [desc, v] of extra) { const t = clean(v); if (t) frames.push(txxx(desc, t)); }
  const lang = language(meta);
  const comment = clean(meta.description);
  if (comment) frames.push(langText('COMM', lang, comment));
  const lyrics = clean(i.lyrics);
  if (lyrics) frames.push(langText('USLT', lang, lyrics));
  const site = clean(i.website);
  if (site) frames.push(frame('WXXX', concat([Uint8Array.of(ENC_UTF8), Z, latin1(site)])));
  if (i.cover?.base64) {
    // Picture type 3 = front cover.
    frames.push(frame('APIC', concat([Uint8Array.of(ENC_UTF8), latin1(i.cover.mime), Z, Uint8Array.of(3), Z, base64Bytes(i.cover.base64)])));
  }
  if (frames.length === 0) return new Uint8Array(0);
  frames.push(text('TSSE', 'DEViLBOX'));
  const body = concat(frames);
  return concat([latin1('ID3'), Uint8Array.of(4, 0, 0), synchsafe(body.length), body]);
}

function riffChunk(id: string, data: Uint8Array): Uint8Array {
  const head = new Uint8Array(8);
  head.set(latin1(id));
  new DataView(head.buffer).setUint32(4, data.length, true);
  return concat(data.length % 2 ? [head, data, Z] : [head, data]);
}

/** LIST/INFO chunk (fallback for readers without ID3), or empty when nothing to write. */
export function buildWavInfoList(meta: Meta): Uint8Array {
  const i = meta.info ?? {};
  const fields: Array<[string, string | undefined]> = [
    ['INAM', meta.name], ['IART', meta.author], ['IPRD', i.album], ['ICRD', i.releaseDate],
    ['IGNR', i.genre], ['ICMT', meta.description], ['ICOP', i.copyright], ['ITRK', i.trackNumber],
  ];
  const subs = fields.flatMap(([id, v]) => { const t = clean(v); return t ? [riffChunk(id, concat([utf8.encode(t), Z]))] : []; });
  if (subs.length === 0) return new Uint8Array(0);
  subs.push(riffChunk('ISFT', concat([utf8.encode('DEViLBOX'), Z])));
  return riffChunk('LIST', concat([latin1('INFO'), ...subs]));
}

/** A WAV file with the tag chunks appended and the RIFF size fixed up. */
export function tagWavBytes(wav: Uint8Array, meta: Meta): Uint8Array {
  const id3 = buildId3v24(meta);
  if (id3.length === 0) return wav;
  const out = concat([wav, buildWavInfoList(meta), riffChunk('id3 ', id3)]);
  new DataView(out.buffer).setUint32(4, out.length - 8, true);
  return out;
}

// ---------------------------------------------------------------------------
// FLAC / OGG Vorbis: Vorbis comments + FLAC picture structure
// ---------------------------------------------------------------------------

/** Vorbis comment fields (FIELD=value), the names players read. */
export function vorbisFields(meta: Meta): [string, string][] {
  const i = meta.info ?? {};
  const pairs: [string, string | undefined][] = [
    ['TITLE', meta.name], ['ARTIST', meta.author], ['ALBUM', i.album], ['ALBUMARTIST', i.albumArtist],
    ['DATE', i.releaseDate], ['GENRE', i.genre], ['COMPOSER', i.composer], ['ARRANGER', i.arranger],
    ['COPYRIGHT', i.copyright], ['LICENSE', i.license], ['ORGANIZATION', i.label], ['TRACKNUMBER', i.trackNumber],
    ['BPM', i.bpm], ['SOURCEMEDIA', i.sourceFormat], ['KEY', i.musicalKey], ['LANGUAGE', i.language], ['COMMENT', meta.description],
    ['DESCRIPTION', meta.description], ['LYRICS', i.lyrics], ['CONTACT', i.contact], ['WEBSITE', i.website],
    ['GROUP', i.group], ['GREETINGS', i.greetings], ['PLATFORM', i.platform], ['TAGS', i.tags],
    ['ENCODER', 'DEViLBOX'],
  ];
  return pairs.map(([k, v]) => [k, clean(v)] as [string, string]).filter(([, v]) => v !== '');
}

const le32 = (n: number) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n, true); return b; };
const be32 = (n: number) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n, false); return b; };

/** FLAC METADATA_BLOCK_PICTURE body (front cover), also the OGG METADATA_BLOCK_PICTURE payload. */
function flacPicture(meta: Meta): Uint8Array | null {
  const c = meta.info?.cover;
  if (!c?.base64) return null;
  const data = base64Bytes(c.base64), mime = latin1(c.mime);
  return concat([be32(3), be32(mime.length), mime, be32(0), be32(0), be32(0), be32(0), be32(0), be32(data.length), data]);
}

function vorbisCommentBody(fields: [string, string][]): Uint8Array {
  const vendor = utf8.encode('DEViLBOX');
  const items = fields.map(([k, v]) => utf8.encode(`${k}=${v}`));
  return concat([le32(vendor.length), vendor, le32(items.length), ...items.flatMap((it) => [le32(it.length), it])]);
}

function bytesToBase64(b: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** FLAC with our VORBIS_COMMENT and PICTURE blocks in place of any the encoder wrote. */
export function tagFlacBytes(flac: Uint8Array, meta: Meta): Uint8Array {
  if (ascii4(flac, 0) !== 'fLaC') return flac;
  const kept: Uint8Array[] = [];
  let o = 4, last = false;
  while (!last && o + 4 <= flac.length) {
    last = (flac[o] & 0x80) !== 0;
    const type = flac[o] & 0x7f, len = (flac[o + 1] << 16) | (flac[o + 2] << 8) | flac[o + 3];
    if (type !== 4 && type !== 6) kept.push(flac.slice(o, o + 4 + len));
    o += 4 + len;
  }
  const block = (type: number, body: Uint8Array) =>
    concat([Uint8Array.of(type, (body.length >> 16) & 0xff, (body.length >> 8) & 0xff, body.length & 0xff), body]);
  const pic = flacPicture(meta);
  const blocks = [...kept, block(4, vorbisCommentBody(vorbisFields(meta))), ...(pic ? [block(6, pic)] : [])];
  blocks.forEach((b, i) => { b[0] = (b[0] & 0x7f) | (i === blocks.length - 1 ? 0x80 : 0); });
  return concat([flac.subarray(0, 4), ...blocks, flac.subarray(o)]);
}

function ascii4(b: Uint8Array, o: number): string {
  return String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);
}

const OGG_CRC = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let r = i << 24;
    for (let k = 0; k < 8; k++) r = r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1;
    t[i] = r >>> 0;
  }
  return t;
})();

function oggCrc(page: Uint8Array): number {
  let crc = 0;
  for (const byte of page) crc = ((crc << 8) ^ OGG_CRC[((crc >>> 24) ^ byte) & 0xff]) >>> 0;
  return crc;
}

function oggPage(serial: number, seq: number, headerType: number, granule: Uint8Array, lacing: number[], body: Uint8Array): Uint8Array {
  const h = new Uint8Array(27 + lacing.length);
  h.set(latin1('OggS'), 0);
  h[5] = headerType;
  h.set(granule, 6);
  const dv = new DataView(h.buffer);
  dv.setUint32(14, serial, true);
  dv.setUint32(18, seq, true);
  h[26] = lacing.length;
  h.set(lacing, 27);
  const page = concat([h, body]);
  new DataView(page.buffer).setUint32(22, oggCrc(page), true);
  return page;
}

/**
 * OGG Vorbis with our comment header (and the cover as METADATA_BLOCK_PICTURE):
 * the comment and setup packets are re-paged, later pages renumbered with fresh CRCs.
 */
export function tagOggBytes(ogg: Uint8Array, meta: Meta): Uint8Array {
  interface Page { off: number; len: number; lacing: Uint8Array; body: number }
  const pages: Page[] = [];
  for (let o = 0; o + 27 <= ogg.length && ascii4(ogg, o) === 'OggS';) {
    const n = ogg[o + 26], lacing = ogg.subarray(o + 27, o + 27 + n);
    const len = 27 + n + lacing.reduce((a, x) => a + x, 0);
    pages.push({ off: o, len, lacing, body: o + 27 + n });
    o += len;
  }
  if (pages.length < 2) return ogg;
  // Collect the comment and setup packets (pages 1..k).
  const packets: Uint8Array[] = [];
  let cur: Uint8Array[] = [], k = 1;
  for (; k < pages.length && packets.length < 2; k++) {
    const p = pages[k];
    let d = p.body;
    p.lacing.forEach((l, idx) => {
      cur.push(ogg.subarray(d, d + l)); d += l;
      if (l < 255) {
        packets.push(concat(cur)); cur = [];
        // shortcut: audio data sharing the last header page is not handled; such files stay untagged (libvorbis flushes headers on their own pages).
        if (packets.length === 2 && idx !== p.lacing.length - 1) packets.push(new Uint8Array(0));
      }
    });
  }
  if (packets.length !== 2 || packets[0][0] !== 3) return ogg;
  const dv = new DataView(ogg.buffer, ogg.byteOffset);
  const serial = dv.getUint32(pages[0].off + 14, true);
  const fields = vorbisFields(meta);
  const pic = flacPicture(meta);
  if (pic) fields.push(['METADATA_BLOCK_PICTURE', bytesToBase64(pic)]);
  const comment = concat([Uint8Array.of(3), latin1('vorbis'), vorbisCommentBody(fields), Uint8Array.of(1)]);

  const segs: { len: number; data: Uint8Array; start: boolean }[] = [];
  for (const pkt of [comment, packets[1]]) {
    for (let i = 0; ; i += 255) {
      const len = Math.min(255, pkt.length - i);
      segs.push({ len, data: pkt.subarray(i, i + len), start: i === 0 });
      if (len < 255) break;
    }
  }
  const out: Uint8Array[] = [ogg.subarray(0, pages[0].len)];
  let seq = 1;
  const zero = new Uint8Array(8);
  for (let i = 0; i < segs.length; i += 255) {
    const chunk = segs.slice(i, i + 255);
    out.push(oggPage(serial, seq++, chunk[0].start ? 0 : 1, zero, chunk.map((s) => s.len), concat(chunk.map((s) => s.data))));
  }
  for (let j = k; j < pages.length; j++) {
    const p = ogg.slice(pages[j].off, pages[j].off + pages[j].len);
    const pdv = new DataView(p.buffer);
    pdv.setUint32(18, seq++, true);
    pdv.setUint32(22, 0, true);
    pdv.setUint32(22, oggCrc(p), true);
    out.push(p);
  }
  return concat(out);
}

/** Tags an encoded export: MP3 (ID3v2.4), WAV (LIST INFO + "id3 "), FLAC and OGG (Vorbis comments + cover). */
export async function tagAudioBlob(blob: Blob, format: AudioFormat, meta: Meta): Promise<Blob> {
  if (format === 'mp3') {
    const id3 = buildId3v24(meta);
    return id3.length ? new Blob([id3 as BlobPart, blob], { type: blob.type }) : blob;
  }
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const tagged = format === 'wav' ? tagWavBytes(bytes, meta)
    : format === 'flac' ? tagFlacBytes(bytes, meta)
    : tagOggBytes(bytes, meta);
  return new Blob([tagged as BlobPart], { type: blob.type });
}
