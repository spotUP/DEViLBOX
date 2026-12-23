// @vitest-environment node
/**
 * Owner 2026-12-23, obj0640-1.org: "pass but i cant play the instrument". The song had one instrument for 16 tracks, its
 * cells named wave numbers no instrument had, and ToneEngine had no voice for OrganyaSynth or PiyoPiyoSynth. A key now
 * plays the track's sound on the real replayer: WholeSongKeyboardSynth -> the key engine -> the real worklet.
 */
import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { startWorklet, stereoOutputs, songBuffer, ROOT, type WorkletProc } from './workletHarness';
import { parseOrganyaFile } from '../../lib/import/formats/OrganyaParser';
import { parsePiyoPiyoFile } from '../../lib/import/formats/PiyoPiyoParser';
import { applyOrganyaGridEdits, decodeOrganyaModule } from '../../lib/import/formats/organyaGrid';
import { registerFormatStore } from '../../stores/storeAccess';
import { hasWholeSongKeyboard, WholeSongKeyboardSynth } from '../wholeSongKeyboard/WholeSongKeyboardSynth';
import type { TrackerSong } from '../TrackerReplayer';

const ORGS = ['obj0640-1.org', 'cave_story_-_42_-_xxxx.org'].map((f) => `public/data/songs/organya/${f}`);
const PMD = 'public/data/songs/studio-pixel---piyopiyo/obj0176-1.pmd';
const DRUMS = ['bass1', 'bass2', 'snare', 'hat1', 'hat2', 'cymbal'];

const context = {
  currentTime: 0, sampleRate: 48000,
  createGain: () => ({ gain: { value: 1 }, connect: () => {}, disconnect: () => {} }),
};
vi.mock('@/utils/audio-context', async (orig) => ({
  ...(await orig<typeof import('@/utils/audio-context')>()), getDevilboxAudioContext: () => context,
}));
vi.mock('@engine/wasm/WASMSingletonBase', async (orig) => {
  const real = await orig<typeof import('@engine/wasm/WASMSingletonBase')>();
  class Base extends real.WASMSingletonBase {
    protected createNode(): void {}
    protected getLoaderConfig() { return { dir: '', workletFile: '', wasmFile: '', jsFile: '' }; }
    protected async initialize(): Promise<void> { this.createNode(); }
  }
  return { ...real, WASMSingletonBase: Base, loadWASMAssets: async () => {} };
});

type Rig = Awaited<ReturnType<typeof startWorklet>>;
const soundbank = () => songBuffer('public/organya/wave100.wdb');
const drums = () => Object.fromEntries(DRUMS.map((n) => [n, songBuffer(`public/piyopiyo/drums/${n}.bin`)]));

async function startPiyoPiyo(): Promise<Rig> {
  let Processor!: new () => WorkletProc;
  const posted: Rig['posted'] = [];
  const scope: Record<string, unknown> = {
    AudioWorkletProcessor: class { port = { postMessage: (m: Rig['posted'][number]) => posted.push(m), onmessage: null }; },
    registerProcessor: (_n: string, cls: new () => WorkletProc) => { Processor = cls; }, sampleRate: 48000,
  };
  new Function(...Object.keys(scope), readFileSync(resolve(ROOT, 'public/piyopiyo/PiyoPiyo.worklet.js'), 'utf8'))(...Object.values(scope));
  const proc = new Processor();
  const send = (m: unknown) => proc.handleMessage!(m);
  await send({ type: 'init', sampleRate: 48000, drums: drums() });
  return { proc, send, posted };
}
async function startOrganya(): Promise<Rig> {
  const rig = await startWorklet('organya', 'Organya');
  await rig.send({ type: 'loadSoundbank', soundbankData: soundbank() });
  return rig;
}

