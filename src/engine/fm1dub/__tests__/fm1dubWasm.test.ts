import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { readFm1DubWasmData, FM1DUB_EV, type Fm1DubWasmData } from '../fm1dubWasm';
import { FM1DUB_SECTIONS } from '../fm1dubParams';

const dir = path.resolve(__dirname, '../../../../public/fm1dub');
let cached: Promise<Fm1DubWasmData> | null = null;
const load = () => (cached ??= readFm1DubWasmData(
  fs.readFileSync(path.join(dir, 'Fm1Dub.js'), 'utf8'),
  fs.readFileSync(path.join(dir, 'Fm1Dub.wasm')),
));

describe('DUB-1 wasm parameter table', () => {
  it('reads 242 named parameters with defaults inside their ranges', async () => {
    const d = await load();
    expect(d.params).toHaveLength(242);
    for (const p of d.params) {
      expect(p.name.length).toBeGreaterThan(0);
      expect(p.min).toBeLessThanOrEqual(p.def);
      expect(p.def).toBeLessThanOrEqual(p.max);
    }
    expect(d.params[d.index.tempo].name).toBe('Tempo');
    expect(d.params[d.index.chordCutoff]).toMatchObject({ min: -50, max: 50 });
  });

  it('the knob panel shows Song Throw Level, the last parameter, in its Song section', async () => {
    const d = await load();
    const [from, to] = FM1DUB_SECTIONS.at(-1)!;
    expect(d.params.slice(from, to).at(-1)!.name).toBe('Song Throw Level');
    expect(to).toBe(d.params.length);
  });

  it('reads 8 pieces whose values sit inside the ranges', async () => {
    const d = await load();
    expect(d.pieces).toHaveLength(8);
    for (const piece of d.pieces) {
      expect(piece.params).toHaveLength(242);
      piece.params.forEach((v, i) => {
        expect(v).toBeGreaterThanOrEqual(d.params[i].min);
        expect(v).toBeLessThanOrEqual(d.params[i].max);
      });
    }
  });

  it('generates a piece with chord, ping, bass and drum events in time order', async () => {
    const d = await load();
    const song = await d.generate(0, 1, 16);
    expect(song.frames).toBeGreaterThan(0);
    const kinds = new Set(song.events.map(e => e.kind));
    for (const k of [FM1DUB_EV.chord, FM1DUB_EV.ping, FM1DUB_EV.bassOn, FM1DUB_EV.drum, FM1DUB_EV.param]) expect(kinds.has(k)).toBe(true);
    // the Song-mode chord filter moves (the intro opens it from an octave under)
    expect(new Set(song.events.filter(e => e.kind === FM1DUB_EV.param).map(e => e.note)).size).toBeGreaterThan(1);
    for (let i = 1; i < song.events.length; i++) expect(song.events[i].time).toBeGreaterThanOrEqual(song.events[i - 1].time);
  });

  it('taps the song faders: the intro brings parts in from 0', async () => {
    const d = await load();
    const song = await d.generate(0, 1, 16);
    const faders = song.events.filter(e => e.kind === FM1DUB_EV.fader);
    expect(faders.length).toBeGreaterThan(0);
    for (const f of faders) {
      expect(f.note).toBeLessThan(6);
      expect(f.vel).toBeLessThanOrEqual(127);
    }
  });

  it('sounds the noise voice under tracker control: in while held, out after the note-off', async () => {
    type M = {
      _fm1dub_create(sr: number): number; _fm1dub_note_on(v: number, n: number, vel: number): void;
      _fm1dub_note_off(v: number, n: number): void; _fm1dub_process(l: number, r: number, n: number): void;
      _malloc(n: number): number; HEAPF32: Float32Array;
    };
    const factory = new Function(`${fs.readFileSync(path.join(dir, 'Fm1Dub.js'), 'utf8')}\nreturn createFm1Dub;`)() as
      (o: { wasmBinary: Uint8Array }) => Promise<M>;
    const m = await factory({ wasmBinary: fs.readFileSync(path.join(dir, 'Fm1Dub.wasm')) });
    expect(m._fm1dub_create(44100)).toBe(0);
    const N = 22050, l = m._malloc(N * 4), r = m._malloc(N * 4);
    const rms = () => {
      m._fm1dub_process(l, r, N);
      const out = new Float32Array(m.HEAPF32.buffer, l, N);
      return Math.sqrt(out.reduce((s, x) => s + x * x, 0) / N);
    };
    expect(rms()).toBe(0);
    m._fm1dub_note_on(12, 60, 100);
    rms(); rms(); // the gate eases in over half a second, as PLAY's
    const held = (rms() + rms() + rms() + rms()) / 4;
    expect(held).toBeGreaterThan(0.002);
    m._fm1dub_note_off(12, 60);
    rms(); rms(); rms();
    expect(rms()).toBeLessThan(held * 0.1);
  });

  it('taps the noise part fader (part 5) in a generated song', async () => {
    const d = await load();
    const song = await d.generate(0, 1, 32);
    const noise = song.events.filter(e => e.kind === FM1DUB_EV.fader && e.note === 5);
    expect(noise.length).toBeGreaterThan(1);
    expect(new Set(noise.map(e => e.vel)).size).toBeGreaterThan(1);
  });

  // A tracker OFF must stop the chord stab and the pings (the engine has no note-off of its own for them)
  it.each([['chord', 0, 60], ['ping 1', 1, 72], ['bass', 5, 36]])('fades the %s within 0.1 s of its note-off', async (_n, voice, note) => {
    type M = {
      _fm1dub_create(sr: number): number; _fm1dub_note_on(v: number, n: number, vel: number): void;
      _fm1dub_note_off(v: number, n: number): void; _fm1dub_process(l: number, r: number, n: number): void;
      _malloc(n: number): number; HEAPF32: Float32Array; _fm1dub_num_params(): number;
      _fm1dub_param_name(i: number): number; _fm1dub_set_param(i: number, v: number): void; UTF8ToString(p: number): string;
    };
    const factory = new Function(`${fs.readFileSync(path.join(dir, 'Fm1Dub.js'), 'utf8')}\nreturn createFm1Dub;`)() as
      (o: { wasmBinary: Uint8Array }) => Promise<M>;
    const wasmBinary = fs.readFileSync(path.join(dir, 'Fm1Dub.wasm'));
    const rmsAfter = async (off: boolean) => {
      const m = await factory({ wasmBinary });
      expect(m._fm1dub_create(44100)).toBe(0);
      for (let i = 0; i < m._fm1dub_num_params(); i++)   // the echo, plate and cloud off: only the dry voice measured
        if (['Echo', 'Reverb', 'Cloud'].includes(m.UTF8ToString(m._fm1dub_param_name(i)))) m._fm1dub_set_param(i, 0);
      const l = m._malloc(4410 * 4), r = m._malloc(4410 * 4);
      m._fm1dub_note_on(voice, note, 110);
      m._fm1dub_process(l, r, 2205);
      if (off) m._fm1dub_note_off(voice, note);
      m._fm1dub_process(l, r, 4410); // the release
      m._fm1dub_process(l, r, 4410);
      const out = new Float32Array(m.HEAPF32.buffer, l, 4410);
      return Math.sqrt(out.reduce((s, x) => s + x * x, 0) / out.length);
    };
    const held = await rmsAfter(false);
    expect(held).toBeGreaterThan(0);
    expect(await rmsAfter(true)).toBeLessThan(held * 0.3);
  });

  it('ducks an engine under a kick another engine plays (fm1dub_duck)', async () => {
    type M = {
      _fm1dub_create(sr: number): number; _fm1dub_note_on(v: number, n: number, vel: number): void;
      _fm1dub_process(l: number, r: number, n: number): void; _fm1dub_duck(x: number): void;
      _malloc(n: number): number; HEAPF32: Float32Array;
    };
    const factory = new Function(`${fs.readFileSync(path.join(dir, 'Fm1Dub.js'), 'utf8')}\nreturn createFm1Dub;`)() as
      (o: { wasmBinary: Uint8Array }) => Promise<M>;
    const wasmBinary = fs.readFileSync(path.join(dir, 'Fm1Dub.wasm'));
    const rmsAfter = async (duck: boolean) => {
      const m = await factory({ wasmBinary });
      expect(m._fm1dub_create(44100)).toBe(0);
      const l = m._malloc(4800 * 4), r = m._malloc(4800 * 4);
      m._fm1dub_note_on(0, 60, 110);
      m._fm1dub_process(l, r, 4800);
      if (duck) m._fm1dub_duck(1);
      m._fm1dub_process(l, r, 2400);
      const out = new Float32Array(m.HEAPF32.buffer, l, 2400);
      return Math.sqrt(out.reduce((s, x) => s + x * x, 0) / out.length);
    };
    const plain = await rmsAfter(false);
    expect(plain).toBeGreaterThan(0);
    expect(await rmsAfter(true)).toBeLessThan(plain * 0.95);
  });
});
