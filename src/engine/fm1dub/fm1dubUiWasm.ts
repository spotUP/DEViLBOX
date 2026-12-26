/**
 * DUB-1 screen module (public/fm1dub-ui, built from fm1dub-ui-wasm/): upstream's firmware UI and device loop,
 * silent. It draws the device's own 240x240 screen and owns its pages; the sound stays on the fm1dub engine.
 * One path for the editor (fetch) and the tests (fs): the caller supplies the module JS text and the wasm bytes.
 */

export const FM1DUB_SCREEN = 240;

/** plat.h button order: the bit index of each button in the held mask */
export const FM1DUB_BUTTONS = [
  'FX', 'SEL', 'ENV', 'LFO', 'EDIT', 'GLO', 'HOME', 'SAVE', 'ARP', 'SEQ', 'PLAY', 'REC', 'OCT-', 'OCT+',
] as const;
export type Fm1DubButton = (typeof FM1DUB_BUTTONS)[number];

/** plat.h encoder roles (web_enc) */
export const FM1DUB_ENC = { select: 0, algorithm: 1, preset: 2, k1: 3, k2: 4, k3: 5, k4: 6 } as const;
export const FM1DUB_NKEYS = 27;

interface Fm1DubUiRaw {
  HEAPU8: Uint8Array;
  HEAPU16: Uint16Array;
  HEAPU32: Uint32Array;
  _fm1dub_ui_num_params(): number;
  _fm1dub_ui_boot(): void;
  _fm1dub_ui_tick(ms: number): void;
  _fm1dub_ui_par_get(k: number): number;
  _fm1dub_ui_par_set(k: number, v: number): void;
  _fm1dub_ui_changed(): number;
  _fm1dub_ui_changed_buf(): number;
  _fm1dub_ui_key_note(k: number): number;
  _fm1dub_ui_commands(): number;
  _fm1dub_ui_commands_buf(): number;
  _fm1dub_ui_playing(): number;
  _fm1dub_ui_hits(layer: number): number;
  _fm1dub_ui_stop(): void;
  _web_buttons(mask: number): void;
  _web_keys(mask: number): void;
  _web_enc(role: number, n: number): void;
  _web_fb(): number;
  _web_blits(): number;
  _web_lit_buttons(): number;
  _web_lit_keys(): number;
  _web_cpu(): number;
  _web_set_buf(): number;
  _web_set_load(n: number): number;
}

type Fm1DubUiFactory = (opts: { wasmBinary: ArrayBuffer | Uint8Array }) => Promise<Fm1DubUiRaw>;

export interface Fm1DubUi {
  numParams: number;
  boot(): void;
  tick(ms: number): void;
  parGet(k: number): number;
  parSet(k: number, v: number): void;
  /** params the firmware changed since the last call, with their new values */
  changed(): Array<[index: number, value: number]>;
  buttons(mask: number): void;
  keys(mask: number): void;
  /** the MIDI note of key k (0 the lowest, F3), -1 while the firmware's page uses the keys as controls */
  keyNote(k: number): number;
  enc(role: number, detents: number): void;
  /** frames drawn so far: redraw the canvas only when it moves */
  blits(): number;
  /** the screen as RGBA, 240*240*4 bytes */
  screenRGBA(out: Uint8ClampedArray): void;
  litButtons(): number;
  litKeys(): number;
  cpu(): number;
  /** a SET's .dub1 bytes into the pieces: 0 loaded, 1 loaded but not saved, < 0 refused */
  loadSet(bytes: Uint8Array): number;
  /** the panel's commands since the last call, as the words Fm1DubSynth.panelCommands takes */
  commands(): number[];
  playing(): boolean;
  /** the notes the silent engine struck so far, by layer (0 to 4, 0 the kick) */
  hits(layer: number): number;
  /** put the screen's sequencer to rest: the sound was stopped elsewhere */
  stop(): void;
}

const SET_MAX = 16128;   // PLAT_FS_MAX: web_set_load's buffer

