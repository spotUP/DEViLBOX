/**
 * DJ render for the retro platform formats, each on the engine the tracker view plays it with:
 *  - KSS (MSX): game-music-emu (Gme.wasm), the same path as the console formats (renderWithConsole).
 *  - AY (ZXAYEMUL) and PT3: aylet (Aylet.wasm, AyletEngine). A PT3 module plays through the S.V. Bulba player in
 *    the .ay wrapper the C++ PT3 module builds (pt3Grid -> ay), exactly as the tracker loads it.
 *    Per-voice signal: one more aylet instance per AY channel runs in lock-step with only that channel audible
 *    (aylet_wasm_set_mute_mask before the load), as consoleRender does for single-mix emulators.
 *  - SC68 (Atari ST): sc68 (Sc68.wasm, Sc68Engine). Mix only: sc68_wasm_set_channel_gain only stores the gain
 *    (sc68_wrapper.c), so the wasm has no per-voice tap or mute to render a voice from.
 *  - SNDH (.snd/.sndh, Atari ST): PSG play (Psgplay.wasm, PsgplayEngine); one solo instance per YM channel.
 *  - SAP/RMT/TM8 (Atari 8-bit): ASAP (Asap.wasm, AsapEngine); one solo instance per POKEY voice.
 *  - MDX (X68000): mdxmini (Mdxmini.wasm, MdxminiEngine); one solo instance per YM2151 track.
 *  - PMD (.m/.m2/.mz/.pmd, PC-98): pmdmini (Pmdmini.wasm, PmdminiEngine). Mix only: no mute in the wasm.
 * Every other retro extension throws a "not yet rendered" error naming the format.
 */
import {
  ChannelScopeTrackBuilder, ChannelStemsBuilder,
  type ChannelScopeTrack, type MonoStem,
} from '@/engine/dj/channelScopeTrack';
import { pt3Grid } from '@/engine/pt3/pt3EditWasm';
import { isSNDHFormat } from '@/lib/import/formats/SNDHParser';
import { isSc68Format } from '@/lib/import/formats/Sc68Parser';
import { renderWithConsole } from './consoleRender';

export interface RetroRenderResult {
  left: Float32Array;
  right: Float32Array;
  sampleRate: number;
  channelScopes?: ChannelScopeTrack;
  monoStems?: MonoStem[];
}

const AY_RATE = 44100;
/** sc68_wasm_init fixes the rate at 48000 (sc68_wrapper.c). */
const SC68_RATE = 48000;
const CHUNK = 4096;
/** The play length when the engine gives none (game-music-emu's own default, consoleRender). */
const DEFAULT_SECONDS = 150;
const END_SILENCE_SECONDS = 4;
const AY_VOICES = 3;
const PSG_RATE = 44100;
const YM_VOICES = 3;
const ASAP_RATE = 44100;
const MDX_RATE = 44100;
const MDX_FM_VOICES = 8;
const PMD_RATE = 44100;

interface AyletModule {
  HEAPU8: Uint8Array; HEAPF32: Float32Array;
  _malloc(n: number): number; _free(p: number): void;
  _aylet_wasm_init(rate: number): void;
  _aylet_wasm_load(p: number, n: number, track: number): number;
  _aylet_wasm_render(out: number, frames: number): number;
  _aylet_wasm_set_mute_mask(mask: number): void;
  _aylet_wasm_is_finished(): number;
  _aylet_wasm_stop(): void;
}

interface Sc68Module {
  HEAPU8: Uint8Array; HEAPF32: Float32Array;
  _malloc(n: number): number; _free(p: number): void;
  _sc68_wasm_init(p: number, n: number): number;
  _sc68_wasm_render(out: number, frames: number): number;
  _sc68_wasm_stop(): void;
}

interface PsgplayModule {
  HEAPU8: Uint8Array; HEAPF32: Float32Array;
  _malloc(n: number): number; _free(p: number): void;
  _psgplay_wasm_load(p: number, n: number, track: number, rate: number): number;
  _psgplay_wasm_render(out: number, frames: number): number;
  _psgplay_wasm_set_mute_mask(mask: number): void;
  _psgplay_wasm_free(): void;
}

