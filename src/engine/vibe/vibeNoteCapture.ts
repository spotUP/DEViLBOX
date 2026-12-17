/**
 * vibeNoteCapture.ts - render a generative VIBE firmware's own notes into new tracker patterns.
 *
 * A firmware sends notes through its MIDI out (vibe_midi_send / vibe_midi_send_at, vibe.h:359), which the SDK
 * queues in a ring the host reads through the export vibe_wasm_midi_out (vibe-wasm/sdk/sdk/src/vibe_sdk.c:863;
 * layout at :831: w @0, r @4, q[256] @16 of 6 bytes {frame u16, status, d1, d2, len}). The render runs a fresh
 * VibeCore offline on the main thread (faster than real time, the live instance keeps playing), with the
 * instrument's params and store, transport playing at the song's BPM, and drains that ring after every block.
 * Notes go into lanes (one per MIDI channel and polyphonic slot), are quantised to rows and written into new
 * patterns appended to the order: one channel per lane, or the cursor channel when there is only one lane.
 * Firmwares that make sound without MIDI out give no notes; the caller reports that.
 */
import type { Pattern } from '@typedefs';
import { rowSeconds, type QuantisedNote } from '@/lib/voice/quantise';
import { applyTakeToSong, newSegmentPattern, type TakeSegment, type TakeSong } from '@/lib/voice/writeToPattern';
import { useTrackerStore } from '@stores/useTrackerStore';
import { baseUrl, vibeFirmwareUrl } from './vibeFirmwareParams';
import type { VibeHostConfig } from './VibeHostSynth';

/** One note the firmware sent, in seconds from the transport start. */
export interface VibeMidiNote {
  channel: number;
  midi: number;
  /** 0..1 */
  velocity: number;
  start: number;
  end: number;
}

/** Notes of one tracker channel: a MIDI channel's polyphonic slot. */
export interface VibeLane {
  midiChannel: number;
  notes: VibeMidiNote[];
}

const VIBE_RATE = 48000;
const BLOCK = 256;
/** VB_PLAY in enum vibe_button (vibe.h:146): firmwares that ignore the host transport start on their own PLAY. */
const VB_PLAY = 23;

/**
 * Notes into lanes: per MIDI channel, a note takes the first slot whose last note has ended, else a new slot.
 * Lanes are ordered by MIDI channel, then slot.
 */
export function assignLanes(notes: readonly VibeMidiNote[]): VibeLane[] {
  const byChannel = new Map<number, VibeLane[]>();
  for (const n of [...notes].sort((a, b) => a.start - b.start)) {
    const slots = byChannel.get(n.channel) ?? [];
    byChannel.set(n.channel, slots);
    let lane = slots.find((l) => l.notes[l.notes.length - 1].end <= n.start);
    if (!lane) { lane = { midiChannel: n.channel, notes: [] }; slots.push(lane); }
    lane.notes.push(n);
  }
  return [...byChannel.keys()].sort((a, b) => a - b).flatMap((c) => byChannel.get(c) ?? []);
}

/** A lane's notes on rows; a second note quantised onto a row already taken in the lane is dropped. */
export function quantiseLane(lane: VibeLane, bpm: number, speed: number, totalRows: number): QuantisedNote[] {
  const rs = rowSeconds(bpm, speed);
  const out: QuantisedNote[] = [];
  for (const n of lane.notes) {
    const row = Math.round(n.start / rs);
    if (row >= totalRows || out.some((q) => q.row === row)) continue;
    out.push({
      row, offsetRows: n.start / rs - row, heardSeconds: n.start, midi: n.midi, velocity: n.velocity,
      lengthRows: Math.max(1, Math.round(n.end / rs) - row),
    });
  }
  return out;
}

/** Rows of `bars` 4/4 bars at a speed (ticks per row): a beat is 24 ticks. */
export function rowsForBars(bars: number, speed: number): number {
  return Math.round((bars * 4 * 24) / speed);
}

/** Tracker channel of each lane: the cursor channel for a single lane, else lane i on channel i (past the song's channels: dropped). */
export function laneChannels(laneCount: number, channelCount: number, cursorChannel: number): number[] {
  if (laneCount === 1) return [Math.min(cursorChannel, channelCount - 1)];
  return Array.from({ length: Math.min(laneCount, channelCount) }, (_, i) => i);
}

interface VibeCoreLike {
  x: Record<string, ((...a: number[]) => number) | undefined> & { memory: WebAssembly.Memory };
  dv: DataView;
  render(l: Float32Array, r: Float32Array, n: number): void;
  transport(playing: boolean, bpm: number, fromTop?: boolean): void;
  event(type: number, id: number, down: boolean, value?: number, midi?: number): void;
  paramSet(i: number, v: number): void;
}
interface VibeCoreModule {
  VibeCore: { create(wasm: ArrayBuffer, opts: { files: Map<string, Uint8Array>; outRate: number; log?: () => void }): Promise<VibeCoreLike> };
  VIBE_EV: { BUTTON: number };
}

const fromBase64 = (b64: string): Uint8Array => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

