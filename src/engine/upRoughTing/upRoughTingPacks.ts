/**
 * upRoughTingPacks.ts - opens the sound and effect packs a user has on disk.
 *
 * The files are read in C (up-rough-ting/core/ur_pack.c, the same file the Amiga program compiles); this only calls it.
 * What the reader does not know is in `notices`, one sentence each: show them to the user.
 */

/** An effect of a preset. `effect` is '' where the pack names one we do not know; the row stays so that row numbers fit. */
export interface TingPresetRow {
  effect: string;
  /** 1 or 2; not there = in series. */
  bus?: number;
  /** Only the values the pack gives. */
  values: Record<string, number>;
}

/** What the handle, a shake or the LFO moves: value + depth x position. */
export interface TingPresetTarget {
  /** Not there when `target` is 'lfo'. */
  row?: number;
  param: string;
  depth: number;
  target?: 'lfo';
}

export interface TingPreset {
  /** 0 to 3. */
  position: number;
  name: string;
  comment: string;
  rows: TingPresetRow[];
  handle?: TingPresetTarget;
  shake?: TingPresetTarget;
  lfo?: TingPresetTarget;
  shape?: 'sine' | 'square' | 'sawtooth' | 'random';
  speed?: number;
  phase?: number;
  /** Row of the SAMPLE the play button starts. */
  trigger?: number;
}

export interface TingPackZone { start: number; end: number; lowKey: number; highKey: number; root: number; loopStart?: number; loopEnd?: number }

/** A sound of a pack. A setting that is not there is not in the file. */
export interface TingPackSound {
  name: string;
  rate: number;
  channels: 1 | 2;
  bits: number;
  frames: number;
  /** Voice slot 0 to 3 from the pack's own list. */
  slot?: number;
  /** Sound number of a .pak. */
  number?: number;
  mode?: 'oneshot' | 'hold' | 'startstop' | 'key' | 'legato' | 'loop';
  root?: number;
  /** Cents. */
  pitch?: number;
  pan?: number;
  amplitude?: number;
  attack?: number;
  release?: number;
  /** Beats a minute. */
  tempo?: number;
  followsTempo?: boolean;
  /** Beat Slices: only in a pack made in DEViLBOX. */
  slices?: number;
  loopStart?: number;
  /** The frame behind the last one of the loop. */
  loopEnd?: number;
  zones?: TingPackZone[];
}

/** A note of a project pattern. `tick`: 96 to a quarter note. `pad` 0 to 11 in its group, the file's p01 first. `key` 60 = as recorded. */
export interface TingPackNote { tick: number; pad: number; key: number; velocity: number; length: number }

/** `group` 0 to 3. `number` 1 to 99, as the scenes name it. */
export interface TingPackPattern { group: number; number: number; bars: number; notes: TingPackNote[] }

/** What a project sets on a pad itself, by the names of our pad controls. `pitch` in cents. Not there = not in the file, or not a value that is known. */
export interface TingPackPadSettings { amplitude?: number; pitch?: number; pan?: number; attack?: number; release?: number; muteGroup?: number }

/** A project of a .pak. Pads count as in `pads`. */
export interface TingPackProject {
  name: string;
  /** Pads whose sound is not in this pack or does not fit it. Empty pads are not counted. */
  other: number;
  /** Pads that play a built-in synth of the box: `synth` 1 to 10 in the order of the box, which our presets keep. `pad` as in `pads`. */
  synths?: ({ pad: number; synth: number } & TingPackPadSettings)[];
  /** The loops that start with the project. Not there when the project has no such list. */
  starts?: number[];
  /** Not there when the project has none, or in a layout that is not known: the notices say which. */
  patterns?: TingPackPattern[];
  /** The scenes in 4/4 that are not empty. `patterns`: the number for group a to d, 0 = none. */
  scenes?: { number: number; patterns: number[] }[];
  /** The selected scene, 1 to 99. */
  scene?: number;
  /** The numbers of the scenes in the order the song plays them. */
  song?: number[];
  /** `pad` 0 to 47: group a first, the file's p01 first (TING_KEY_PLACES gives its key). `sound` is the sound number of the pack.
   *  The rest is what the project sets on the pad itself, over the settings of the sound; trim in frames, not there = the whole sound. */
  pads: ({ pad: number; sound: number; trimStart?: number; trimLength?: number } & TingPackPadSettings)[];
}
export interface TingPack {
  name: string;
  pak: boolean;
  presets: TingPreset[];
  sounds: TingPackSound[];
  projects: TingPackProject[];
  notices: string[];
  /** 16-bit frames, left and right in turn when the sound has two channels. Only while this pack is the one open. */
  read(sound: number): Int16Array;
  /** Gives the memory back; `read` is over then. */
  close(): void;
}