interface AsapModule {
  HEAPU8: Uint8Array;
  _malloc(n: number): number; _free(p: number): void;
  _asap_wasm_init(rate: number): number;
  _asap_wasm_load(p: number, n: number, name: number): number;
  _asap_wasm_render(out: number, frames: number): number;
  _asap_wasm_get_channels(): number;
  _asap_wasm_get_songs(): number;
  _asap_wasm_play_song(song: number): number;
  _asap_wasm_mute_channels(mask: number): void;
  _asap_wasm_stop(): void;
}

interface MdxminiModule {
  HEAPU8: Uint8Array; HEAPF32: Float32Array;
  _malloc(n: number): number; _free(p: number): void;
  _mdxmini_wasm_init(rate: number): void;
  _mdxmini_wasm_load(p: number, n: number): number;
  _mdxmini_wasm_render(out: number, frames: number): number;
  _mdxmini_wasm_set_mute_mask(mask: number): void;
  _mdxmini_wasm_stop(): void;
}

interface PmdminiModule {
  HEAPU8: Uint8Array;
  _malloc(n: number): number; _free(p: number): void;
  _pmdmini_wasm_init(rate: number): void;
  _pmdmini_wasm_load(p: number, n: number): number;
  _pmdmini_wasm_render(out: number, frames: number): void;
  _pmdmini_wasm_get_length(): number;
  _pmdmini_wasm_is_playing(): number;
  _pmdmini_wasm_stop(): void;
}

const files = new Map<string, Promise<{ js: string; wasm: ArrayBuffer }>>();

/** An Emscripten MODULARIZE build from public/<dir>, one fresh instance (own globals) per call. */
async function instantiate<T>(dir: string, name: string): Promise<T> {
  const base = import.meta.env.BASE_URL || '/';
  const get = (f: string) => fetch(`${base}${dir}/${f}`).then((r) => { if (!r.ok) throw new Error(`${f}: HTTP ${r.status}`); return r; });
  let p = files.get(dir);
  if (!p) {
    p = Promise.all([get(`${name}.js`).then((r) => r.text()), get(`${name}.wasm`).then((r) => r.arrayBuffer())])
      .then(([js, wasm]) => ({ js, wasm }));
    files.set(dir, p);
  }
  const { js, wasm } = await p;
  const factory = new Function(`${js}\nreturn create${name};`)() as (cfg: object) => Promise<T>;
  // Asap.wasm and Mdxmini.wasm export no HEAP views on Module (Sc68/Pmdmini now do): take the instance's memory, read the views per access.
  let memory: WebAssembly.Memory | null = null;
  const m = await factory({
    wasmBinary: wasm.slice(0), print() {}, printErr() {},
    instantiateWasm(imports: WebAssembly.Imports, done: (i: WebAssembly.Instance, mod: WebAssembly.Module) => void) {
      void WebAssembly.instantiate(wasm.slice(0), imports).then((r) => {
        const mem = r.instance.exports.memory;
        if (mem instanceof WebAssembly.Memory) memory = mem;
        done(r.instance, r.module);
      });
      return {};
    },
  }) as T & { HEAPU8?: Uint8Array; HEAPF32?: Float32Array };
  if (!m.HEAPU8 && memory) {
    const mem: WebAssembly.Memory = memory;
    Object.defineProperty(m, 'HEAPU8', { get: () => new Uint8Array(mem.buffer) });
    Object.defineProperty(m, 'HEAPF32', { get: () => new Float32Array(mem.buffer) });
  }
  return m;
}

function concat(chunks: { left: Float32Array; right: Float32Array }[], total: number) {
  const left = new Float32Array(total), right = new Float32Array(total);
  let o = 0;
  for (const c of chunks) { left.set(c.left, o); right.set(c.right, o); o += c.left.length; }
  return { left, right };
}

/**
 * One engine instance as the render loop sees it: `render` fills `out` with interleaved stereo float and returns the
 * frames written (0 = the song ended). `voices` is how many solo instances a voice mask can give (0 = mix only).
 */
interface RetroPlayer { voices: number; render(out: Float32Array, frames: number): number; close(): void }
/** Opens one instance; `mask` = the audible voices (bit N = voice N), all ones for the mix. */
type OpenRetro = (mask: number) => Promise<RetroPlayer>;

