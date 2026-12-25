/**
 * The klystrack WASM (public/klystrack) loaded for a test, doing what the worklet does for KlysEngine:
 * load a song, take step edits (klys_set_pattern_step), serialize (klys_save_song). KlysEngine itself needs an
 * AudioWorkletNode, so a test stands this host in for the engine singleton the exporter asks for.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { klysTransform } from '@/engine/klystrack/KlysEngine';

interface KlysWasm {
  HEAPU8: Uint8Array;
  _malloc(n: number): number;
  _free(p: number): void;
  _klys_init(rate: number): void;
  _klys_load_song(p: number, len: number): number;
  _klys_save_song(p: number, len: number): number;
  _klys_get_pattern_data(pat: number, out: number, max: number): number;
  _klys_set_pattern_step(pat: number, step: number, note: number, inst: number, ctrl: number, vol: number, lo: number, hi: number): void;
  _klys_decode(l: number, r: number, n: number): number;
  _klys_get_num_channels(): number;
  _klys_get_song_position(): number;
  _klys_get_track_status(out: number, max: number): number;
  _klys_get_sequence_data(chan: number, out: number, max: number): number;
  _klys_set_sequence(chan: number, p: number, count: number): number;
  _klys_set_song_length(rows: number, loopPoint: number): number;
}

export interface KlysNodeHost {
  load(bytes: Uint8Array): void;
  setStep(pat: number, step: number, note: number, inst: number, ctrl: number, vol: number, cmd: number): void;
  /** One step as the engine holds it: note, instrument, ctrl, volume, command. */
  getStep(pat: number, step: number): { note: number; instrument: number; ctrl: number; volume: number; command: number };
  serialize(): Uint8Array;
  /** Channel `ch`'s sequence as the engine holds it (klys_get_sequence_data). */
  sequence(ch: number): { position: number; pattern: number; noteOffset: number }[];
  /** Replace every channel's sequence, the song length and the loop start, as KlysEngine.setSequences does. */
  setSequences(song: { sequences: { entries: { position: number; pattern: number; noteOffset: number }[] }[]; songLength: number; loopPoint: number }): void;
  numChannels(): number;
  /** Render `frames` samples of the loaded song from where it stands; returns the peak of both sides. */
  renderPeak(frames: number): number;
  /** Where the player is: the song row, and per channel its pattern and the step in it (0, 0 when it plays none). */
  status(): { row: number; channels: { pattern: number; step: number }[] };
}

export async function loadKlysNodeHost(): Promise<KlysNodeHost> {
  const root = process.cwd();
  // The same transform the worklet gets (exposes HEAPU8 on the module).
  const js = klysTransform(readFileSync(join(root, 'public/klystrack/Klystrack.js'), 'utf8'));
  const factory = new Function(`${js}\nreturn createKlystrack;`)() as (o: { wasmBinary: Buffer }) => Promise<KlysWasm>;
  // The module is built for web and worker only; its environment probe reads process.versions.
  const versions = Object.getOwnPropertyDescriptor(process, 'versions')!;
  Object.defineProperty(process, 'versions', { value: {}, configurable: true });
  let w: KlysWasm;
  try { w = await factory({ wasmBinary: readFileSync(join(root, 'public/klystrack/Klystrack.wasm')) }); }
  finally { Object.defineProperty(process, 'versions', versions); }
  w._klys_init(44100);
  return {
    load(bytes) {
      const p = w._malloc(bytes.length);
      w.HEAPU8.set(bytes, p);
      const ok = w._klys_load_song(p, bytes.length);
      w._free(p);
      if (!ok) throw new Error('klystrack engine refused the song');
    },
    setStep(pat, step, note, inst, ctrl, vol, cmd) { w._klys_set_pattern_step(pat, step, note, inst, ctrl, vol, cmd & 0xFF, (cmd >> 8) & 0xFF); },
    getStep(pat, step) {
      const p = w._malloc(256 * 6);
      w._klys_get_pattern_data(pat, p, 256);
      const r = w.HEAPU8.slice(p + step * 6, p + step * 6 + 6);
      w._free(p);
      return { note: r[0], instrument: r[1], ctrl: r[2], volume: r[3], command: r[4] | (r[5] << 8) };
    },
    renderPeak(frames) {
      const l = w._malloc(frames * 4), r = w._malloc(frames * 4);
      w._klys_decode(l, r, frames);
      const f = new Float32Array(w.HEAPU8.buffer);
      let peak = 0;
      for (let i = 0; i < frames; i++) peak = Math.max(peak, Math.abs(f[(l >> 2) + i]), Math.abs(f[(r >> 2) + i]));
      w._free(l); w._free(r);
      return peak;
    },
    status() {
      const p = w._malloc(64 * 6);
      const n = w._klys_get_track_status(p, 64);
      const b = w.HEAPU8.slice(p, p + n * 6);
      w._free(p);
      return { row: w._klys_get_song_position(), channels: Array.from({ length: n }, (_, i) => ({
        pattern: b[i * 6 + 2] | (b[i * 6 + 3] << 8), step: b[i * 6 + 4] | (b[i * 6 + 5] << 8),
      })) };
    },
    sequence(ch) {
      const p = w._malloc(256 * 5);
      const n = w._klys_get_sequence_data(ch, p, 256);
      const b = w.HEAPU8.slice(p, p + n * 5);
      w._free(p);
      return Array.from({ length: n }, (_, i) => ({
        position: b[i * 5] | (b[i * 5 + 1] << 8), pattern: b[i * 5 + 2] | (b[i * 5 + 3] << 8), noteOffset: (b[i * 5 + 4] << 24) >> 24,
      }));
    },
    setSequences({ sequences, songLength, loopPoint }) {
      sequences.forEach(({ entries }, ch) => {
        const p = w._malloc(Math.max(1, entries.length * 5));
        w.HEAPU8.set(entries.flatMap((e) => [e.position & 0xFF, e.position >> 8, e.pattern & 0xFF, e.pattern >> 8, e.noteOffset & 0xFF]), p);
        w._klys_set_sequence(ch, p, entries.length);
        w._free(p);
      });
      w._klys_set_song_length(songLength, loopPoint);
    },
    numChannels() { return w._klys_get_num_channels(); },
    serialize() {
      const need = w._klys_save_song(0, 0);
      const p = w._malloc(need);
      const n = w._klys_save_song(p, need);
      const out = w.HEAPU8.slice(p, p + n);
      w._free(p);
      return out;
    },
  };
}