/** One offline run of `seconds`: every note the firmware sent, unclosed notes end at the run end. */
async function runFirmware(mod: VibeCoreModule, wasm: ArrayBuffer, config: VibeHostConfig, bpm: number, seconds: number, pressPlay: boolean): Promise<VibeMidiNote[]> {
  const files = new Map(Object.entries(config.store ?? {}).map(([k, v]) => [k, fromBase64(v)] as [string, Uint8Array]));
  const core = await mod.VibeCore.create(wasm.slice(0), { files, outRate: VIBE_RATE, log: () => {} });
  for (const [i, v] of Object.entries(config.params ?? {})) core.paramSet(Number(i), v);
  const l = new Float32Array(BLOCK), r = new Float32Array(BLOCK);
  core.transport(true, bpm, true);
  if (pressPlay) { core.event(mod.VIBE_EV.BUTTON, VB_PLAY, true); core.event(mod.VIBE_EV.BUTTON, VB_PLAY, false); }
  const open = new Map<number, VibeMidiNote[]>();
  const notes: VibeMidiNote[] = [];
  const blocks = Math.ceil((seconds * VIBE_RATE) / BLOCK);
  for (let b = 0; b < blocks; b++) {
    core.render(l, r, BLOCK);
    const p = core.x.vibe_wasm_midi_out?.();
    if (!p) return [];
    const dv = core.dv;
    const w = dv.getUint32(p, true);
    for (let rd = dv.getUint32(p + 4, true); rd !== w; rd = (rd + 1) >>> 0) {
      const q = p + 16 + (rd % 256) * 6;
      const t = (b * BLOCK + dv.getUint16(q, true)) / VIBE_RATE;
      const st = dv.getUint8(q + 2), d1 = dv.getUint8(q + 3), d2 = dv.getUint8(q + 4);
      const kind = st & 0xf0, key = ((st & 15) << 7) | d1;
      if (kind === 0x90 && d2 > 0) {
        const n = { channel: st & 15, midi: d1, velocity: d2 / 127, start: t, end: seconds };
        notes.push(n);
        open.set(key, [...(open.get(key) ?? []), n]);
      } else if (kind === 0x80 || kind === 0x90) {
        const n = open.get(key)?.shift();
        if (n) n.end = Math.max(t, n.start);
      }
    }
    dv.setUint32(p + 4, w, true);
  }
  return notes;
}

/** Every note the firmware plays for `seconds` at `bpm`: transport first, its own PLAY when the transport gives none. */
export async function captureVibeNotes(config: VibeHostConfig, bpm: number, seconds: number): Promise<VibeMidiNote[]> {
  const res = await fetch(vibeFirmwareUrl(config.firmwareId));
  if (!res.ok) throw new Error(`firmware ${config.firmwareId}: HTTP ${res.status}`);
  const wasm = await res.arrayBuffer();
  const mod = (await import(/* @vite-ignore */ `${baseUrl()}vibe/vibeCore.js`)) as VibeCoreModule;
  const notes = await runFirmware(mod, wasm, config, bpm, seconds, false);
  return notes.length ? notes : runFirmware(mod, wasm, config, bpm, seconds, true);
}

export interface VibeRenderResult {
  notes: number;
  lanes: number;
  droppedLanes: number;
  patterns: number;
}

/**
 * Pure part: append `made` (new empty patterns, built outside any immer draft) to the song end and the order,
 * and write each lane into its channel across them. Mutates `song`.
 */
export function applyLanesToSong(song: TakeSong, lanes: readonly QuantisedNote[][], channels: readonly number[],
  instrumentId: number, made: readonly Pattern[]): void {
  const segments: TakeSegment[] = made.map((p) => {
    song.patterns.push(p);
    song.patternOrder.push(song.patterns.length - 1);
    return { position: song.patternOrder.length - 1, patternIndex: song.patterns.length - 1, create: null, fromRow: 0, rows: p.length };
  });
  if (segments.length) channels.forEach((ch, i) => applyTakeToSong(song, lanes[i], { channelIndex: ch, startRow: 0, instrumentId }, segments, new Map()));
}

/** Store part: capture `bars` bars at the song's BPM and speed, write them as one undo step. */
export async function renderVibeToPatterns(instrumentId: number, config: VibeHostConfig, bars: number, bpm: number, speed: number, cursorChannel: number): Promise<VibeRenderResult> {
  const totalRows = rowsForBars(bars, speed);
  const notes = await captureVibeNotes(config, bpm, totalRows * rowSeconds(bpm, speed));
  const lanes = assignLanes(notes);
  if (!notes.length) return { notes: 0, lanes: 0, droppedLanes: 0, patterns: 0 };
  const store = useTrackerStore.getState();
  const template = store.currentPatternIndex;
  const channels = laneChannels(lanes.length, store.patterns[template]?.channels.length ?? 0, cursorChannel);
  const quantised = lanes.map((l) => quantiseLane(l, bpm, speed, totalRows));
  const len = store.patterns[template]?.length ?? 0;
  const made = len ? Array.from({ length: Math.ceil(totalRows / len) }, () => newSegmentPattern(store.patterns[template], 'empty')) : [];
  store.multiPatternEdit('Render VIBE', (song) => applyLanesToSong(song, quantised, channels, instrumentId, made));
  const patterns = made.length;
  return { notes: notes.length, lanes: lanes.length, droppedLanes: lanes.length - channels.length, patterns };
}
