/** MusicLine export writes the loaded .ml back byte for byte; a note edit changes only its PART bytes. */
import { useFormatStore } from '@/stores/useFormatStore';
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseMusicLineFile } from '@/lib/import/formats/MusicLineParser';
import { exportMusicLineFile } from '../MusicLineExporter';

const FILES = ['public/data/songs/musicline-editor/harmonic disorder.ml', 'public/data/songs/musicline-editor/drax.ml'];

function diffOffsets(a: Uint8Array, b: Uint8Array): number[] {
  const d: number[] = [];
  for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) d.push(i);
  return d;
}

describe.each(FILES)('MusicLine export %s', (path) => {
  const raw = new Uint8Array(readFileSync(path));

  it('unedited export is byte-exact', () => {
    const out = exportMusicLineFile(parseMusicLineFile(raw.slice(0))!);
    expect(out.length).toBe(raw.length);
    expect(diffOffsets(out, raw)).toEqual([]);
  });

  it('one note edit changes only its own PART and reloads as the edit', () => {
    const song = parseMusicLineFile(raw.slice(0))!;
    const lay = song.uadeVariableLayout!;
    let p = 0, r = 0;
    outer: for (p = 0; p < song.patterns.length; p++) for (r = 0; r < song.patterns[p].channels[0].rows.length; r++) {
      if (song.patterns[p].channels[0].rows[r].note > 1) break outer;
    }
    if (p === song.patterns.length) throw new Error('no note cell');
    const cell = song.patterns[p].channels[0].rows[r];
    const edited = cell.note - 1;
    cell.note = edited;
    const out = exportMusicLineFile(song);
    const addr = lay.filePatternAddrs[p], size = lay.filePatternSizes[p];
    expect(out.length).toBe(raw.length);
    const diffs = diffOffsets(out, raw);
    expect(diffs.length).toBeGreaterThan(0);
    expect(diffs.every((i) => i >= addr && i < addr + size)).toBe(true);
    expect(parseMusicLineFile(out)!.patterns[p].channels[0].rows[r].note).toBe(edited);
  });

  it('tempo, speed and order edits change only the TUNE chunk and reload', () => {
    const song = parseMusicLineFile(raw.slice(0))!;
    const { tuneStart, tuneEnd } = song.musiclineChunks!;
    const t0 = song.channelTrackTables![0];
    const j = t0.findIndex((v) => !(v & 0x8000));
    const other = t0.find((v) => !(v & 0x8000) && v !== t0[j]) ?? (t0[j] + 1) % song.patterns.length;
    song.initialBPM += 3;
    song.initialSpeed += 1;
    song.channelTrackTables![0] = t0.map((v, k) => (k === j ? other : v));
    const out = exportMusicLineFile(song);
    expect(out.length).toBe(raw.length);
    const diffs = diffOffsets(out, raw);
    expect(diffs.length).toBeGreaterThan(0);
    expect(diffs.every((i) => i >= tuneStart && i < tuneEnd)).toBe(true);
    const back = parseMusicLineFile(out)!;
    expect(back.initialBPM).toBe(song.initialBPM);
    expect(back.initialSpeed).toBe(song.initialSpeed);
    expect(back.channelTrackTables![0][j]).toBe(other);
  });

  it('a position keeps its transpose when its part changes or the table shifts', () => {
    const song = parseMusicLineFile(raw.slice(0))!;
    const tables = song.channelTrackTables!, trs = song.channelTrackTransposes!;
    // Both corpus songs play parts transposed; the table has one transpose per track entry.
    expect(trs.map((t) => t.length)).toEqual(tables.map((t) => t.length));
    const c = trs.findIndex((t) => t.some((v) => v !== 0));
    expect(c).toBeGreaterThanOrEqual(0);
    const j = trs[c].findIndex((v) => v !== 0);
    const want = trs[c][j];
    // change the part at a transposed position
    const other = tables[c].find((v) => !(v & 0x8000) && v !== tables[c][j])!;
    tables[c][j] = other;
    let back = parseMusicLineFile(exportMusicLineFile(song))!;
    expect(back.channelTrackTables![c][j]).toBe(other);
    expect(back.channelTrackTransposes![c][j]).toBe(want);
    // insert an empty position before it, the way the store does (last entry drops off both tables)
    const before = [...trs[c]];
    tables[c].splice(j, 0, 0); tables[c].length -= 1;
    trs[c].splice(j, 0, 0); trs[c].length -= 1;
    back = parseMusicLineFile(exportMusicLineFile(song))!;
    const n = back.channelTrackTransposes![c].length;
    expect(back.channelTrackTransposes![c][j]).toBe(0);
    expect(back.channelTrackTransposes![c].slice(j + 1, n - 1)).toEqual(before.slice(j, n - 2));
    // a typed transpose is written
    trs[c][j] = -3;
    expect(parseMusicLineFile(exportMusicLineFile(song))!.channelTrackTransposes![c][j]).toBe(-3);
  });

  it('instrument volume and loop edits change only that INST and reload', () => {
    const song = parseMusicLineFile(raw.slice(0))!;
    const i = song.instruments.findIndex((x) => !x.metadata?.mlSynthConfig && (x.sample?.loopEnd ?? 0) > 8);
    if (i < 0) throw new Error('no raw sample instrument with a loop end');
    const inst = song.instruments[i];
    const base = inst.uadeChipRam!.instrBase!;
    const vol = getVol(inst) === 64 ? 40 : 64;
    inst.metadata!.modPlayback!.defaultVolume = vol;
    inst.sample!.loop = true;
    inst.sample!.loopStart = 4;
    const out = exportMusicLineFile(song);
    const diffs = diffOffsets(out, raw);
    expect(out.length).toBe(raw.length);
    expect(diffs.length).toBeGreaterThan(0);
    expect(diffs.every((k) => k >= base && k < base + 206)).toBe(true);
    const back = parseMusicLineFile(out)!.instruments[i];
    expect(getVol(back)).toBe(vol);
    expect(back.sample!.loopStart).toBe(4);
  });

  it('sample PCM edit rewrites only its SMPL chunk and the INST length, and reloads', () => {
    const song = parseMusicLineFile(raw.slice(0))!;
    const ch = song.musiclineChunks!;
    const i = song.instruments.findIndex((x) => !x.metadata?.mlSynthConfig && pcmOf(x).length > 64);
    if (i < 0) throw new Error('no raw sample instrument');
    const inst = song.instruments[i];
    const pcm = pcmOf(inst).slice(0, 64);
    pcm[10] ^= 0x55;
    inst.sample!.audioBuffer = wavOf(pcm);
    inst.sample!.url = '';
    const smpl = ch.smpl[ch.instSmpl[i] - 1];
    const base = inst.uadeChipRam!.instrBase!;
    const out = exportMusicLineFile(song);
    // bytes before the SMPL chunk header only differ inside the INST chunk
    const before = diffOffsets(out.subarray(0, smpl.start - 4), raw.subarray(0, smpl.start - 4));
    expect(before.every((k) => k >= base && k < base + 206)).toBe(true);
    const tail = raw.length - smpl.end;
    expect(diffOffsets(out.subarray(out.length - tail), raw.subarray(raw.length - tail))).toEqual([]);
    const back = parseMusicLineFile(out)!;
    // the importer pads short samples to a minimum WAV length, so compare the stored prefix
    expect(Array.from(pcmOf(back.instruments[i]).subarray(0, pcm.length))).toEqual(Array.from(pcm));
    const bc = back.musiclineChunks!;
    const ov = new DataView(out.buffer, out.byteOffset);
    const bs = bc.smpl[bc.instSmpl[i] - 1];
    expect(ov.getUint32(bs.start)).toBe(pcm.length); // rawDataSize
    expect(ov.getUint16(bs.start + 6 + 38)).toBe(pcm.length >> 1); // smplLength words
    const ib = back.instruments[i].uadeChipRam!.instrBase!;
    expect(ov.getUint16(ib + 38)).toBe(pcm.length >> 1);
    expect(ov.getUint16(ib + 54) + ov.getUint16(ib + 56)).toBeLessThanOrEqual(pcm.length >> 1); // loop inside the sample
    expect(back.instruments.length).toBe(song.instruments.length);
  });
});