/** Copy `frames` interleaved stereo int16 at `ptr` into `out` as float. */
function s16ToFloat(heap: Uint8Array, ptr: number, frames: number, out: Float32Array): void {
  const s = new Int16Array(heap.buffer, ptr, frames * 2);
  for (let i = 0; i < frames * 2; i++) out[i] = s[i] / 32768;
}

/**
 * The shared render loop: the mix instance and, when stems are possible, one lock-step solo instance per voice
 * (as consoleRender does for single-mix emulators). Stops at the song end, `maxSeconds`, or END_SILENCE_SECONDS of silence.
 */
async function renderLockStep(
  engine: string, rate: number, open: OpenRetro, filename: string,
  postProgress: (p: number) => void, maxSeconds: number, withStems: boolean,
): Promise<RetroRenderResult> {
  const mix = await open(0xffffffff);
  const solos: RetroPlayer[] = [];
  try {
    for (let v = 0; v < mix.voices; v++) solos.push(await open(1 << v));
    postProgress(10);
    const voices = solos.length;
    const scopes = voices ? new ChannelScopeTrackBuilder(voices, rate) : null;
    const stems = voices && withStems ? new ChannelStemsBuilder(voices) : null;
    const maxFrames = Math.floor(rate * Math.min(maxSeconds, DEFAULT_SECONDS));
    const buf = new Float32Array(CHUNK * 2);
    const soloBufs = solos.map(() => new Float32Array(CHUNK * 2));
    const chunks: { left: Float32Array; right: Float32Array }[] = [];
    let total = 0, lastSound = -1;
    while (total < maxFrames) {
      const n = mix.render(buf, Math.min(CHUNK, maxFrames - total));
      if (n <= 0) break;
      const left = new Float32Array(n), right = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        left[i] = buf[2 * i]; right[i] = buf[2 * i + 1];
        if (left[i] !== 0 || right[i] !== 0) lastSound = total + i;
      }
      chunks.push({ left, right });
      solos.forEach((s, v) => { const b = soloBufs[v]; const got = Math.max(0, s.render(b, n)); b.fill(0, got * 2, n * 2); });
      scopes?.push(n, (ch, i) => 0.5 * (soloBufs[ch][2 * i] + soloBufs[ch][2 * i + 1]));
      stems?.push(n, (ch, i) => soloBufs[ch][2 * i], (ch, i) => soloBufs[ch][2 * i + 1]);
      total += n;
      if (total % (rate * 5) < n) postProgress(Math.min(80, 15 + (total / maxFrames) * 65));
      if (lastSound >= 0 && total - lastSound > rate * END_SILENCE_SECONDS) break;
    }
    if (lastSound < 0) throw new Error(`${engine} rendered only silence for ${filename}`);
    postProgress(85);
    const channelScopes = scopes?.finish();
    const monoStems = stems ? stems.finishMono(total) : undefined;
    console.log(`[DJRenderWorker/${engine}] ${filename}: ${voices ? `${voices} solo instances` : 'mix only'}, ${total} frames, ${monoStems?.length ?? 0} mono stems`);
    return { ...concat(chunks, total), sampleRate: rate, channelScopes, monoStems };
  } finally {
    mix.close();
    solos.forEach((s) => s.close());
  }
}

/** Copy `bytes` into the module heap; the caller frees the pointer. */
function heapCopy(m: { HEAPU8: Uint8Array; _malloc(n: number): number }, bytes: Uint8Array): number {
  const p = m._malloc(bytes.length);
  m.HEAPU8.set(bytes, p);
  return p;
}

function openAylet(ay: Uint8Array, track: number, filename: string): OpenRetro {
  return async (mask) => {
    const m = await instantiate<AyletModule>('aylet', 'Aylet');
    m._aylet_wasm_init(AY_RATE);
    m._aylet_wasm_set_mute_mask(mask >>> 0);
    const data = heapCopy(m, ay);
    const rc = m._aylet_wasm_load(data, ay.length, track);
    if (rc !== 0) { m._free(data); throw new Error(`aylet could not load ${filename}: code ${rc}`); }
    const out = m._malloc(CHUNK * 2 * 4);
    return {
      voices: AY_VOICES,
      render(o, n) {
        if (m._aylet_wasm_is_finished()) return 0;
        m._aylet_wasm_render(out, n);
        o.set(m.HEAPF32.subarray(out >> 2, (out >> 2) + n * 2));
        return n;
      },
      close() { m._aylet_wasm_stop(); m._free(data); m._free(out); },
    };
  };
}

