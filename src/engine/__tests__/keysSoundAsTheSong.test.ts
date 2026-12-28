/**
 * Owner choice of 2026-12-28: a keyboard note also plays the panning envelope, the fadeout and the auto-vibrato of its
 * instrument, as the song does.
 *
 * Every case is one module of one instrument with one note and one key-off. The shipped libopenmpt, which plays XM and
 * IT songs in the app, renders the module; the typing keyboard's hook plays the same instrument, read from the same
 * bytes, on the real ToneEngine. Left level, right level and pitch are compared tick by tick.
 *
 * Also the owner test of "flo boarding - level 1.xm" (2026-12-26): a volume envelope pulled down changed nothing on the
 * keyboard, and a Delay on instrument 26 changed the waveform but gave no echo. Those keys follow an edit in the store,
 * written as the editor writes it, of an instrument whose voice was already built.
 */
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { installRealWebAudio, servePublicToFetch, audioLoadsSettled, letEnginesStart } from '@/test/audio/realWebAudio';
import { readXmInstrumentBodies, type XMInstrumentBody } from '@lib/import/formats/xmInstrumentBody';
import { writeXMInstrument, type XMSampleData } from '@lib/export/XMExporter';
import type { InstrumentConfig } from '@typedefs/instrument';
import type { EnvelopePoints } from '@typedefs/tracker';

const SR = 48000;
const rms = (x: Float32Array, from: number, to: number): number => Math.sqrt(x.subarray(from, to).reduce((s, v) => s + v * v, 0) / (to - from));
const ORGANIC = 'public/data/songs/xm/Organic - Lez Rok.xm';
const FLO = 'public/data/songs/xm/flo boarding - level 1.xm';
const IT_SONG = 'public/data/songs/it/absm chain mod.it';
const bytesOf = (path: string): Uint8Array => new Uint8Array(readFileSync(path));
const organic = bytesOf(ORGANIC);

const env = (points: [number, number][], over: Partial<EnvelopePoints> = {}): EnvelopePoints =>
  ({ enabled: true, points: points.map(([tick, value]) => ({ tick, value })), sustainPoint: null, loopStartPoint: null, loopEndPoint: null, ...over });

// ── The modules ──────────────────────────────────────────────────────────────

/** A 16-frame sine, 8 bits, `cycles` long: looped or not. */
const sine = (loop: boolean, over: Partial<XMSampleData> = {}): XMSampleData => {
  const cycles = loop ? 4 : 1200;
  let last = 0; // XM stores the difference to the frame before
  const pcmData = Uint8Array.from({ length: 16 * cycles }, (_, i) => {
    const v = Math.round(100 * Math.sin((2 * Math.PI * i) / 16)), d = v - last;
    last = v;
    return d & 0xff;
  }).buffer;
  return { name: '', pcmData, loopStart: 0, loopLength: loop ? 16 * cycles : 0, volume: 64, finetune: 0, type: loop ? 1 : 0, panning: 128, relativeNote: 0, ...over };
};

interface ModuleShape { offTick: number; bpm: number; amiga?: boolean }

/**
 * `source` with its song replaced: one pattern, one row a tick, C-4 of `instrument` on the first row and a key-off.
 * With `only`, that is its one instrument and the file says FastTracker 2: libopenmpt plays the files of some other
 * trackers by those trackers' rules, and tells them by the name and the instruments.
 */
function xmModule(source: Uint8Array, instrument: number, { offTick, bpm, amiga }: ModuleShape, only?: Uint8Array): Uint8Array {
  const view = new DataView(source.buffer);
  let at = 60 + view.getUint32(60, true);
  for (let p = view.getUint16(70, true); p > 0; p--) at += view.getUint32(at, true) + view.getUint16(at + 7, true);
  const head = source.slice(0, 60 + 276);
  const h = new DataView(head.buffer);
  h.setUint32(60, 276, true);
  h.setUint16(64, 1, true); h.setUint16(66, 0, true); h.setUint16(68, 2, true); h.setUint16(70, 1, true);
  h.setUint16(74, amiga ? 0 : 1, true); h.setUint16(76, 1, true); h.setUint16(78, bpm, true);
  head.fill(0, 80);
  if (only) {
    h.setUint16(72, 1, true);
    head.set(new TextEncoder().encode('Fasttracker II clone'), 38);
  }
  const rows = 256, cells = new Uint8Array(rows * 2 * 5);
  cells.set([49, instrument], 0);
  cells[offTick * 2 * 5] = 97;
  const pattern = new Uint8Array(9);
  const p = new DataView(pattern.buffer);
  p.setUint32(0, 9, true); p.setUint16(5, rows, true); p.setUint16(7, cells.length, true);
  return Uint8Array.from([...head, ...pattern, ...cells, ...(only ?? source.subarray(at))]);
}

