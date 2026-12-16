/**
 * Reads the DUB-1 engine's parameter table, pieces and generator events out of Fm1Dub.wasm.
 * One path for the editor (fetch) and the tests (fs): the caller supplies the module JS text and the wasm bytes.
 * The generator runs the engine's own arrangement (en_render with the MIDI tap) inside the module; TypeScript only
 * reads the captured events back.
 */

export interface Fm1DubWasmParam {
  name: string;
  min: number;
  max: number;
  def: number;
  /** Value labels from en_param_text, only for short ranges whose text is not the plain number */
  choices?: string[];
}

export interface Fm1DubPiece {
  name: string;
  params: number[];
  pool: number;
}

/** Event kinds captured by the shim's en_midi_out tap */
export const FM1DUB_EV = { chord: 0, ping: 1, bassOn: 2, bassOff: 3, drum: 4, chordOff: 5, fader: 6, param: 8 } as const;

export interface Fm1DubEvent {
  /** Engine sample frame at 44100 Hz */
  time: number;
  kind: number;
  note: number;
  vel: number;
  /** Ping: bell loop 0..3. Drum: drum index 0..4 (kick, shaker, open hat, rim, clap). Fader: unused (the part is
   * `note`, 0..5 chord, pings, bass, kick, hats+rim+clap, noise; its gain 0..127 is `vel`). Chord: 1 when the stab was
   * thrown into the echo. Param: a parameter the song moved, `note` its index in `params`, `arg` its new value (signed):
   * the Song params from `index.songFirst` (cutoff, echo send, noise echo, arc, arc depth, throw) and the glide targets */
  arg: number;
}

export interface Fm1DubSong {
  events: Fm1DubEvent[];
  /** Engine frames rendered */
  frames: number;
}

export interface Fm1DubWasmData {
  params: Fm1DubWasmParam[];
  pieces: Fm1DubPiece[];
  index: {
    tempo: number; root: number; mode: number; songMode: number; intro: number; main: number; outro: number;
    /** The chord's cutoff knob around the piece's own (P_CCUT), what the Song-mode filter sweep moves */
    chordCutoff: number;
    /** The first Song param (Song Cutoff); then Echo Send, Noise Echo, Arc, Arc Depth, Throw: the song state the
     * generator moves, exposed as knobs so lanes can replay it */
    songFirst: number;
  };
  paramText(i: number, v: number): string;
  /** Runs one piece in song mode; yields to the caller every chunk so a UI thread stays responsive. `intro` is the
   * Intro knob (P_SINTRO, 8 bars a step, 0 = no intro); omitted, the piece's own */
  generate(piece: number, seed: number, maxBars: number, intro?: number): Promise<Fm1DubSong>;
}

interface Fm1DubModule {
  _fm1dub_create(sampleRate: number): number;
  _fm1dub_num_params(): number;
  _fm1dub_param_name(i: number): number;
  _fm1dub_param_min(i: number): number;
  _fm1dub_param_max(i: number): number;
  _fm1dub_param_default(i: number): number;
  _fm1dub_param_text(i: number, v: number): number;
  _fm1dub_param_index(which: number): number;
  _fm1dub_num_pieces(): number;
  _fm1dub_piece_name(i: number): number;
  _fm1dub_piece_param(i: number, p: number): number;
  _fm1dub_piece_pool(i: number): number;
  _fm1dub_gen_start(piece: number, seed: number, maxBars: number, intro: number): number;
  _fm1dub_gen_step(frames: number): number;
  _fm1dub_gen_count(): number;
  _fm1dub_gen_time(i: number): number;
  _fm1dub_gen_kind(i: number): number;
  _fm1dub_gen_note(i: number): number;
  _fm1dub_gen_vel(i: number): number;
  _fm1dub_gen_arg(i: number): number;
  _fm1dub_gen_samples(): number;
  UTF8ToString(ptr: number): string;
}

type Fm1DubFactory = (opts: { wasmBinary: ArrayBuffer | Uint8Array }) => Promise<Fm1DubModule>;