async function openSc68(bytes: Uint8Array, filename: string): Promise<RetroPlayer> {
  const m = await instantiate<Sc68Module>('sc68', 'Sc68');
  const data = heapCopy(m, bytes);
  const out = m._malloc(CHUNK * 2 * 4);
  const rc = m._sc68_wasm_init(data, bytes.length);
  if (rc !== 0) { m._free(data); m._free(out); throw new Error(`sc68 could not load ${filename}: code ${rc}`); }
  // shortcut: sc68_wasm_render loops the track forever and the wasm exposes no length; the render stops at
  // DEFAULT_SECONDS or after END_SILENCE_SECONDS of silence. Export the track time from sc68_wrapper.c to cut at the end.
  return {
    voices: 0, // sc68_wasm_set_channel_gain only stores the gain: no per-voice tap or mute
    render(o, n) {
      let done = 0;
      while (done < n) {
        const got = m._sc68_wasm_render(out, Math.min(512, n - done)); // the wrapper renders at most 512 per call
        if (got <= 0) break;
        o.set(m.HEAPF32.subarray(out >> 2, (out >> 2) + got * 2), done * 2);
        done += got;
      }
      return done;
    },
    close() { m._sc68_wasm_stop(); m._free(data); m._free(out); },
  };
}

/** SNDH (raw or ICE!-packed) on PSG play, as PsgplayEngine. `track` 1-based, 0 = the file's default subtune. */
function openPsgplay(bytes: Uint8Array, track: number, filename: string): OpenRetro {
  return async (mask) => {
    const m = await instantiate<PsgplayModule>('psgplay', 'Psgplay');
    const data = heapCopy(m, bytes);
    const rc = m._psgplay_wasm_load(data, bytes.length, track, PSG_RATE);
    m._free(data);
    if (rc <= 0) throw new Error(`psgplay could not load ${filename}: code ${rc}`);
    m._psgplay_wasm_set_mute_mask(mask >>> 0);
    const out = m._malloc(CHUNK * 2 * 4);
    return {
      voices: YM_VOICES,
      render(o, n) {
        const got = m._psgplay_wasm_render(out, n);
        if (got > 0) o.set(m.HEAPF32.subarray(out >> 2, (out >> 2) + got * 2));
        return got;
      },
      close() { m._psgplay_wasm_free(); m._free(out); },
    };
  };
}

/** SAP and the other Atari 8-bit formats on ASAP, as AsapEngine (it picks the format by the file name). */
function openAsap(bytes: Uint8Array, song: number, filename: string): OpenRetro {
  return async (mask) => {
    const m = await instantiate<AsapModule>('asap', 'Asap');
    m._asap_wasm_init(ASAP_RATE);
    const data = heapCopy(m, bytes);
    const name = heapCopy(m, new TextEncoder().encode(`${filename}\0`));
    const ok = m._asap_wasm_load(data, bytes.length, name);
    m._free(data); m._free(name);
    if (!ok) throw new Error(`ASAP could not load ${filename}`);
    if (song > 0 && song < m._asap_wasm_get_songs()) m._asap_wasm_play_song(song);
    m._asap_wasm_mute_channels(mask & 0xff);
    const out = m._malloc(CHUNK * 2 * 2);
    return {
      voices: 4 * Math.max(1, m._asap_wasm_get_channels()), // four POKEY voices per POKEY
      render(o, n) {
        const got = m._asap_wasm_render(out, n);
        if (got > 0) s16ToFloat(m.HEAPU8, out, got, o);
        return got;
      },
      close() { m._asap_wasm_stop(); m._free(out); },
    };
  };
}