/** A module whose instrument 1 is a sine with the given body. */
function synthetic(body: Partial<XMInstrumentBody>, shape: ModuleShape, samples = [sine(true)]): Uint8Array {
  const block = writeXMInstrument({ name: 'probe', samples, sampleMap: Array(96).fill(samples.length - 1), ...body });
  return xmModule(organic, 1, shape, block);
}

/** The .it song with one pattern like xmModule's, and instrument 1's envelopes and fadeout replaced. */
function itModule(fadeout: number, volume: EnvelopePoints | null, panning: EnvelopePoints | null, { offTick, bpm }: ModuleShape): Uint8Array {
  const src = bytesOf(IT_SONG), v = new DataView(src.buffer);
  const orders = v.getUint16(32, true), instruments = v.getUint16(34, true), samples = v.getUint16(36, true);
  const table = 0xc0 + orders, rows = 200;
  src.fill(255, 0xc0, 0xc0 + orders); src[0xc0] = 0;
  src[50] = 1; src[51] = bpm;
  const ins = v.getUint32(table, true);
  v.setUint16(ins + 0x14, fadeout, true);
  src[ins + 0x11] = 0; // new note action: cut
  const put = (off: number, e: EnvelopePoints | null, signed: boolean): void => {
    src[off] = e ? 1 | (e.loopStartPoint !== null ? 2 : 0) | (e.sustainPoint !== null ? 4 : 0) : 0;
    if (!e) return;
    src.set([e.points.length, e.loopStartPoint ?? 0, e.loopEndPoint ?? 0, e.sustainPoint ?? 0, e.sustainPoint ?? 0], off + 1);
    e.points.forEach((p, i) => { src[off + 6 + i * 3] = (p.value - (signed ? 32 : 0)) & 0xff; v.setUint16(off + 7 + i * 3, p.tick, true); });
  };
  put(ins + 0x130, volume, false);
  put(ins + 0x182, panning, true);
  src[ins + 0x1d4] = 0; // no pitch envelope
  const packed: number[] = [];
  for (let r = 0; r < rows; r++) {
    if (r === 0) packed.push(0x81, 3, 60, 1);
    if (r === offTick) packed.push(0x81, 1, 255);
    packed.push(0);
  }
  const pattern = new Uint8Array(8 + packed.length);
  new DataView(pattern.buffer).setUint16(0, packed.length, true);
  new DataView(pattern.buffer).setUint16(2, rows, true);
  pattern.set(packed, 8);
  v.setUint32(table + 4 * (instruments + samples), src.length, true);
  return Uint8Array.from([...src, ...pattern]);
}

// ── The two players ──────────────────────────────────────────────────────────

type Stereo = [Float32Array, Float32Array];

interface Mpt {
  HEAPU8: Uint8Array; HEAPF32: Float32Array;
  _malloc(n: number): number;
  _openmpt_module_create_from_memory2(...a: number[]): number;
  _openmpt_module_read_float_stereo(h: number, sr: number, n: number, l: number, r: number): number;
}
let mpt: Mpt;

function playSong(module: Uint8Array, seconds: number): Stereo {
  const ptr = mpt._malloc(module.length);
  mpt.HEAPU8.set(module, ptr);
  const h = mpt._openmpt_module_create_from_memory2(ptr, module.length, 0, 0, 0, 0, 0, 0, 0);
  if (!h) throw new Error('libopenmpt does not load the module');
  const frames = Math.round(seconds * SR), left = mpt._malloc(4096), right = mpt._malloc(4096);
  const out: Stereo = [new Float32Array(frames), new Float32Array(frames)];
  for (let f = 0; f < frames;) {
    const got = mpt._openmpt_module_read_float_stereo(h, SR, Math.min(1024, frames - f), left, right);
    if (!got) break;
    out[0].set(mpt.HEAPF32.subarray(left >> 2, (left >> 2) + got), f);
    out[1].set(mpt.HEAPF32.subarray(right >> 2, (right >> 2) + got), f);
    f += got;
  }
  return out;
}

interface Case {
  name: string;
  module: Uint8Array;
  instrument?: number;
  shape: ModuleShape;
  seconds: number;
  polyphonic?: boolean;
  /** The key goes up on the key-off's tick, not half a tick before: a note that is cut ends at once. */
  cut?: boolean;
  /** Play it as an unlooped S3M or IT sample: a Tone.Sampler, by note and not by period. */
  sampler?: boolean;
  /** An edit after the engine has built the instrument's voice and before the key. */
  before?: (instrument: InstrumentConfig) => Promise<void> | void;
  /** What happens to the key while it sounds, by time. The song has none of it. */
  during?: { at: number; act: (h: Hands) => void }[];
}
interface Hands { id: number; stop: () => void; retrigger: () => void; edit: (metadata: object) => void }
interface Played { song: Stereo; key: Stereo; liveAtEnd: number }