export interface UpRoughTingWasm {
  _malloc(n: number): number;
  _free(p: number): void;
  _ur_wasm_pack_open(file: number, length: number, name: number): number;
  _ur_wasm_pack_read(sound: number, out: number): number;
  _ur_wasm_pack_close(): void;
  _ur_wasm_voice_presets(): number;
  _ur_wasm_kit_file(project: number, pcm: number): number;
  _ur_wasm_kit_length(): number;
  _ur_wasm_kit_notices(): number;
  UTF8ToString(at: number): string;
  HEAPU8: Uint8Array;
}

/** Numbers of a preset come as whole numbers, times this. */
const ONE = 10000;

let loading: Promise<UpRoughTingWasm> | null = null;

export function getUpRoughTingWasm(): Promise<UpRoughTingWasm> {
  loading ??= (async () => {
    const base = `${import.meta.env.BASE_URL || '/'}up-rough-ting/UpRoughTing`;
    const [js, wasmBinary] = await Promise.all([
      fetch(`${base}.js`).then((r) => r.text()),
      fetch(`${base}.wasm`).then((r) => r.arrayBuffer()),
    ]);
    const factory = new Function(js + '; return createUpRoughTing;')() as (o: Record<string, unknown>) => Promise<UpRoughTingWasm>;
    return factory({ wasmBinary, print: () => {}, printErr: () => {} });
  })().catch((err) => { loading = null; throw err; });
  return loading;
}

function inPackNumbers(presets: TingPreset[]): TingPreset[] {
  for (const preset of presets) {
    for (const row of preset.rows) for (const key of Object.keys(row.values)) row.values[key] /= ONE;
    for (const target of [preset.handle, preset.shake, preset.lfo]) if (target) target.depth /= ONE;
    if (preset.speed !== undefined) preset.speed /= ONE;
    if (preset.phase !== undefined) preset.phase /= ONE;
  }
  return presets;
}

/** Our own four start presets of the voice section (ur_voice_presets[] of up-rough-ting/core/ur_voice.c), as those of a pack. */
export async function ownTingVoicePresets(): Promise<TingPreset[]> {
  const m = await getUpRoughTingWasm();
  return inPackNumbers((JSON.parse(m.UTF8ToString(m._ur_wasm_voice_presets())) as { presets: TingPreset[] }).presets);
}

let closeOpenPack: (() => void) | null = null;

/** Opens a zip pack, a bare config.json, a WAV or a .pak. One pack is open at a time: opening the next one closes it. */
export async function openTingPack(bytes: Uint8Array, fileName: string): Promise<TingPack> {
  const m = await getUpRoughTingWasm();
  closeOpenPack?.();
  const name = new TextEncoder().encode(fileName);
  const file = m._malloc(bytes.length + name.length + 1);
  if (!file) throw new Error('Up Rough Ting: not enough memory for this pack');
  const close = (): void => {
    if (closeOpenPack !== close) return;
    closeOpenPack = null;
    m._ur_wasm_pack_close();
    m._free(file);
  };
  closeOpenPack = close;
  m.HEAPU8.set(bytes, file);
  m.HEAPU8.set(name, file + bytes.length);
  m.HEAPU8[file + bytes.length + name.length] = 0;
  const text = m._ur_wasm_pack_open(file, bytes.length, file + bytes.length);
  if (!text) {
    close();
    throw new Error('Up Rough Ting: not enough memory for this pack');
  }
  const found = JSON.parse(m.UTF8ToString(text)) as Omit<TingPack, 'notices' | 'read' | 'close'> & { notices: string };
  inPackNumbers(found.presets);
  for (const sound of found.sounds) if (sound.tempo !== undefined) sound.tempo /= 100;
  return {
    ...found,
    // Only a config.json names a pack; any other file goes by its file name
    name: found.name || fileName,
    notices: found.notices.split('\n').filter(Boolean),
    read(index) {
      if (closeOpenPack !== close) throw new Error('Up Rough Ting: this pack is closed');
      const sound = found.sounds[index];
      const size = sound.frames * sound.channels * 2;
      const out = m._malloc(size);
      if (!out) throw new Error(`Up Rough Ting: not enough memory for ${sound.name}`);
      try {
        if (!m._ur_wasm_pack_read(index, out)) throw new Error(`Up Rough Ting: ${sound.name} is damaged`);
        return new Int16Array(m.HEAPU8.slice(out, out + size).buffer);
      } finally {
        m._free(out);
      }
    },
    close,
  };
}