export async function createFm1DubUi(jsCode: string, wasmBinary: ArrayBuffer | Uint8Array): Promise<Fm1DubUi> {
  const factory = new Function(`${jsCode}\nreturn createFm1DubUI;`)() as Fm1DubUiFactory;
  const m = await factory({ wasmBinary });
  const numParams = m._fm1dub_ui_num_params();
  return {
    numParams,
    boot: () => m._fm1dub_ui_boot(),
    tick: (ms) => m._fm1dub_ui_tick(ms),
    parGet: (k) => m._fm1dub_ui_par_get(k),
    parSet: (k, v) => m._fm1dub_ui_par_set(k, Math.round(v)),
    changed: () => {
      const n = m._fm1dub_ui_changed();
      const base = m._fm1dub_ui_changed_buf() >> 1;
      const out: Array<[number, number]> = [];
      for (let i = 0; i < n; i++) {
        const k = m.HEAPU16[base + i];
        out.push([k, m._fm1dub_ui_par_get(k)]);
      }
      return out;
    },
    buttons: (mask) => m._web_buttons(mask >>> 0),
    keys: (mask) => m._web_keys(mask >>> 0),
    keyNote: (k) => m._fm1dub_ui_key_note(k),
    enc: (role, n) => m._web_enc(role, n | 0),
    blits: () => m._web_blits(),
    screenRGBA: (out) => {
      // RGB565, byte-swapped as the LCD takes it (upstream index.html drawScreen)
      const fb = m._web_fb();
      const px = m.HEAPU8;
      for (let i = 0, j = 0; i < FM1DUB_SCREEN * FM1DUB_SCREEN; i++, j += 4) {
        const p = (px[fb + 2 * i] << 8) | px[fb + 2 * i + 1];
        out[j] = (((p >> 11) & 31) * 255) / 31;
        out[j + 1] = (((p >> 5) & 63) * 255) / 63;
        out[j + 2] = ((p & 31) * 255) / 31;
        out[j + 3] = 255;
      }
    },
    commands: () => {
      const n = m._fm1dub_ui_commands();
      const base = m._fm1dub_ui_commands_buf() >> 2;
      return Array.from(m.HEAPU32.subarray(base, base + n));
    },
    playing: () => m._fm1dub_ui_playing() !== 0,
    hits: (layer) => m._fm1dub_ui_hits(layer),
    stop: () => m._fm1dub_ui_stop(),
    litButtons: () => m._web_lit_buttons() >>> 0,
    litKeys: () => m._web_lit_keys() >>> 0,
    cpu: () => m._web_cpu(),
    loadSet: (bytes) => {
      if (bytes.length < 44 || bytes.length > SET_MAX) return -100;
      m.HEAPU8.set(bytes, m._web_set_buf());
      return m._web_set_load(bytes.length);
    },
  };
}

export async function loadFm1DubUi(): Promise<Fm1DubUi> {
  const baseUrl = import.meta.env.BASE_URL || '/';
  const [js, wasm] = await Promise.all([
    fetch(`${baseUrl}fm1dub-ui/Fm1DubUI.js`).then(r => r.text()),
    fetch(`${baseUrl}fm1dub-ui/Fm1DubUI.wasm`).then(r => r.arrayBuffer()),
  ]);
  return createFm1DubUi(js, wasm);
}

export interface Fm1DubReadySet { file: string; name: string; pieces: string[]; about?: string }

export async function loadFm1DubReadySets(): Promise<Fm1DubReadySet[]> {
  const baseUrl = import.meta.env.BASE_URL || '/';
  return fetch(`${baseUrl}fm1dub-ui/sets/sets.json`).then(r => r.json() as Promise<Fm1DubReadySet[]>);
}

/** amb.c's queue words (command << 24) that end the panel's music: PLAY off, the tails ringing on, and then every
 * voice and siren still held */
export const FM1DUB_STOP_WORDS = [2 << 24, 6 << 24];

export async function fetchFm1DubReadySet(file: string): Promise<Uint8Array> {
  const baseUrl = import.meta.env.BASE_URL || '/';
  const res = await fetch(`${baseUrl}fm1dub-ui/sets/${file}`);
  return new Uint8Array(await res.arrayBuffer());
}