const played = new Map<string, Played>();
const SLOT_GAP = 0.15;

/** Every case one after the other on one offline render: the engine is built once. */
async function playKeys(cases: Case[]): Promise<void> {
  installRealWebAudio(); servePublicToFetch(); // the chain's worklets stay out: they change nothing here and take most of the time
  const Tone = await import('tone');
  const total = cases.reduce((n, c) => n + c.seconds + SLOT_GAP, 0.1);
  const ctx = new OfflineAudioContext(2, Math.ceil(total * SR), SR);
  const resumeRender = letEnginesStart(ctx);
  Tone.setContext(ctx as unknown as AudioContext);
  const g = globalThis as unknown as Record<string, unknown>, win = g.window as Record<string, unknown>;
  g.AudioContext = win.AudioContext = function () { return ctx; } as unknown;

  const { parseXMFile } = await import('@lib/import/formats/XMParser');
  const { parseITFile } = await import('@lib/import/formats/ITParser');
  const { useInstrumentStore } = await import('@stores/useInstrumentStore');
  const { useSettingsStore } = await import('@stores/useSettingsStore');
  const { commitInstrumentMetadata } = await import('@lib/instruments/instrumentEdits');
  const { getToneEngine } = await import('@engine/ToneEngine');
  const { liveKeyNotes } = await import('../tone/keyNotes');
  await import('../registry/builtin/sampler');
  const { renderHook, act } = await import('@testing-library/react');
  const { useNoteInput } = await import('@hooks/tracker/input/useNoteInput');

  const instruments: InstrumentConfig[] = [];
  for (const [i, c] of cases.entries()) {
    const buffer = c.module.slice().buffer;
    const song = c.module[0] === 0x49 ? parseITFile(buffer, 'case.it') : await parseXMFile(buffer, 'case.xm');
    const inst = song.instruments.find((x) => x.id === (c.instrument ?? 1))!;
    // 14 dB down, so the app's output limiter leaves a loud sample alone.
    instruments.push({ ...inst, id: i + 1, volume: -14, metadata: {
      ...inst.metadata, loadedVolume: 0, ...(c.sampler && { modPlayback: { ...inst.metadata!.modPlayback!, usePeriodPlayback: false } }),
    } as InstrumentConfig['metadata'] });
  }
  useInstrumentStore.setState({ instruments });

  const engine = getToneEngine();
  engine.amigaPeriodSong = false;
  const tone = Tone.getContext();
  // The engine gave Tone the offline context, which Tone wraps in one whose clock stands still while we render it.
  Object.defineProperties(tone, { now: { value: () => ctx.currentTime }, currentTime: { get: () => ctx.currentTime } });
  vi.spyOn(engine as unknown as { isContextActuallyRunning(): boolean }, 'isContextActuallyRunning').mockReturnValue(true);
  await engine.preloadInstruments(instruments);
  for (const inst of instruments) { // the voice of a mapped sample too
    const { mappedSampleConfig } = await import('../keyVoiceConfig');
    engine.getInstrument(inst.id, mappedSampleConfig(inst, 'C4'));
  }
  await audioLoadsSettled();
  for (const [i, c] of cases.entries()) await c.before?.(useInstrumentStore.getState().instruments[i]);
  for (const inst of useInstrumentStore.getState().instruments) if (cases[inst.id - 1].before) engine.getInstrument(inst.id, inst);
  await audioLoadsSettled();

  const events: { at: number; act: () => void }[] = [];
  const starts: number[] = [];
  let from = 0.1;
  for (const [i, c] of cases.entries()) {
    const start = from, id = i + 1, tick = 2.5 / c.shape.bpm;
    starts.push(start);
    from += c.seconds + SLOT_GAP;
    let hook: { result: { current: ReturnType<typeof useNoteInput> }; unmount: () => void };
    const press = (): void => hook.result.current.previewNote('C', 4, 'q');
    events.push({ at: start, act: () => {
      act(() => { useInstrumentStore.setState({ currentInstrumentId: id }); useSettingsStore.setState({ midiPolyphonic: c.polyphonic ?? true }); });
      Tone.getTransport().bpm.value = c.shape.bpm;
      engine.linearPeriodSong = !c.shape.amiga;
      const cursorRef = { current: { channelIndex: 0, rowIndex: 0, noteColumnIndex: 0, columnType: 'note', digitIndex: 0 } };
      hook = renderHook(() => useNoteInput({ cursorRef, selectionRef: { current: null } } as never));
      press();
    } });
    const keyUp = (): void => { act(() => { hook.result.current.handleKeyUp(new KeyboardEvent('keyup', { key: 'q' })); }); };
    const hands: Hands = {
      id, stop: () => engine.releaseAll(), retrigger: () => { keyUp(); press(); },
      edit: (metadata) => act(() => commitInstrumentMetadata(id, 'edit', metadata)),
    };
    for (const d of c.during ?? []) events.push({ at: start + d.at, act: () => d.act(hands) });
    // Half a tick before the key-off's tick: a key-up counts from the next tick on.
    events.push({ at: start + (c.shape.offTick - (c.cut ? 0 : 0.5)) * tick, act: keyUp });
    events.push({ at: start + c.seconds + SLOT_GAP / 2, act: () => {
      hook.unmount();
      played.get(c.name)!.liveAtEnd = liveKeyNotes();
    } });
    played.set(c.name, { song: playSong(c.module, c.seconds), key: [new Float32Array(), new Float32Array()], liveAtEnd: -1 });
  }

  // The page's audio ticker, 20 times a second, and the events in their blocks.
  const blocks = new Map<number, (() => void)[]>();
  const blockOf = (t: number): number => Math.ceil((t * SR) / 128);
  for (let t = 0.05; t < total - 0.05; t += 0.05) blocks.set(blockOf(t), []);
  for (const e of events.sort((a, b) => a.at - b.at)) blocks.set(blockOf(e.at), [...(blocks.get(blockOf(e.at)) ?? []), e.act]);
  let failed: unknown;
  for (const [block, acts] of [...blocks].sort((a, b) => a[0] - b[0])) {
    void ctx.suspend((block * 128 - 1) / SR).then(() => {
      try { acts.forEach((a) => a()); tone.emit('tick'); } catch (e) { failed ??= e; }
      return resumeRender();
    });
  }
  const out = await ctx.startRendering();
  if (failed) throw failed;
  for (const [i, c] of cases.entries()) {
    const a = blockOf(starts[i]) * 128 + Math.round(0.001 * SR), b = a + Math.round(c.seconds * SR);
    played.get(c.name)!.key = [out.getChannelData(0).slice(a, b), out.getChannelData(1).slice(a, b)];
  }
}