const CHOICE_RANGE = 32;
/** About 1.5 s of engine time per chunk */
const GEN_CHUNK = 65536;

export async function readFm1DubWasmData(jsCode: string, wasmBinary: ArrayBuffer | Uint8Array): Promise<Fm1DubWasmData> {
  const factory = new Function(`${jsCode}\nreturn createFm1Dub;`)() as Fm1DubFactory;
  const m = await factory({ wasmBinary });
  if (m._fm1dub_create(44100) !== 0) throw new Error('fm1dub_create failed');
  const paramText = (i: number, v: number): string => m.UTF8ToString(m._fm1dub_param_text(i, v));
  const n = m._fm1dub_num_params();
  const params: Fm1DubWasmParam[] = [];
  for (let i = 0; i < n; i++) {
    const min = m._fm1dub_param_min(i);
    const max = m._fm1dub_param_max(i);
    const param: Fm1DubWasmParam = { name: m.UTF8ToString(m._fm1dub_param_name(i)), min, max, def: m._fm1dub_param_default(i) };
    if (max - min < CHOICE_RANGE) {
      const labels: string[] = [];
      for (let v = min; v <= max; v++) labels.push(paramText(i, v));
      if (labels.some((t, k) => t.trim() !== String(min + k))) param.choices = labels;
    }
    params.push(param);
  }
  const pieces: Fm1DubPiece[] = [];
  for (let p = 0; p < m._fm1dub_num_pieces(); p++) {
    const values: number[] = [];
    for (let i = 0; i < n; i++) values.push(m._fm1dub_piece_param(p, i));
    pieces.push({ name: m.UTF8ToString(m._fm1dub_piece_name(p)), params: values, pool: m._fm1dub_piece_pool(p) });
  }
  const ix = (w: number) => m._fm1dub_param_index(w);
  const index = { tempo: ix(0), root: ix(1), mode: ix(2), songMode: ix(3), intro: ix(4), main: ix(5), outro: ix(6), chordCutoff: ix(7), songFirst: ix(8) };

  let busy = false;
  const generate = async (piece: number, seed: number, maxBars: number, intro = -1): Promise<Fm1DubSong> => {
    if (busy) throw new Error('DUB-1 generator already running');
    busy = true;
    try {
      // A fresh instance per song: the engine keeps delay lines, clocks and song state across runs that en_init does
      // not reset, so a reused instance gives a different song for the same piece, seed and bars.
      const g = await factory({ wasmBinary });
      if (g._fm1dub_create(44100) !== 0) throw new Error('fm1dub_create failed');
      g._fm1dub_gen_start(piece, seed, maxBars, intro);
      while (!g._fm1dub_gen_step(GEN_CHUNK)) await new Promise<void>((r) => setTimeout(r, 0));
      const events: Fm1DubEvent[] = [];
      for (let i = 0; i < g._fm1dub_gen_count(); i++) {
        events.push({ time: g._fm1dub_gen_time(i), kind: g._fm1dub_gen_kind(i), note: g._fm1dub_gen_note(i),
          vel: g._fm1dub_gen_vel(i), arg: g._fm1dub_gen_arg(i) });
      }
      return { events, frames: g._fm1dub_gen_samples() };
    } finally {
      busy = false;
    }
  };
  return { params, pieces, index, paramText, generate };
}

let browserData: Promise<Fm1DubWasmData> | null = null;

/** Cached; the editor's table and the generator share one module instance on the main thread */
export function loadFm1DubWasmData(): Promise<Fm1DubWasmData> {
  if (!browserData) {
    const baseUrl = import.meta.env.BASE_URL || '/';
    browserData = Promise.all([
      fetch(`${baseUrl}fm1dub/Fm1Dub.js`).then(r => r.text()),
      fetch(`${baseUrl}fm1dub/Fm1Dub.wasm`).then(r => r.arrayBuffer()),
    ]).then(([js, wasm]) => readFm1DubWasmData(js, wasm));
    browserData.catch(() => { browserData = null; });
  }
  return browserData;
}