/** MDX on mdxmini, as MdxminiEngine. */
function openMdxmini(bytes: Uint8Array, filename: string): OpenRetro {
  return async (mask) => {
    const m = await instantiate<MdxminiModule>('mdxmini', 'Mdxmini');
    m._mdxmini_wasm_init(MDX_RATE);
    const data = heapCopy(m, bytes);
    const rc = m._mdxmini_wasm_load(data, bytes.length);
    m._free(data);
    if (rc !== 0) throw new Error(`mdxmini could not load ${filename}: code ${rc}`);
    m._mdxmini_wasm_set_mute_mask(mask >>> 0);
    const out = m._malloc(CHUNK * 2 * 4);
    return {
      // shortcut: the eight YM2151 tracks only; the PCM tracks 8-15 need the .pdx companion, which the DJ render does not get.
      voices: MDX_FM_VOICES,
      render(o, n) {
        const got = m._mdxmini_wasm_render(out, n);
        if (got > 0) o.set(m.HEAPF32.subarray(out >> 2, (out >> 2) + got * 2));
        return got;
      },
      close() { m._mdxmini_wasm_stop(); m._free(out); },
    };
  };
}

/** PMD (PC-98) on pmdmini, as PmdminiEngine. Mix only: the wasm has no mute or per-voice tap. */
async function openPmdmini(bytes: Uint8Array, filename: string): Promise<RetroPlayer> {
  const m = await instantiate<PmdminiModule>('pmdmini', 'Pmdmini');
  m._pmdmini_wasm_init(PMD_RATE);
  const data = heapCopy(m, bytes); // music_load2 reads the buffer at load; freed on close to be safe
  const rc = m._pmdmini_wasm_load(data, bytes.length);
  if (rc !== 0) { m._free(data); throw new Error(`pmdmini could not load ${filename}: code ${rc}`); }
  const lengthFrames = m._pmdmini_wasm_get_length() * PMD_RATE; // 0 when pmdmini cannot tell
  const out = m._malloc(CHUNK * 2 * 2);
  let played = 0;
  return {
    voices: 0,
    render(o, n) {
      if (!m._pmdmini_wasm_is_playing() || (lengthFrames > 0 && played >= lengthFrames)) return 0;
      m._pmdmini_wasm_render(out, n);
      s16ToFloat(m.HEAPU8, out, n, o);
      played += n;
      return n;
    },
    close() { m._pmdmini_wasm_stop(); m._free(data); m._free(out); },
  };
}

/** Render a retro platform file once on its tracker engine: the stereo mix and, where the engine allows, one scope and stem per voice. */
export async function renderWithRetro(
  fileBuffer: ArrayBuffer,
  filename: string,
  subsong: number,
  postProgress: (progress: number) => void,
  maxSeconds = 600,
  withStems = true,
): Promise<RetroRenderResult> {
  const ext = filename.split('.').pop()?.toLowerCase() ?? '';
  const bytes = new Uint8Array(fileBuffer);
  const lockStep = (engine: string, rate: number, open: OpenRetro) =>
    renderLockStep(engine, rate, open, filename, postProgress, maxSeconds, withStems);
  switch (ext) {
    case 'kss': return renderWithConsole(fileBuffer, filename, subsong, postProgress, maxSeconds, withStems);
    case 'ay': case 'emul': case 'amad': case 'strc': return lockStep('aylet', AY_RATE, openAylet(bytes, subsong > 0 ? subsong : -1, filename)); // negative = the file's FirstSong
    case 'pt3': return lockStep('aylet', AY_RATE, openAylet(new Uint8Array((await pt3Grid(bytes)).ay), -1, filename));
    case 'sc68': case 'snd': case 'sndh':
      // The tracker's routing, by content (AmigaFormatParsers): SNDH on PSG play, an SC68 container on sc68.
      if (isSNDHFormat(fileBuffer)) return lockStep('psgplay', PSG_RATE, openPsgplay(bytes, subsong > 0 ? subsong + 1 : 0, filename));
      if (isSc68Format(fileBuffer)) return lockStep('sc68', SC68_RATE, () => openSc68(bytes, filename));
      throw new Error(`${filename} is neither SNDH nor an SC68 container: not rendered in the DJ renderer (use the main tracker)`);
    case 'sap': case 'rmt': case 'tm8': return lockStep('asap', ASAP_RATE, openAsap(bytes, subsong, filename));
    case 'mdx': return lockStep('mdxmini', MDX_RATE, openMdxmini(bytes, filename));
    case 'm': case 'm2': case 'mz': case 'pmd': return lockStep('pmdmini', PMD_RATE, () => openPmdmini(bytes, filename));
    default: throw new Error(`.${ext} (${filename}) is not yet rendered in the DJ renderer: no retro engine wired for it (use the main tracker)`);
  }
}