// ── Measures ─────────────────────────────────────────────────────────────────

/** C-4 of the 16-frame sine. */
const HZ = 8363 / 16;
interface Tick { left: number; right: number; cents: number }

/** From the first sound on: the app's output chain adds some milliseconds to a key. */
function fromOnset([l, r]: Stereo): Stereo {
  let peak = 0;
  for (let i = 0; i < l.length; i++) peak = Math.max(peak, Math.abs(l[i]) + Math.abs(r[i]));
  const at = l.findIndex((v, i) => Math.abs(v) + Math.abs(r[i]) > 0.002 * peak);
  return at < 0 ? [l, r] : [l.subarray(at), r.subarray(at)];
}

/** Per tick: the level of each side and the pitch against C-4, from the phase the sine gains from one tick to the next. */
function ticksOf([l, r]: Stereo, bpm: number): Tick[] {
  const tick = (2.5 / bpm) * SR, out: Tick[] = [];
  const probe = (x: Float32Array, from: number): { amp: number; phase: number } => {
    let re = 0, im = 0, sum = 0;
    const n = Math.floor(tick * 0.8), a = Math.floor(from + tick * 0.1);
    for (let i = 0; i < n; i++) {
      const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n), ph = (2 * Math.PI * HZ * (a + i)) / SR;
      re += w * (x[a + i] ?? 0) * Math.cos(ph); im -= w * (x[a + i] ?? 0) * Math.sin(ph); sum += w;
    }
    return { amp: (2 * Math.hypot(re, im)) / sum, phase: Math.atan2(im, re) };
  };
  let before: number | null = null;
  for (let from = 0; from + tick <= l.length; from += tick) {
    const L = probe(l, from), R = probe(r, from), loud = L.amp >= R.amp ? L : R;
    let cents = 0;
    if (before !== null && loud.amp > 1e-3) {
      let d = loud.phase - before;
      d -= 2 * Math.PI * Math.round(d / (2 * Math.PI));
      cents = 1200 * Math.log2(1 + (d * SR) / (tick * 2 * Math.PI * HZ));
    }
    before = loud.amp > 1e-3 ? loud.phase : null;
    out.push({ left: L.amp, right: R.amp, cents });
  }
  return out;
}

