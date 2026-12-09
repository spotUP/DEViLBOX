/**
 * ID3v2.4 tag and WAV chunk bytes written from the song metadata.
 */
import { describe, it, expect } from 'vitest';
import { buildId3v24, tagWavBytes } from '../audioTags';

const meta = {
  name: 'Tune', author: 'Artist', description: 'Comment',
  info: {
    album: 'Album', genre: 'Chiptune', bpm: '125', license: 'CC0', lyrics: 'Words', website: 'https://x.org',
    cover: { mime: 'image/png', base64: btoa('PNGDATA') },
  },
};
const ascii = (b: Uint8Array) => Array.from(b, (c) => String.fromCharCode(c)).join('');
const synchsafe = (b: Uint8Array, o: number) => (b[o] << 21) | (b[o + 1] << 14) | (b[o + 2] << 7) | b[o + 3];

function frames(tag: Uint8Array): Map<string, Uint8Array> {
  const out = new Map<string, Uint8Array>();
  const end = 10 + synchsafe(tag, 6);
  for (let o = 10; o + 10 <= end && tag[o] !== 0;) {
    const id = ascii(tag.subarray(o, o + 4)), size = synchsafe(tag, o + 4);
    out.set(id === 'TXXX' ? `TXXX:${ascii(tag.subarray(o + 11, o + 10 + size)).split('\0')[0]}` : id, tag.subarray(o + 10, o + 10 + size));
    o += 10 + size;
  }
  return out;
}
const text = (f: Uint8Array | undefined) => new TextDecoder().decode(f!.subarray(1));

describe('buildId3v24', () => {
  const tag = buildId3v24(meta);
  const f = frames(tag);

  it('writes an ID3v2.4 header whose synchsafe size covers the frames', () => {
    expect(ascii(tag.subarray(0, 3))).toBe('ID3');
    expect([tag[3], tag[4]]).toEqual([4, 0]);
    expect(10 + synchsafe(tag, 6)).toBe(tag.length);
  });

  it('writes UTF-8 text frames, TXXX for fields with no standard frame, and the cover', () => {
    expect(f.get('TIT2')![0]).toBe(3);
    expect(text(f.get('TIT2'))).toBe('Tune');
    expect(text(f.get('TPE1'))).toBe('Artist');
    expect(text(f.get('TALB'))).toBe('Album');
    expect(text(f.get('TCON'))).toBe('Chiptune');
    expect(text(f.get('TBPM'))).toBe('125');
    expect(f.has('COMM') && f.has('USLT') && f.has('WXXX')).toBe(true);
    expect(f.has('TXXX:LICENSE')).toBe(true);
    const apic = ascii(f.get('APIC')!);
    expect(apic).toContain('image/png\0\x03');
    expect(apic.endsWith('PNGDATA')).toBe(true);
  });

  it('leaves out placeholder title and artist', () => {
    const g = frames(buildId3v24({ name: 'Untitled', author: 'Unknown', description: '' }));
    expect(g.has('TIT2') || g.has('TPE1')).toBe(false);
  });
});

describe('tagWavBytes', () => {
  it('appends LIST INFO and an "id3 " chunk and fixes the RIFF size', () => {
    const wav = new Uint8Array(44);
    wav.set([0x52, 0x49, 0x46, 0x46], 0);
    new DataView(wav.buffer).setUint32(4, 36, true);
    wav.set([0x57, 0x41, 0x56, 0x45], 8);
    const out = tagWavBytes(wav, meta);
    expect(new DataView(out.buffer).getUint32(4, true)).toBe(out.length - 8);
    const s = ascii(out);
    expect(s.indexOf('INFO')).toBe(s.indexOf('LIST') + 8);
    expect(s).toContain('INAM');
    const id3 = s.indexOf('id3 ');
    expect(id3).toBeGreaterThan(44);
    const size = new DataView(out.buffer).getUint32(id3 + 4, true);
    expect(ascii(out.subarray(id3 + 8, id3 + 11))).toBe('ID3');
    expect(id3 + 8 + size + (size & 1)).toBe(out.length);
  });
});

describe('FLAC and OGG Vorbis comments', () => {
  const pcm = () => { const l = new Float32Array(44100); for (let i = 0; i < l.length; i++) l[i] = 0.3 * Math.sin(i / 10); return [l, l.slice()]; };
  const big = { ...meta, info: { ...meta.info, cover: { mime: 'image/jpeg', base64: btoa('J'.repeat(70000)) } } };

  it('FLAC gets a VORBIS_COMMENT and a PICTURE block and still decodes', async () => {
    const { encodeFlac } = await import('../audioEncoders');
    const { tagFlacBytes } = await import('../audioTags');
    const out = tagFlacBytes(await encodeFlac(pcm(), 44100, 16), big);
    const s = ascii(out);
    expect(s).toContain('TITLE=Tune');
    expect(s).toContain('GENRE=Chiptune');
    expect(s).toContain('image/jpeg');
    const { FLACDecoder } = await import('@wasm-audio-decoders/flac');
    const d = new FLACDecoder(); await d.ready;
    const decoded = await d.decodeFile(out); d.free();
    expect(decoded.channelData[0].length).toBe(44100);
  });

  it('OGG gets the comments and METADATA_BLOCK_PICTURE, pages keep valid CRCs and audio', async () => {
    const { encodeOgg } = await import('../audioEncoders');
    const { tagOggBytes } = await import('../audioTags');
    const raw = await encodeOgg(pcm(), 44100, 3);
    const out = tagOggBytes(raw, big);
    const s = ascii(out);
    expect(s).toContain('ARTIST=Artist');
    expect(s).toContain('LICENSE=CC0');
    expect(s).toContain('METADATA_BLOCK_PICTURE=');
    expect(out.length).toBeGreaterThan(raw.length + 90000);
    // ogg-vorbis decoder cannot instantiate under node 24: check pages instead.
    const walk = (b: Uint8Array) => {
      const pages: { seq: number; crcOk: boolean; body: Uint8Array }[] = [];
      for (let o = 0; o < b.length;) {
        expect(ascii(b.subarray(o, o + 4))).toBe('OggS');
        const n = b[o + 26];
        const len = 27 + n + b.subarray(o + 27, o + 27 + n).reduce((a, x) => a + x, 0);
        const page = b.slice(o, o + len), dv = new DataView(page.buffer);
        const crc = dv.getUint32(22, true);
        dv.setUint32(22, 0, true);
        let c = 0;
        for (const byte of page) {
          c ^= byte << 24;
          for (let k = 0; k < 8; k++) c = c & 0x80000000 ? (c << 1) ^ 0x04c11db7 : c << 1;
          c >>>= 0;
        }
        pages.push({ seq: dv.getUint32(18, true), crcOk: c === crc, body: page.subarray(27 + n) });
        o += len;
      }
      return pages;
    };
    const before = walk(raw), after = walk(out);
    expect(after.every((p) => p.crcOk)).toBe(true);
    expect(after.map((p) => p.seq)).toEqual(after.map((_, i) => i));
    // Audio pages are unchanged: the last page carries the same body.
    const audio = (ps: typeof before) => ps.slice(-1).map((p) => ascii(p.body));
    expect(audio(after)).toEqual(audio(before));
  });
});
