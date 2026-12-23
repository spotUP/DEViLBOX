/**
 * Owner, 2026-12-23: "tfmx instruments sound wrong when i play them on keyboard but correct when i add them
 * to the pattern and play". Both sides are rendered by the built WASM: the pattern side is a copy of the song
 * whose first step plays one pattern (the note, then a key-up) through the song's own sequencer; the key side
 * is the same note through TFMXSynth, TFMXEngine and the worklet's keyboard decoder.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { startWorklet, ROOT } from '@/engine/__tests__/workletHarness';
import { renderTicks, FPT } from '@/engine/__tests__/keyboardPreviewHarness';
import { parseTFMXFile } from '@/lib/import/formats/TFMXParser';
import { useFormatStore } from '@/stores/useFormatStore';
import type { TFMXNativeData } from '@/types/tfmxNative';
import { TFMXEngine } from '../TFMXEngine';
import { TFMXSynth } from '../TFMXSynth';
import { tfmxTypedVolume } from '../tfmxKeyNote';

const DIR = 'tfmx';

vi.mock('@/utils/audio-context', async (orig) => ({
  ...await orig<typeof import('@/utils/audio-context')>(),
  getDevilboxAudioContext: () => ({ createGain: () => ({ gain: { value: 1 }, connect() {}, disconnect() {} }) }),
}));
afterEach(() => vi.restoreAllMocks());

const emscriptenTransform = (c: string) => c
  .replace(/import\.meta\.url/g, "'.'").replace(/export\s+default\s+\w+;?/g, '')
  .replace(/self\.location\.href/g, "'.'")
  .replace(/_scriptName=globalThis\.document\?\.currentScript\?\.src/, '_scriptName="."')
  .replace(/var\s+wasmBinary;/, 'var wasmBinary = Module["wasmBinary"];')
  .replace('HEAPU8=new Uint8Array(b);', 'HEAPU8=Module["HEAPU8"]=new Uint8Array(b);')
  .replace('HEAPF32=new Float32Array(b);', 'HEAPF32=Module["HEAPF32"]=new Float32Array(b);');
const start = () => startWorklet(DIR, 'TFMX', emscriptenTransform);

const file = (n: string) => new Uint8Array(readFileSync(resolve(ROOT, 'public/data/songs/tfmx', n))).slice().buffer;
const load = (song: string, subsong = 0) => {
  const mdat = file(`mdat.${song}`), smpl = file(`smpl.${song}`);
  return { mdat, smpl, native: (parseTFMXFile(mdat, `mdat.${song}`, subsong) as unknown as { tfmxNative: TFMXNativeData }).tfmxNative, subsong };
};
type Song = ReturnType<typeof load>;

/** The song's macros that start a sample themselves, each at the note and the relative volume its patterns use most. */
function playedMacros({ native }: Song): Array<{ macro: number; note: number; relVol: number }> {
  const starts = new Set(native.macros.filter((m) => [1, 2].every((op) => m.commands.some((c) => c.opcode === op))).map((m) => m.index));
  const mostUsed = (values: number[]) => [...new Set(values)].sort((a, b) =>
    values.filter((v) => v === b).length - values.filter((v) => v === a).length || b - a)[0];
  const notes = native.patterns.flat().filter((c) => c.type === 'note' || c.type === 'noteWait');
  return [...new Set(notes.map((c) => c.macro! & 0x7f))].filter((m) => starts.has(m)).map((macro) => {
    const own = notes.filter((c) => (c.macro! & 0x7f) === macro);
    return { macro, note: mostUsed(own.map((c) => c.note! & 0x3f)), relVol: mostUsed(own.map((c) => c.relVol!)) };
  });
}

/** The song with one pattern on its first step: the note on voice 0, `hold` sequencer steps, key-up, rest. */
function withPattern({ mdat, native, subsong }: Song, macro: number, note: number, relVol: number, hold: number): ArrayBuffer {
  const rest = Array.from({ length: 8 }, () => [0xf3, 0xff, 0, 0]).flat();
  const pattern = [note, macro, relVol << 4, 0, 0xf3, hold - 1, 0, 0, 0xf5, 0, 0, 0, ...rest, 0xf4, 0, 0, 0];
  const out = new Uint8Array(mdat.byteLength + pattern.length);
  out.set(new Uint8Array(mdat));
  out.set(pattern, mdat.byteLength);
  const view = new DataView(out.buffer);
  const pointers = view.getUint32(0x1d4) || 0x400;
  view.setUint32(pointers, mdat.byteLength);
  let step = native.trackstepOffset! + native.songStarts[subsong] * 16;
  while (view.getUint16(step) === 0xeffe) step += 16;
  for (let v = 0; v < 8; v++) view.setUint16(step + v * 2, v === 0 ? 0x0000 : 0xff00);
  return out.buffer;
}