/** Largest difference of a side's level (of the loudest tick), and mean difference of the pitch in cents, between key and song. */
function difference(name: string, bpm: number): { level: number; cents: number; song: Tick[]; key: Tick[] } {
  const p = played.get(name)!, song = ticksOf(fromOnset(p.song), bpm), key = ticksOf(fromOnset(p.key), bpm);
  const loudest = (t: Tick[]): number => Math.max(...t.map((x) => Math.hypot(x.left, x.right)));
  const scale = loudest(song) / loudest(key);
  let level = 0, cents = 0, pitched = 0;
  for (let i = 0; i < Math.min(song.length, key.length); i++) {
    for (const side of ['left', 'right'] as const) level = Math.max(level, Math.abs(song[i][side] - key[i][side] * scale) / loudest(song));
    if (song[i].left + song[i].right > 0.05 * loudest(song)) { cents += Math.abs(song[i].cents - key[i].cents); pitched++; }
  }
  return { level, cents: cents / Math.max(1, pitched), song, key };
}

/**
 * Real samples: largest difference of a side's level per tick (of the loudest), the least likeness of the two waveforms
 * in a tick (of those with some level) and how far one runs from the other, in cents, and
 * `wobble`, how unevenly it does so (frames in one tick): a vibrato on one side only. A cut key ends somewhere within
 * the tick before the key-off, so that tick is left out.
 */
function waveforms(name: string, { bpm, offTick }: ModuleShape, cut = false): { level: number; alike: number; cents: number; wobble: number } {
  const p = played.get(name)!, [sl, sr] = fromOnset(p.song), [kl, kr] = fromOnset(p.key), tick = Math.round((2.5 / bpm) * SR);
  const ticks = Math.floor((Math.min(sl.length, kl.length) - 400) / tick);
  const compare = (from: number, d: number): number => {
    let a = 0, b = 0, ab = 0;
    for (let i = from; i < from + tick; i++) { const x = sl[i] + sr[i], y = (kl[i + d] ?? 0) + (kr[i + d] ?? 0); a += x * x; b += y * y; ab += x * y; }
    return a * b > 0 ? ab / Math.sqrt(a * b) : 0;
  };
  const song = [[], []] as number[][], key = [[], []] as number[][], fits: { t: number; alike: number; lag: number }[] = [];
  let lag = 0;
  for (let t = 0; t < ticks; t++) {
    const from = 200 + t * tick, reach = t === 0 ? 150 : 10;
    let alike = -1, best = lag;
    for (let d = lag - reach; d <= lag + reach; d++) { const c = compare(from, d); if (c > alike) { alike = c; best = d; } }
    lag = best;
    fits.push({ t, alike, lag });
    [sl, sr].forEach((x, i) => song[i].push(rms(x, from, from + tick)));
    [kl, kr].forEach((x, i) => key[i].push(rms(x, Math.max(0, from + lag), from + lag + tick)));
  }
  const loudest = Math.max(...song.flat()), power = (x: number[][]): number => Math.sqrt(x.flat().reduce((s, v) => s + v * v, 0));
  const scale = power(song) / power(key);
  const heard = fits.filter(({ t }) => !(cut && t === offTick - 1) && song[0][t] + song[1][t] > 0.05 * loudest), last = heard[heard.length - 1];
  const drift = (last.lag - heard[0].lag) / Math.max(1, last.t - heard[0].t);
  return {
    level: Math.max(...song.flatMap((side, i) => side.map((v, t) => (cut && t === offTick - 1 ? 0 : Math.abs(v - key[i][t] * scale))))) / loudest,
    alike: Math.min(...heard.map((f) => f.alike)),
    cents: 1200 * Math.log2(1 + Math.abs(last.lag - heard[0].lag) / (last.t * tick)),
    wobble: Math.max(...heard.slice(1).map((f, i) => Math.abs(f.lag - heard[i].lag - drift * (f.t - heard[i].t)))),
  };
}

// ── The cases ────────────────────────────────────────────────────────────────

const plain: ModuleShape = { offTick: 40, bpm: 125 };
const fast: ModuleShape = { offTick: 40, bpm: 155 };
const vol = env([[0, 64], [10, 20], [20, 48], [60, 0]], { sustainPoint: 2 });
const wobble = { type: 'sine', sweep: 0, depth: 15, rate: 20 } as const;
const flat = env([[0, 64], [10, 64]], { sustainPoint: 0 });

