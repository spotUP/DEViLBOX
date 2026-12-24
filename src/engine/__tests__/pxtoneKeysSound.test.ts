// @vitest-environment node
/**
 * 2026-12-24, obj1263-1.ptcop: every key on every instrument was silent, PxtoneSynth had no note route. A key now plays the
 * instrument through the pxtone library's own voice: WholeSongKeyboardSynth -> PxtoneKeyEngine -> the real worklet and wasm.
 * The cells also named the unit instead of the instrument the unit plays, so in the .pttune the key of a cell's
 * instrument was another sound.
 */
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { startWorklet, stereoOutputs, songBuffer, type WorkletProc } from './workletHarness';
import { parsePxtoneFile } from '../../lib/import/formats/PxtoneParser';
import { registerFormatStore } from '../../stores/storeAccess';
import { hasWholeSongKeyboard, WholeSongKeyboardSynth } from '../wholeSongKeyboard/WholeSongKeyboardSynth';
import type { TrackerSong } from '../TrackerReplayer';

const FILES = ['piston-collage/obj1263-1.ptcop', 'piston-collage-protected/obj0983-1.pttune'].map((f) => `public/data/songs/${f}`);
// EVENTKIND_* (pxtnEvelist.h)
const ON = 1, KEY = 2, VELOCITY = 4, VOICENO = 12, TUNING = 14;
/** 1/250 s: what a release leaves of the note, and what the library fades a smooth voice over. */
const TAIL = 192;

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
  return { ...real, WASMSingletonBase: Base };
});

type Rig = Awaited<ReturnType<typeof startWorklet>>;
/** The key engine's node: its messages go to the real worklet. */
let key: Rig;
let sent: Promise<void> = Promise.resolve();
class FakeNode {
  port = {
    onmessage: null as ((e: { data: unknown }) => void) | null,
    postMessage: (m: { type: string }) => {
      sent = sent.then(async () => {
        if (m.type !== 'init') return key.send(m);
        key = await startWorklet('pxtone', 'Pxtone');
        this.port.onmessage?.({ data: { type: 'ready' } });
      });
    },
  };
  connect() {}
  disconnect() {}
}
/** Every message a key or release sends has reached the worklet. */
const landed = async () => { for (let i = 0; i < 20; i++) { await new Promise((r) => setTimeout(r, 0)); await sent; } };

/** Interleaved stereo. */
function render(proc: WorkletProc, blocks: number): Float32Array {
  const all = new Float32Array(blocks * 256);
  for (let b = 0; b < blocks; b++) {
    const out = stereoOutputs(1);
    proc.process([], out);
    for (let i = 0; i < 128; i++) { all[b * 256 + i * 2] = out[0][0][i]; all[b * 256 + i * 2 + 1] = out[0][1][i]; }
  }
  return all;
}
const peak = (x: Float32Array) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
const maxDiff = (a: Float32Array, b: Float32Array) => a.reduce((m, v, i) => Math.max(m, Math.abs(v - b[i])), 0);
const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
/** XM note 58 = A4 (midi 69). */
const keyName = (xm: number) => `${NAMES[(xm + 11) % 12]}${Math.floor((xm + 11) / 12) - 1}`;

type Ev = [clock: number, unit: number, kind: number, value: number];
const eventsOf = (song: TrackerSong): Ev[] =>
  Array.from({ length: song.pxtoneEvents!.length / 4 }, (_, i) => [...song.pxtoneEvents!.subarray(i * 4, i * 4 + 4)] as Ev);
const inForce = (evs: Ev[], unit: number, kind: number, clock: number, dflt: number) =>
  evs.reduce((v, e) => (e[1] === unit && e[2] === kind && e[0] <= clock ? e[3] : v), dflt);

/** Samples per clock of a song, from the worklet's answer to getEvents. */
async function clockRate(rig: Rig): Promise<number> {
  await rig.send({ type: 'getEvents' });
  const r = rig.posted.filter((p) => p.type === 'events').pop() as unknown as { beatClock: number; beatTempo: number };
  return Math.fround((60 * 48000) / (r.beatTempo * r.beatClock));
}