const TICKS = 150;
/** From the first sample that sounds. */
const sounding = (x: Float32Array) => { const on = x.findIndex((v) => Math.abs(v) > 1e-5); return on < 0 ? x.subarray(0, 0) : x.subarray(on); };

async function fromPattern(song: Song, macro: number, note: number, relVol: number, hold = 200): Promise<Float32Array> {
  const w = await start();
  await w.send({ type: 'loadModule', mdatBuffer: withPattern(song, macro, note, relVol, hold), smplBuffer: song.smpl.slice(0), subsong: song.subsong });
  await w.send({ type: 'modulePlay' });
  return sounding(renderTicks(w.proc, TICKS + 10));
}

/** The key, pressed after `leadBlocks` blocks of silence, down for `heldFrames` (a multiple of 128) and then up. */
async function fromKey(song: Song, macro: number, note: number, leadBlocks = 0, heldFrames = TICKS * FPT): Promise<Float32Array> {
  const w = await start();
  useFormatStore.setState({ tfmxFileData: song.mdat, tfmxSmplData: song.smpl, tfmxNative: song.native } as never);
  let sent = Promise.resolve();
  const engine = Object.create(TFMXEngine.prototype) as Record<string, unknown>;
  engine.workletNode = { port: {} };
  engine.output = { connect() {}, disconnect() {} };
  engine.ready = async () => {};
  engine.sendMessage = (m: unknown) => { sent = sent.then(() => w.send(m)); };
  vi.spyOn(TFMXEngine, 'getInstance').mockReturnValue(engine as never);
  const synth = new TFMXSynth();
  synth.setMacroIndex(macro);
  await synth.setInstrument({} as never);   // loads the keyboard decoder, as adding the instrument does
  await sent;
  renderTicks(w.proc, leadBlocks * 128 / FPT);
  synth.triggerAttack(note + 24);
  await sent;
  const down = renderTicks(w.proc, heldFrames / FPT);
  synth.triggerRelease(note + 24);
  await sent;
  const up = renderTicks(w.proc, TICKS + 10 - heldFrames / FPT);
  const all = new Float32Array(down.length + up.length);
  all.set(down); all.set(up, down.length);
  return sounding(all);
}

/** The energy of the difference over the energy of the pattern note: 0 = the same samples. */
function difference(pattern: Float32Array, key: Float32Array, frames = 100 * FPT): number {
  let d = 0, e = 0;
  for (let i = 0; i < Math.min(frames, pattern.length); i++) { d += (pattern[i] - (key[i] ?? 0)) ** 2; e += pattern[i] ** 2; }
  expect(e, 'the pattern note sounds').toBeGreaterThan(0.01);
  return d / e;
}

/**
 * The replayer's tick is not a whole number of samples at most tempos, so ticks alternate by one sample and the
 * note's place in that alternation shifts a short loop's phase. The key is therefore pressed at up to 40 times:
 * at the pattern note's own place the samples are the same. Returns the smallest difference.
 */
const leads = Array.from({ length: 40 }, (_, i) => i * 3);
async function closest(pattern: Float32Array, key: (lead: number) => Promise<Float32Array>, frames?: number): Promise<number> {
  let best = Infinity;
  for (const lead of [...leads]) {
    const d = difference(pattern, await key(lead), frames);
    if (d < best) best = d;
    if (d < 1e-6) { leads.splice(leads.indexOf(lead), 1); leads.unshift(lead); break; }
  }
  return best;
}

describe.each(['monkey island', 'apidya (title)', 'hbtitle', 'turrican intro'])('TFMX %s: a key sounds like the note typed in the pattern', (name) => {
  const song = load(name);
  const macros = playedMacros(song);
  it('a held key gives the samples of the pattern note, for every macro the song plays', async () => {
    expect(macros.length).toBeGreaterThan(3);
    const off: string[] = [];
    for (const { macro, note, relVol } of macros) {
      const d = await closest(await fromPattern(song, macro, note, relVol), (lead) => fromKey(song, macro, note, lead));
      if (!(d < 1e-6)) off.push(`macro ${macro} note ${note} volume ${relVol}: ${d.toExponential(1)}`);
    }
    expect(off, `of ${macros.length} macros`).toEqual([]);
  }, 120000);
});