const COMPARED: Case[] = [
  { name: 'volume envelope with sustain and release', module: synthetic({ volumeEnvelope: vol }, plain), shape: plain, seconds: 1.8 },
  { name: 'the same with Polyphonic Mode off', module: synthetic({ volumeEnvelope: vol }, plain), shape: plain, seconds: 1.8, polyphonic: false },
  { name: 'fadeout after key-off', module: synthetic({ volumeEnvelope: flat, fadeout: 1000 }, plain), shape: plain, seconds: 1.8 },
  { name: 'fadeout at tempo 155', module: synthetic({ volumeEnvelope: vol, fadeout: 700 }, fast), shape: fast, seconds: 1.6 },
  { name: 'fadeout without a volume envelope', module: synthetic({ fadeout: 300 }, plain), shape: plain, seconds: 1.2, cut: true },
  { name: 'volume envelope loop, sustain inside it', module: synthetic({ volumeEnvelope: env([[0, 10], [6, 64], [12, 30], [18, 50]], { loopStartPoint: 1, loopEndPoint: 3, sustainPoint: 2 }), fadeout: 900 }, plain), shape: plain, seconds: 1.8 },
  { name: 'volume envelope loop left at key-off', module: synthetic({ volumeEnvelope: env([[0, 64], [8, 20], [16, 60], [50, 0]], { loopStartPoint: 1, loopEndPoint: 2, sustainPoint: 2 }) }, plain), shape: plain, seconds: 1.8 },
  { name: 'panning envelope loop', module: synthetic({ panningEnvelope: env([[0, 32], [10, 0], [30, 63], [40, 32]], { loopStartPoint: 0, loopEndPoint: 3 }) }, { ...plain, offTick: 70 }), shape: { ...plain, offTick: 70 }, seconds: 1.5, cut: true },
  { name: 'panning envelope that stays at its sustain point', module: synthetic({ volumeEnvelope: flat, fadeout: 500, panningEnvelope: env([[0, 32], [20, 60], [30, 0]], { sustainPoint: 1 }) }, plain), shape: plain, seconds: 2.3 },
  { name: 'panning envelope on a sample panned left', module: synthetic({ panningEnvelope: env([[0, 0], [20, 63], [40, 0]]) }, { ...plain, offTick: 60 }, [sine(true, { panning: 60 })]), shape: { ...plain, offTick: 60 }, seconds: 1.3, cut: true },
  { name: 'vibrato sine', module: synthetic({ autoVibrato: wobble }, plain), shape: plain, seconds: 0.9, cut: true },
  { name: 'vibrato square', module: synthetic({ autoVibrato: { ...wobble, type: 'square' } }, plain), shape: plain, seconds: 0.9, cut: true },
  { name: 'vibrato ramp down', module: synthetic({ autoVibrato: { ...wobble, type: 'rampDown' } }, plain), shape: plain, seconds: 0.9, cut: true },
  { name: 'vibrato ramp up', module: synthetic({ autoVibrato: { ...wobble, type: 'rampUp' } }, plain), shape: plain, seconds: 0.9, cut: true },
  { name: 'vibrato sweep, key-off after it', module: synthetic({ volumeEnvelope: flat, fadeout: 400, autoVibrato: { ...wobble, sweep: 20 } }, plain), shape: plain, seconds: 2.6 },
  { name: 'vibrato sweep, key-off within it', module: synthetic({ volumeEnvelope: flat, fadeout: 400, autoVibrato: { ...wobble, sweep: 80 } }, plain), shape: plain, seconds: 2.6 },
  { name: 'vibrato with Amiga periods', module: synthetic({ autoVibrato: wobble }, { ...plain, amiga: true }), shape: { ...plain, amiga: true }, seconds: 0.9, cut: true },
  { name: 'second sample of an instrument, panned right, Polyphonic Mode off', module: synthetic({}, plain, [sine(true, { panning: 0 }), sine(true, { panning: 200 })]), shape: plain, seconds: 1.2, polyphonic: false, cut: true },
];

const itVol = env([[0, 64], [3, 20], [6, 48], [20, 0]], { sustainPoint: 2 });
const itPan = env([[0, 32], [8, 64], [18, 0]]);
/** The .it's sample lasts 22 ticks. */
const short: ModuleShape = { offTick: 8, bpm: 125 };
const IT: Case[] = [
  { name: 'IT volume and panning envelope', module: itModule(0, itVol, itPan, short), shape: short, seconds: 0.8 },
  { name: 'IT fadeout without an envelope', module: itModule(60, null, null, short), shape: short, seconds: 0.8 },
  { name: 'IT envelope loop with fadeout', module: itModule(60, env([[0, 64], [3, 10], [6, 64]], { loopStartPoint: 0, loopEndPoint: 2 }), null, short), shape: short, seconds: 0.8 },
];