describe('MusicLine channels the play mode never plays', () => {
  const raw = new Uint8Array(readFileSync(FILES[0]));
  const tuneOf = (b: Uint8Array) => Buffer.from(b).indexOf('TUNE') + 8;
  const chnl = (b: Uint8Array) => {
    const t = tuneOf(b), v = new DataView(b.buffer, b.byteOffset), n = b[t + 39];
    const out: number[][] = [];
    let p = t + 40 + n * 4;
    for (let c = 0; c < n; c++) { const len = v.getUint32(t + 40 + c * 4); out.push(Array.from(b.subarray(p, p + len))); p += len; }
    return { playMode: b[t + 38], vol: [b[t + 36], b[t + 37]], n, out };
  };

  it('whole-file rebuild keeps play mode, master volume, header count and hidden channel bytes', () => {
    const song = parseMusicLineFile(raw.slice(0))!;
    expect(song.numChannels).toBe(4);
    song.instruments.pop(); // instrument count change forces the rebuild path
    const src = chnl(raw), out = chnl(exportMusicLineFile(song));
    expect(src.out.slice(4).some((d) => d.length > 0)).toBe(true); // channels 5-8 carry data
    expect([out.playMode, out.vol, out.n]).toEqual([src.playMode, src.vol, src.n]);
    expect(out.out.slice(4)).toEqual(src.out.slice(4));
    // played channels rebuild to their source bytes too: commands (END/JUMP/WAIT) stay commands, never part 0
    expect(song.channelTrackTables!.slice(0, 4).some((t) => t.some((e) => e & 0x8000))).toBe(true);
    expect(out.out.slice(0, 4)).toEqual(src.out.slice(0, 4));
    // the rebuild writes each position's transpose (bits 4:0 of byte 1, 0x10 = none), not 0x10 everywhere
    song.channelTrackTables!.slice(0, 4).forEach((t, c) => t.forEach((e, j) => {
      if (!(e & 0x8000)) expect((out.out[c][2 * j + 1] & 0x1F) - 0x10).toBe(song.channelTrackTransposes![c][j]);
    }));
    expect(song.channelTrackTransposes!.slice(0, 4).some((t) => t.some((x) => x !== 0))).toBe(true);
  });

  it('the store transpose action writes the typed value, keeps the range and skips commands', () => {
    const song = parseMusicLineFile(raw.slice(0))!;
    useFormatStore.setState({ channelTrackTables: song.channelTrackTables!, channelTrackTransposes: null });
    const st = useFormatStore.getState();
    const [a, z] = song.channelTrackTables![0].flatMap((e, k) => (e & 0x8000 ? [] : [k]));
    const cmd = song.channelTrackTables![0].findIndex((e) => e & 0x8000);
    st.setMusicLineTrackTranspose(0, a, -16);
    st.setMusicLineTrackTranspose(0, z, 15);
    st.setMusicLineTrackTranspose(0, z, 16); // out of range: ignored
    if (cmd >= 0) st.setMusicLineTrackTranspose(0, cmd, 5);
    const trs = useFormatStore.getState().channelTrackTransposes!;
    expect(trs.map((t) => t.length)).toEqual(song.channelTrackTables!.map((t) => t.length));
    expect([trs[0][a], trs[0][z]]).toEqual([-16, 15]);
    if (cmd >= 0) expect(trs[0][cmd]).toBe(0);
    const back = parseMusicLineFile(exportMusicLineFile({ ...song, channelTrackTransposes: trs.map((t) => [...t]) }))!;
    expect([back.channelTrackTransposes![0][a], back.channelTrackTransposes![0][z]]).toEqual([-16, 15]);
    useFormatStore.setState({ channelTrackTables: null, channelTrackTransposes: null });
  });
});