/** The key engine's node: its messages go to the real worklet. */
let key: Rig;
let sent: Promise<void> = Promise.resolve();
class FakeNode {
  private name: string;
  constructor(_ctx: unknown, name: string) { this.name = name; }
  port = {
    onmessage: null as ((e: { data: unknown }) => void) | null,
    postMessage: (m: { type: string }) => {
      sent = sent.then(async () => {
        if (m.type !== 'init') return key.send(m);
        key = this.name === 'organya-processor' ? await startWorklet('organya', 'Organya') : await startPiyoPiyo();
        this.port.onmessage?.({ data: { type: 'ready' } });
      });
    },
  };
  connect() {}
  disconnect() {}
}
/** Every message a key or release sends has reached the worklet. */
const landed = async () => { for (let i = 0; i < 20; i++) { await new Promise((r) => setTimeout(r, 0)); await sent; } };

function render(proc: WorkletProc, blocks: number): Float32Array {
  const all = new Float32Array(blocks * 128);
  for (let b = 0; b < blocks; b++) {
    const out = stereoOutputs(1);
    proc.process([], out);
    for (let i = 0; i < 128; i++) all[b * 128 + i] = (out[0][0][i] + out[0][1][i]) / 2;
  }
  return all;
}
const rms = (x: Float32Array) => Math.sqrt(x.reduce((a, v) => a + v * v, 0) / x.length);
const maxDiff = (a: Float32Array, b: Float32Array) => a.reduce((m, v, i) => Math.max(m, Math.abs(v - b[i])), 0);
const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
/** XM note 58 = A4 (midi 69). */
const keyName = (xm: number) => `${NAMES[(xm + 11) % 12]}${Math.floor((xm + 11) / 12) - 1}`;

/** The song file with every event of the other tracks gone and event `i` of track `t` alone, moved to the start. */
function songEventAlone(bytes: Uint8Array, t: number, i: number): { file: ArrayBuffer; vol: number; pan: number; length: number } {
  const m = decodeOrganyaModule(bytes)!;
  const at = (k: number) => m.start[t] + (3 + k) * m.count[t] + i; // k: 1 pitch, 2 length, 3 volume, 4 pan
  const out = new Uint8Array(18 + 96 + 8);
  out.set(bytes.subarray(0, 18 + 96));
  for (let k = 0; k < 16; k++) { out[18 + k * 6 + 4] = k === t ? 1 : 0; out[18 + k * 6 + 5] = 0; }
  out.set([1, 2, 3, 4].map((k) => bytes[at(k)]), 18 + 96 + 4);
  return { file: out.buffer, vol: bytes[at(3)], pan: bytes[at(4)], length: bytes[at(2)] };
}