const REAL: Case[] = [...readXmInstrumentBodies(organic.buffer as ArrayBuffer)]
  .filter(([, b]) => b.volumeEnvelope.enabled || b.autoVibrato.depth > 0)
  .map(([id, b]) => ({ name: `Organic - Lez Rok, instrument ${id}`, module: xmModule(organic, id, fast), instrument: id, shape: fast, seconds: 2.6, cut: !b.volumeEnvelope.enabled }));

const LIVE: Case[] = [
  { name: 'edit', module: synthetic({ fadeout: 4000 }, { ...plain, offTick: 50 }), shape: { ...plain, offTick: 50 }, seconds: 1.4, during: [
    { at: 0.3, act: (h) => h.edit({ originalEnvelope: env([[0, 32], [300, 32]]) }) },
    { at: 0.6, act: (h) => h.edit({ originalEnvelope: env([[0, 0], [300, 0]]) }) },
    { at: 0.8, act: (h) => h.edit({ originalEnvelope: env([[0, 64], [300, 64]]) , panningEnvelope: env([[0, 0], [300, 0]]) }) },
  ] },
  { name: 'loop that would drone', module: synthetic({ volumeEnvelope: env([[0, 64], [10, 64], [20, 40]], { sustainPoint: 1 }) }, plain), shape: plain, seconds: 1.4 },
  { name: 'loop with an endless envelope', module: synthetic({ volumeEnvelope: env([[0, 64], [10, 30]], { loopStartPoint: 0, loopEndPoint: 1 }) }, plain), shape: plain, seconds: 1.2 },
  // Last: Stop brings the voices' volume back a tenth of a second later, by the wall clock.
  { name: 'retrigger', module: synthetic({ volumeEnvelope: flat, fadeout: 200 }, plain), shape: plain, seconds: 1.2, during: [{ at: 0.4, act: (h) => h.retrigger() }, { at: 1, act: (h) => h.stop() }] },
  { name: 'stop', module: synthetic({ volumeEnvelope: flat, fadeout: 20 }, { ...plain, offTick: 10 }), shape: { ...plain, offTick: 10 }, seconds: 1, during: [{ at: 0.6, act: (h) => h.stop() }] },
];

/** The Delay dialog with its own defaults, as the sample editor applies and stores it. */
const delay = async (instrument: InstrumentConfig): Promise<void> => {
  const { SAMPLE_EFFECTS, DELAY_KNOBS } = await import('@/components/instruments/sampleEffectKnobs');
  const { persistSampleBuffer } = await import('@lib/audio/persistSampleBuffer');
  const { getToneEngine } = await import('@engine/ToneEngine');
  const buffer = await getToneEngine().decodeAudioData(instrument.sample!.audioBuffer!.slice(0));
  const values = Object.fromEntries(Object.entries(DELAY_KNOBS).map(([k, knob]) => [k, knob.defaultValue]));
  await persistSampleBuffer(instrument, SAMPLE_EFFECTS.delay.run(buffer, { start: 0, end: buffer.length, loop: null }, values), 'Delay');
};
const drawEnvelope = (value: number) => async (instrument: InstrumentConfig): Promise<void> => {
  const { commitInstrumentMetadata } = await import('@lib/instruments/instrumentEdits');
  commitInstrumentMetadata(instrument.id, 'Volume Envelope', { originalEnvelope: env([[0, value], [324, value]]) });
};
/** Instrument 26 of the owner's song: a cymbal without a loop, envelopes off. */
const early: ModuleShape = { offTick: 8, bpm: 125 };
const cymbal = { module: xmModule(bytesOf(FLO), 26, early), instrument: 26, shape: early, seconds: 2 };
const EDITED: Case[] = [
  { name: 'cymbal', ...cymbal },
  { name: 'cymbal, envelope at half', ...cymbal, before: drawEnvelope(32) },
  { name: 'cymbal, envelope pulled down', ...cymbal, before: drawEnvelope(0) },
  { name: 'cymbal as a Sampler', ...cymbal, sampler: true },
  { name: 'cymbal as a Sampler, envelope at half', ...cymbal, sampler: true, before: drawEnvelope(32) },
  { name: 'cymbal as a Sampler, envelope pulled down', ...cymbal, sampler: true, before: drawEnvelope(0) },
  { name: 'cymbal with Delay, Polyphonic Mode on', ...cymbal, before: delay },
  { name: 'cymbal with Delay, Polyphonic Mode off', ...cymbal, before: delay, polyphonic: false },
];