describe('keys on the instruments of PxTone songs', { timeout: 120_000 }, () => {
  const songs: TrackerSong[] = [];
  let file: ArrayBuffer;
  beforeAll(async () => {
    vi.stubGlobal('AudioWorkletNode', FakeNode);
    vi.stubGlobal('fetch', async (url: string) => {
      const b = songBuffer(`public/${String(url).replace(/^\//, '')}`);
      return { ok: true, arrayBuffer: async () => b, text: async () => new TextDecoder().decode(b) };
    });
    const versions = Object.getOwnPropertyDescriptor(process, 'versions')!;
    Object.defineProperty(process, 'versions', { value: {}, configurable: true });
    try {
      for (const f of FILES) songs.push(await parsePxtoneFile(f.split('/').pop()!, songBuffer(f)));
    } finally { Object.defineProperty(process, 'versions', versions); }
    registerFormatStore({ getState: () => ({ pxtoneFileData: file }) });
  });

  it('every cell names the instrument its unit plays, and the song has it', () => {
    for (const song of songs) {
      const evs = eventsOf(song);
      const seen = new Set<string>();
      song.patterns.forEach((p) => p.channels.forEach((c, unit) => c.rows.forEach((r) => {
        if (r.instrument) seen.add(`${unit}:${r.instrument}`);
      })));
      const voices = new Set(evs.filter((e) => e[2] === ON).map((e) => `${e[1]}:${inForce(evs, e[1], VOICENO, e[0], 0) + 1}`));
      expect([...seen].sort()).toEqual([...voices].sort());
      for (const s of seen) expect(song.instruments.map((i) => i.id)).toContain(Number(s.split(':')[1]));
    }
  });

  it('a key is sample for sample the note the song plays, release included, and the playing song goes on unchanged', async () => {
    expect(hasWholeSongKeyboard('PxtoneSynth')).toBe(true);
    const synth = new WholeSongKeyboardSynth('PxtoneSynth');
    const cell = await startWorklet('pxtone', 'Pxtone'), alone = await startWorklet('pxtone', 'Pxtone'), playing = await startWorklet('pxtone', 'Pxtone');
    for (const song of songs) {
      file = song.pxtoneFileData!;
      for (const r of [alone, playing]) { await r.send({ type: 'loadModule', moduleData: file }); render(r.proc, 400); } // past the silent start
      const evs = eventsOf(song);
      const checked = new Set<number>();
      for (const on of evs.filter((e) => e[2] === ON)) {
        const woice = inForce(evs, on[1], VOICENO, on[0], 0);
        if (checked.has(woice)) continue;
        checked.add(woice);
        const pitch = inForce(evs, on[1], KEY, on[0], 0x6000);
        const note = pitch / 256 - 38;
        const label = `${song.name} instrument ${woice + 1} note ${note}`;
        await cell.send({ type: 'loadModule', moduleData: file });
        const rate = await clockRate(cell);
        // A length whose end the key can meet: the release lands on a render block.
        let clocks = Math.ceil(6000 / rate);
        while ((Math.trunc(clocks * rate) - TAIL) % 128 !== 0) clocks++;
        const held = (Math.trunc(clocks * rate) - TAIL) / 128;
        await cell.send({ type: 'setEvents', events: Int32Array.from([[0, 0, VOICENO, woice], [0, 0, KEY, pitch], [0, 0, ON, clocks], [0, 0, VELOCITY, 128]].flat()) });
        synth.set('instrumentIndex', woice);
        synth.triggerAttack(keyName(note), 0, 1);
        await landed();
        const during = render(key.proc, held);
        synth.triggerRelease(keyName(note), 0);
        await landed();
        const after = render(key.proc, 400);
        expect(peak(during), label).toBeGreaterThan(1e-3);
        expect(maxDiff(during, render(cell.proc, held)), label).toBe(0);
        expect(maxDiff(after, render(cell.proc, 400)), `${label} release`).toBe(0);
        const beside = render(playing.proc, 100);
        expect(peak(beside), label).toBeGreaterThan(1e-3);
        expect(maxDiff(render(alone.proc, 100), beside), label).toBe(0);
      }
      expect(checked.size).toBe(song.instruments.length);
    }
    expect(key.posted.filter((p) => p.type !== 'ready')).toEqual([]); // no scopes, no position, no error
    synth.dispose();
  });

  it('a looped instrument holds, a soft key is softer, a key let go at once sounds briefly and ends, a missing instrument stays silent', async () => {
    file = songs[0].pxtoneFileData!;
    const synth = new WholeSongKeyboardSynth('PxtoneSynth');
    synth.set('instrumentIndex', 0);
    synth.triggerAttack('A4', 0, 1);
    await landed();
    const loud = render(key.proc, 3000); // 8 s: longer than any note of the song
    expect(peak(loud.subarray(-25600))).toBeGreaterThan(1e-3);
    synth.triggerAttack('A4', 0, 0.25);
    await landed();
    expect(peak(render(key.proc, 100))).toBeLessThan(0.5 * peak(loud.subarray(0, 25600)));
    synth.triggerRelease('A4', 0);
    await landed();
    render(key.proc, 2000);
    // A tap shorter than the engine's start is heard, not lost: the start of the note, then the instrument's own release.
    synth.triggerAttack('A4', 0, 1); synth.triggerRelease('A4', 0);
    await landed();
    const tapped = render(key.proc, 2000);
    expect(peak(tapped)).toBeGreaterThan(1e-3);
    expect(peak(tapped.subarray(2 * 48000))).toBe(0); // the held key above went on for 8 s
    synth.set('instrumentIndex', 40);
    synth.triggerAttack('A4', 0, 1);
    await landed();
    expect(peak(render(key.proc, 10))).toBe(0);
    synth.dispose();
  });

  it("a key has the unit's tuning, and none of the song's overdrive", async () => {
    const src = new Uint8Array(songs[0].pxtoneFileData!);
    const at = Buffer.from(src).indexOf('num UNIT', 0, 'latin1');
    const over = new Uint8Array(12 + 16); // [tag][size][u16 0, u16 group 0, f32 cut, f32 amp, f32 0]
    over.set(new TextEncoder().encode('effeOVER'));
    const v = new DataView(over.buffer);
    v.setUint32(8, 16, true); v.setFloat32(16, 90, true); v.setFloat32(20, 4, true);
    const driven = new Uint8Array(src.length + over.length);
    driven.set(src.subarray(0, at)); driven.set(over, at); driven.set(src.subarray(at), at + over.length);

    const press = async (f: ArrayBuffer) => {
      file = f;
      const synth = new WholeSongKeyboardSynth('PxtoneSynth');
      synth.set('instrumentIndex', 0);
      synth.triggerAttack('A4', 0, 1);
      await landed();
      const x = render(key.proc, 100);
      synth.dispose();
      return x;
    };
    const song = async (f: ArrayBuffer) => {
      const rig = await startWorklet('pxtone', 'Pxtone');
      await rig.send({ type: 'loadModule', moduleData: f });
      render(rig.proc, 400); // past the silent start
      return render(rig.proc, 400);
    };
    const plain = await press(songs[0].pxtoneFileData!);
    expect(maxDiff(await song(driven.buffer), await song(songs[0].pxtoneFileData!))).toBeGreaterThan(0.01); // the song has the effect
    expect(maxDiff(await press(driven.buffer), plain)).toBe(0);

    // The same file with unit 0 tuned an octave up sounds like the plain key an octave higher.
    const tuned = await startWorklet('pxtone', 'Pxtone');
    await tuned.send({ type: 'loadModule', moduleData: songs[0].pxtoneFileData! });
    const two = new Int32Array(Float32Array.of(2).buffer)[0];
    await tuned.send({ type: 'setEvents', events: Int32Array.from([...eventsOf(songs[0]), [0, 0, TUNING, two]].flat()) });
    const m = tuned.proc.module as { _pxtone_write(): number; _pxtone_write_data(): number; HEAPU8: Uint8Array };
    const n = m._pxtone_write();
    const bytes = m.HEAPU8.slice(m._pxtone_write_data(), m._pxtone_write_data() + n);
    const up = await press(bytes.buffer);
    file = songs[0].pxtoneFileData!;
    const synth = new WholeSongKeyboardSynth('PxtoneSynth');
    synth.set('instrumentIndex', 0);
    synth.triggerAttack('A5', 0, 1);
    await landed();
    expect(maxDiff(up, render(key.proc, 100))).toBeLessThan(0.02);
    expect(maxDiff(up, plain)).toBeGreaterThan(0.05);
    synth.dispose();
  });
});
