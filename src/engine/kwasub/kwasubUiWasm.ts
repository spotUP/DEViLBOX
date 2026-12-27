/**
 * K-WASUB screen module (public/kwasub-ui, built from kwasub-wasm/ target KWasubUI): the firmware's ksub.c as
 * upstream's own browser emulator (upstream/web/wasm_host.c) with its main loop running, silent. It draws the
 * device's own 240x240 screen and owns its pages; the sound stays on the KWasub engine.
 * One path for the editor (fetch) and the tests (fs): the caller supplies the module JS text and the wasm bytes.
 */
export const KWASUB_SCREEN = 240;

/** platform.c BTN_ order: the bit index of each button in the held mask */
export const KWASUB_BUTTONS = [
  'OCT-', 'OCT+', 'FX', 'SEL', 'ENV', 'LFO', 'EDIT', 'GLO', 'HOME', 'SAVE', 'ARP', 'SEQ', 'PLAY', 'REC',
] as const;
export type KWasubButton = (typeof KWASUB_BUTTONS)[number];

/** platform.c ENC_ order (ksub_turn) */
export const KWASUB_ENC = { select: 0, algorithm: 1, k1: 2, k2: 3, k3: 4, k4: 5, preset: 6 } as const;
export const KWASUB_NKEYS = 27;

/** kwasub_relay.h RL_CLOSE: the panel's sequencer stops, the echo rings on, and the panel's own state (patterns, ARP,
 * FX LIVE) goes with it, since the next panel starts from the factory state */
export const KWASUB_CLOSE_WORDS = [0x40];
/** ksub_dsp.c EV_SEQ with 0: the sequencer stops */
export const KWASUB_STOP_WORD = 4;

interface KWasubUiRaw {
  HEAPU8: Uint8Array;
  HEAPU16: Uint16Array;
  HEAPU32: Uint32Array;
  _kwasub_ui_num_params(): number;
  _kwasub_ui_boot(): void;
  _kwasub_ui_tick(ms: number): void;
  _kwasub_ui_par_get(k: number): number;
  _kwasub_ui_par_set(k: number, v: number): void;
  _kwasub_ui_load_preset(k: number): void;
  _kwasub_ui_changed(): number;
  _kwasub_ui_changed_buf(): number;
  _kwasub_ui_button(id: number, down: number): void;
  _kwasub_ui_keys(mask: number): void;
  _kwasub_ui_turn(enc: number, steps: number): void;
  _kwasub_ui_screen(): number;
  _kwasub_ui_screen_gen(): number;
  _kwasub_ui_lit_buttons(): number;
  _kwasub_ui_lit_keys(): number;
  _kwasub_ui_key_note(k: number): number;
  _kwasub_ui_commands(): number;
  _kwasub_ui_commands_buf(): number;
  _kwasub_ui_playing(): number;
  _kwasub_ui_stop(): void;
}

type KWasubUiFactory = (opts: { wasmBinary: ArrayBuffer | Uint8Array }) => Promise<KWasubUiRaw>;

/** the shape useFirmwareScreen drives (FirmwareScreenUi), plus boot and the preset load */
export interface KWasubUi {
  numParams: number;
  boot(): void;
  tick(ms: number): void;
  parGet(k: number): number;
  parSet(k: number, v: number): void;
  /** params the firmware changed since the last call, with their new values */
  changed(): Array<[index: number, value: number]>;
  /** the held buttons, one bit a button in KWASUB_BUTTONS order */
  buttons(mask: number): void;
  keys(mask: number): void;
  enc(role: number, detents: number): void;
  /** frames drawn so far */
  blits(): number;
  /** the screen as RGBA, 240*240*4 bytes */
  screenRGBA(out: Uint8ClampedArray): void;
  litButtons(): number;
  litKeys(): number;
  /** a factory preset, through the firmware's own load; not reported by changed() */
  loadPreset(k: number): void;
  /** the MIDI note key k plays at the firmware's octave (OCT- / OCT+) */
  keyNote(k: number): number;
  /** what the panel did since the last call, as the words KWasubSynth.panelCommands takes */
  commands(): number[];
  playing(): boolean;
  /** put the screen's sequencer to rest: the sound was stopped elsewhere */
  stop(): void;
}

export async function createKWasubUi(jsCode: string, wasmBinary: ArrayBuffer | Uint8Array): Promise<KWasubUi> {
  const factory = new Function(`${jsCode}\nreturn createKWasubUI;`)() as KWasubUiFactory;
  const m = await factory({ wasmBinary });
  let heldMask = 0;
  return {
    numParams: m._kwasub_ui_num_params(),
    boot: () => { heldMask = 0; m._kwasub_ui_boot(); },
    tick: (ms) => m._kwasub_ui_tick(ms),
    parGet: (k) => m._kwasub_ui_par_get(k),
    parSet: (k, v) => m._kwasub_ui_par_set(k, Math.round(v)),
    loadPreset: (k) => m._kwasub_ui_load_preset(k),
    changed: () => {
      const n = m._kwasub_ui_changed();
      const base = m._kwasub_ui_changed_buf() >> 1;
      const out: Array<[number, number]> = [];
      for (let i = 0; i < n; i++) {
        const k = m.HEAPU16[base + i];
        out.push([k, m._kwasub_ui_par_get(k)]);
      }
      return out;
    },
    // the firmware takes press / release edges (ksub_button): send the bits that moved
    buttons: (mask) => {
      const moved = (mask ^ heldMask) >>> 0;
      for (let id = 0; id < KWASUB_BUTTONS.length; id++) if (moved & (1 << id)) m._kwasub_ui_button(id, (mask >> id) & 1);
      heldMask = mask >>> 0;
    },
    keys: (mask) => m._kwasub_ui_keys(mask >>> 0),
    enc: (role, n) => m._kwasub_ui_turn(role, n | 0),
    blits: () => m._kwasub_ui_screen_gen(),
    screenRGBA: (out) => {
      // RGB565 in native order: gfx.c draws it byte-swapped for the panel and lcd_blit swaps it back
      const base = m._kwasub_ui_screen() >> 1;
      const px = m.HEAPU16;
      for (let i = 0, j = 0; i < KWASUB_SCREEN * KWASUB_SCREEN; i++, j += 4) {
        const p = px[base + i];
        out[j] = (((p >> 11) & 31) * 255) / 31;
        out[j + 1] = (((p >> 5) & 63) * 255) / 63;
        out[j + 2] = ((p & 31) * 255) / 31;
        out[j + 3] = 255;
      }
    },
    litButtons: () => m._kwasub_ui_lit_buttons() >>> 0,
    litKeys: () => m._kwasub_ui_lit_keys() >>> 0,
    keyNote: (k) => m._kwasub_ui_key_note(k),
    commands: () => {
      const n = m._kwasub_ui_commands();
      const base = m._kwasub_ui_commands_buf() >> 2;
      return Array.from(m.HEAPU32.subarray(base, base + n));
    },
    playing: () => m._kwasub_ui_playing() !== 0,
    stop: () => m._kwasub_ui_stop(),
  };
}

export async function loadKWasubUi(): Promise<KWasubUi> {
  const baseUrl = import.meta.env.BASE_URL || '/';
  const [js, wasm] = await Promise.all([
    fetch(`${baseUrl}kwasub-ui/KWasubUI.js`).then(r => r.text()),
    fetch(`${baseUrl}kwasub-ui/KWasubUI.wasm`).then(r => r.arrayBuffer()),
  ]);
  return createKWasubUi(js, wasm);
}