function getVol(x: { metadata?: { modPlayback?: { defaultVolume?: number } } }): number | undefined {
  return x.metadata?.modPlayback?.defaultVolume;
}

/** s8 PCM from the 16-bit WAV the parser stores (same rule as the exporter). */
function pcmOf(x: { sample?: { audioBuffer?: ArrayBuffer; url?: string } }): Uint8Array {
  let buf = x.sample?.audioBuffer;
  if (!(buf instanceof ArrayBuffer) && x.sample?.url?.startsWith('data:')) {
    buf = Uint8Array.from(atob(x.sample.url.split(',')[1]), (c) => c.charCodeAt(0)).buffer;
  }
  if (!(buf instanceof ArrayBuffer) || buf.byteLength <= 44) return new Uint8Array(0);
  const v = new DataView(buf);
  const out = new Uint8Array((buf.byteLength - 44) >> 1);
  for (let k = 0; k < out.length; k++) out[k] = (v.getInt16(44 + k * 2, true) >> 8) & 0xFF;
  return out;
}

function wavOf(pcm: Uint8Array): ArrayBuffer {
  const buf = new ArrayBuffer(44 + pcm.length * 2);
  const v = new DataView(buf);
  pcm.forEach((b, k) => v.setInt16(44 + k * 2, ((b << 24) >> 24) * 256, true));
  return buf;
}