describe.each(['monkey island', 'apidya (title)'])('TFMX %s: key-up', (name) => {
  it('releases the macro as a key-up in the pattern does', async () => {
    const song = load(name), off: string[] = [];
    let compared = 0;
    for (const { macro, note, relVol } of playedMacros(song)) {
      if (compared === 6) break;
      const heldPattern = await fromPattern(song, macro, note, relVol);
      const released = await fromPattern(song, macro, note, relVol, 12);
      // only a macro that reacts to the key-up and then ends: one that rings for ever is switched off for a key
      if (difference(heldPattern, released) < 0.01 || released.subarray(90 * FPT, 100 * FPT).some((v) => Math.abs(v) > 1e-4)) continue;
      if (!released.length) { off.push(`macro ${macro}: silent`); continue; }
      await closest(heldPattern, (lead) => fromKey(song, macro, note, lead));
      let best = Infinity;
      for (let blocks = 1; blocks < 250 && best >= 1e-6; blocks += 3) best = Math.min(best, difference(released, await fromKey(song, macro, note, leads[0], blocks * 128)));
      compared++;
      if (!(best < 1e-6)) off.push(`macro ${macro}: ${best.toExponential(1)}`);
    }
    expect(compared, 'macros with a release').toBeGreaterThan(1);
    expect(off).toEqual([]);
  }, 120000);
});

it('TFMX monkey island, subsong 1 (144 beats per minute, subsong 0 has 202): a key plays at the tempo of the open subsong', async () => {
  const song = load('monkey island', 1), off: string[] = [];
  for (const { macro, note, relVol } of playedMacros(song).slice(0, 12)) {
    const d = await closest(await fromPattern(song, macro, note, relVol), (lead) => fromKey(song, macro, note, lead));
    if (!(d < 1e-6)) off.push(`macro ${macro}: ${d.toExponential(1)}`);
  }
  expect(off).toEqual([]);
}, 120000);

it('a song without its sample file never sounds with the samples of the song before it, played or from a key', async () => {
  const before = load('apidya (title)'), song = load('monkey island');
  const { macro, note } = playedMacros(song)[0];
  const render = async (first: boolean) => {
    const w = await start();
    if (first) {
      await w.send({ type: 'loadModule', mdatBuffer: before.mdat.slice(0), smplBuffer: before.smpl.slice(0), subsong: 0 });
      await w.send({ type: 'keyLoad', mdatBuffer: before.mdat.slice(0), smplBuffer: before.smpl.slice(0), subsong: 0 });
    }
    await w.send({ type: 'keyLoad', mdatBuffer: song.mdat.slice(0), smplBuffer: null, subsong: 0 });
    await w.send({ type: 'keyNote', macroIdx: macro, note, volume: 15, channel: 0 });
    const key = renderTicks(w.proc, 50);
    await w.send({ type: 'keyOff' });
    await w.send({ type: 'loadModule', mdatBuffer: song.mdat.slice(0), smplBuffer: null, subsong: 0 });
    await w.send({ type: 'modulePlay' });
    return { key, played: renderTicks(w.proc, 200) };
  };
  const fresh = await render(false), after = await render(true);
  const same = (a: Float32Array, b: Float32Array) => a.every((v, i) => v === b[i]);
  expect(same(after.key, fresh.key), 'key').toBe(true);
  expect(same(after.played, fresh.played), 'played').toBe(true);
});

it('the volume of a new note is the one the song gives the macro most, the louder on a tie, 15 when no pattern plays it', () => {
  const n = (macro: number, relVol: number) => ({ type: 'note', macro, relVol });
  const native = { patterns: [[n(3, 4), n(3, 9), n(3, 4)], [n(5, 2), n(5, 7)]] } as unknown as TFMXNativeData;
  expect([3, 5, 6].map((m) => tfmxTypedVolume(native, m))).toEqual([4, 7, 15]);
  expect(tfmxTypedVolume(null, 3)).toBe(15);
});