describe('keys on the instruments of Organya songs', { timeout: 120_000 }, () => {
  const songs: Array<{ bytes: Uint8Array; song: TrackerSong }> = [];
  let open: TrackerSong;
  beforeAll(async () => {
    vi.stubGlobal('AudioWorkletNode', FakeNode);
    vi.stubGlobal('fetch', async (url: string) => {
      const b = songBuffer(`public/${String(url).replace(/^\//, '')}`);
      return { ok: true, arrayBuffer: async () => b };
    });
    // Neither song in the corpus uses the drum tracks: type one note on each, as an edit does, to have drum cells to compare with.
    const cell = (t: number) => ({ note: 45 + t, instrument: 0, volume: 0x10 + 40, effTyp: 0, eff: 0, effTyp2: 8, eff2: 6 * 21 });
    const plain = new Uint8Array(songBuffer(ORGS[0])), first = decodeOrganyaModule(plain)!.firstChannel;
    const drummed = applyOrganyaGridEdits(plain, [8, 9, 10, 11, 12, 13, 14, 15].map((t) => ({ pattern: 0, row: 0, channel: first[t], cell: cell(t) })));
    expect(drummed.length).toBe(plain.length + 64);
    for (const f of ORGS) songs.push({ bytes: new Uint8Array(songBuffer(f)), song: await parseOrganyaFile(songBuffer(f), f.split('/').pop()!) });
    songs.push({ bytes: drummed, song: await parseOrganyaFile(drummed.slice().buffer, 'drummed.org') });
    registerFormatStore({ getState: () => ({ organyaFileData: open.organyaFileData, piyoPiyoFileData: open.piyoPiyoFileData }) });
  });
  beforeEach(() => { open = songs[0].song; });

  it('every cell names an instrument the song has, one per track, without a name', () => {
    for (const { song, bytes } of songs) {
      const m = decodeOrganyaModule(bytes)!;
      expect(song.instruments.map((i) => [i.id, i.name])).toEqual(Array.from({ length: 16 }, (_, t) => [t + 1, '']));
      m.place.forEach((ps, t) => ps.forEach((p) => {
        expect(song.patterns[p.pattern].channels[p.channel].rows[p.row].instrument).toBe(t + 1);
      }));
    }
  });

  it('a note typed with the wave number an older save used is still written', () => {
    const { bytes } = songs[0];
    const m = decodeOrganyaModule(bytes)!;
    const used = new Set(m.place.flat().map((q) => `${q.pattern}:${q.row}:${q.channel}`));
    let row = 1;
    while (used.has(`0:${row}:0`)) row++;
    for (const instrument of [1, bytes[20] + 1]) {
      const cell = { note: 40, instrument, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };
      expect(applyOrganyaGridEdits(bytes, [{ pattern: 0, row, channel: 0, cell }]).length).toBe(bytes.length + 8);
    }
  });

  it('a key makes the very sound the same cell makes in the song, and the playing song goes on unchanged', async () => {
    expect(hasWholeSongKeyboard('OrganyaSynth')).toBe(true);
    const synth = new WholeSongKeyboardSynth('OrganyaSynth');
    const cellRig = await startOrganya();
    let melody = 0, drum = 0;
    for (const { bytes, song } of songs) {
      open = song;
      const alone = await startOrganya(), playing = await startOrganya();
      for (const r of [alone, playing]) await r.send({ type: 'loadModule', moduleData: song.organyaFileData });
      const m = decodeOrganyaModule(bytes)!;
      for (let t = 0; t < 16; t++) {
        const i = Array.from({ length: m.count[t] }, (_, k) => k).find((k) => {
          const e = songEventAlone(bytes, t, k);
          return bytes[m.start[t] + 4 * m.count[t] + k] <= 95 && e.vol !== 255 && e.pan !== 255 && (t >= 8 || e.length * m.wait >= 30);
        });
        if (i === undefined) continue;
        const p = m.place[t][i];
        const cell = song.patterns[p.pattern].channels[p.channel].rows[p.row];
        const e = songEventAlone(bytes, t, i);
        await cellRig.send({ type: 'loadModule', moduleData: e.file });
        synth.set('instrumentIndex', cell.instrument - 1);
        synth.triggerAttack(keyName(cell.note), 0, 1);
        await landed();
        const inSong = render(cellRig.proc, 10), byKey = render(key.proc, 10);
        const label = `${song.name} track ${t} note ${cell.note}`;
        expect(rms(byKey), label).toBeGreaterThan(1e-3);
        // Volume and pan are the cell's own in the song, the format's defaults on a key: the shape must be the same.
        const dot = inSong.reduce((a, v, k) => a + v * byKey[k], 0);
        expect(dot / (rms(inSong) * rms(byKey) * inSong.length), label).toBeGreaterThan(0.9999);
        expect(maxDiff(render(alone.proc, 20), render(playing.proc, 20)), label).toBe(0);
        synth.triggerRelease(keyName(cell.note), 0);
        await landed();
        if (t < 8) { melody++; expect(rms(render(key.proc, 10)), `${label} after the release`).toBe(0); } else drum++;
      }
    }
    expect(melody).toBeGreaterThan(4);
    expect(drum).toBe(8);
    synth.dispose();
  });

  it('A4 is 440 Hz, a held key keeps sounding, a soft key is softer, and a drum rings on after its release', async () => {
    const { bytes } = songs[0];
    const flat = bytes.slice(); // track 0 at wave 0, no finetune, held notes
    flat.set([0xe8, 0x03, 0, 0], 18);
    open = await parseOrganyaFile(flat.buffer, 'x.org');
    const synth = new WholeSongKeyboardSynth('OrganyaSynth');
    synth.set('instrumentIndex', 0);
    synth.triggerAttack('A4', 0, 1);
    await landed();
    const x = render(key.proc, 750); // 2 s
    const power = (hz: number) => {
      let re = 0, im = 0;
      x.forEach((v, i) => { re += v * Math.cos((2 * Math.PI * hz * i) / 48000); im += v * Math.sin((2 * Math.PI * hz * i) / 48000); });
      return re * re + im * im;
    };
    const best = Array.from({ length: 121 }, (_, i) => 380 + i).reduce((a, hz) => (power(hz) > power(a) ? hz : a));
    expect(Math.abs(1200 * Math.log2(best / 440))).toBeLessThan(15);
    expect(rms(x.subarray(48000))).toBeGreaterThan(0.9 * rms(x.subarray(0, 48000)));
    synth.triggerAttack('A4', 0, 0.25);
    await landed();
    expect(rms(render(key.proc, 100))).toBeLessThan(0.8 * rms(x.subarray(0, 12800)));

    synth.set('instrumentIndex', 8);
    synth.triggerAttack('C4', 0, 1); synth.triggerRelease('C4', 0);
    await landed();
    expect(rms(render(key.proc, 10))).toBeGreaterThan(1e-3);

    // A melody key let go at once does not start late.
    synth.set('instrumentIndex', 0);
    synth.triggerAttack('A4', 0, 1); synth.triggerRelease('A4', 0);
    await landed();
    expect(rms(render(key.proc, 10))).toBe(0);
    synth.dispose();
  });

  it('PiyoPiyo keys make the sound of the same cell in the song and ring out', async () => {
    expect(hasWholeSongKeyboard('PiyoPiyoSynth')).toBe(true);
    const bytes = new Uint8Array(songBuffer(PMD));
    open = await parsePiyoPiyoFile(songBuffer(PMD), 'obj0176-1.pmd');
    const synth = new WholeSongKeyboardSynth('PiyoPiyoSynth');
    const cellRig = await startPiyoPiyo();
    const records = new DataView(bytes.buffer).getUint32(20, true);
    const rows = open.patterns.flatMap((p) => Array.from({ length: p.length }, (_, r) => p.channels.map((c) => c.rows[r])));
    const seen = new Set<number>();
    rows.slice(0, records).forEach((cells) => cells.forEach((c) => { if (c.note && c.note <= 96) seen.add(c.instrument * 1000 + c.note); }));
    expect(new Set([...seen].map((s) => Math.floor(s / 1000))).size).toBeGreaterThan(2);
    for (const s of seen) {
      const track = Math.floor(s / 1000) - 1, note = s % 1000;
      // The song from the first record where this track strikes only this note, every other track muted.
      const r = rows.slice(0, records).findIndex((cells) => {
        const own = cells.filter((c) => c.instrument === track + 1 && c.note);
        return own.length === 1 && own[0].note === note;
      });
      if (r < 0) continue;
      await cellRig.send({ type: 'loadModule', moduleData: songBuffer(PMD) });
      await cellRig.send({ type: 'setMuteMask', mask: 1 << track });
      (cellRig.proc as unknown as { cursor: number }).cursor = r;
      synth.set('instrumentIndex', track);
      synth.triggerAttack(keyName(note), 0, 1); synth.triggerRelease(keyName(note), 0);
      await landed();
      const waitMs = new DataView(bytes.buffer).getUint32(8, true);
      const blocks = Math.min(30, Math.floor((waitMs * 48) / 128));
      // Left and right are averaged and the song's pan is per event: compare the shape.
      const inSong = render(cellRig.proc, blocks), byKey = render(key.proc, blocks);
      expect(rms(byKey), `track ${track} note ${note}`).toBeGreaterThan(1e-4);
      const dot = inSong.reduce((a, v, k) => a + v * byKey[k], 0);
      expect(dot / (rms(inSong) * rms(byKey) * inSong.length), `track ${track} note ${note}`).toBeGreaterThan(0.9999);
    }
    synth.dispose();
  });
});