describe('a key sounds as the same note in the song', () => {
  beforeAll(async () => {
    // @ts-expect-error -- untyped Emscripten worklet build
    mpt = await ((await import('../../../public/chiptune3/libopenmpt.worklet.js')).default as () => Promise<Mpt>)();
    await playKeys([...COMPARED, ...IT, ...REAL, ...EDITED, ...LIVE]);
  }, 300_000);

  it.each(COMPARED)('$name', ({ name, shape }) => {
    const { level, cents, song, key } = difference(name, shape.bpm);
    if (process.env.KEY_TICKS) process.stdout.write(`${name}: level ${level.toFixed(3)}, ${cents.toFixed(2)} cents\n${song.map((s, i) => [s.left, key[i]?.left, s.right, key[i]?.right, s.cents, key[i]?.cents].map((v) => v?.toFixed(3)).join(' ')).join('\n')}\n`);
    expect(level).toBeLessThan(0.03);
    expect(cents).toBeLessThan(0.6);
    expect(played.get(name)!.liveAtEnd).toBe(0);
  });

  it.each([...IT, ...REAL])('$name', ({ name, shape, cut }) => {
    const { level, alike, cents, wobble } = waveforms(name, shape, cut);
    if (process.env.KEY_TICKS) process.stdout.write(`${name}: level ${level.toFixed(3)}, alike ${alike.toFixed(3)}, ${cents.toFixed(2)} cents, wobble ${wobble.toFixed(1)}, live ${played.get(name)!.liveAtEnd}\n`);
    expect(level).toBeLessThan(0.05);
    expect(alike).toBeGreaterThan(0.95);
    expect(cents).toBeLessThan(4);
    expect(wobble).toBeLessThan(3);
    expect(played.get(name)!.liveAtEnd).toBe(0);
  });

  /** RMS of the key between two times after its press. */
  const heard = (name: string, from: number, to: number): number => rms(fromOnset(played.get(name)!.key)[0], Math.round(from * SR), Math.round(to * SR));

  it.each(['cymbal', 'cymbal as a Sampler'])('a volume envelope edited in the store is heard on the next key: %s', (name) => {
    const full = heard(name, 0.02, 0.14);
    expect(full).toBeGreaterThan(0.001);
    expect(heard(`${name}, envelope at half`, 0.02, 0.14) / full).toBeCloseTo(0.5, 1);
    expect(rms(played.get(`${name}, envelope pulled down`)!.key[0], 0, 2 * SR)).toBeLessThan(full * 0.001);
  });

  it.each(['on', 'off'])('the echoes of a Delay sound after the dry sample has ended and the key is up, Polyphonic Mode %s', (mode) => {
    const dry = fromOnset(played.get('cymbal')!.key)[0];
    let end = dry.length;
    while (end > 0 && Math.abs(dry[end - 1]) < 1e-5) end--;
    end /= SR;
    expect(end).toBeGreaterThan(0.3); // key-up is at 0.15: a one-shot plays to its end
    expect(end).toBeLessThan(1.5);
    expect(heard(`cymbal with Delay, Polyphonic Mode ${mode}`, end + 0.02, end + 0.2)).toBeGreaterThan(heard('cymbal', 0.02, 0.14) * 0.01);
  });

  const at = (name: string, seconds: number): Tick => ticksOf(fromOnset(played.get(name)!.key), 125)[Math.floor(seconds / 0.02)];

  it('an envelope drawn, pulled down and panned while the key is held is heard at once', () => {
    const plainLevel = at('edit', 0.2).left;
    expect(at('edit', 0.45).left / plainLevel).toBeCloseTo(0.5, 1);
    expect(at('edit', 0.72).left).toBeLessThan(plainLevel * 0.01);
    expect(at('edit', 0.92).left / plainLevel).toBeCloseTo(Math.SQRT2, 1);
    expect(at('edit', 0.92).right).toBeLessThan(plainLevel * 0.01);
    expect(played.get('edit')!.liveAtEnd).toBe(0);
  });

  it('a key pressed again while it fades starts over, and Stop ends it', () => {
    expect(at('retrigger', 0.6).left).toBeCloseTo(at('retrigger', 0.2).left, 2);
    expect(at('retrigger', 1.14).left).toBeLessThan(1e-3);
    expect(played.get('retrigger')!.liveAtEnd).toBe(0);
  });

  it('Stop ends a note that is fading', () => {
    expect(at('stop', 0.5).left).toBeGreaterThan(at('stop', 0.1).left * 0.9);
    expect(at('stop', 0.75).left).toBeLessThan(1e-3);
    expect(played.get('stop')!.liveAtEnd).toBe(0);
  });

  it.each(['loop that would drone', 'loop with an endless envelope'])('a released key does not hang: %s', (name) => {
    expect(at(name, 0.7).left).toBeGreaterThan(0.01);
    expect(at(name, 1.15).left).toBeLessThan(1e-3);
    expect(played.get(name)!.liveAtEnd).toBe(0);
  });
});
