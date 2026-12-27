/**
 * amigaHybridSongEdits.ts - edit the effects, the song settings and the samples of an Amiga Hybrid song (.hyb). They belong to no
 * patch and live in the bytes of the file only, so an edit writes the loaded file; saving, the next Play and the
 * keyboard's node read it there. The playing song gets it by the route of a patch edit.
 */
import { create } from 'zustand';
import {
  HYBRID_FREEZE_PARAMS, HYBRID_PARAMS, HYBRID_WAVETABLES, hybridFreezeStart, hybridSongMax, hybridSongParam, hybridSongValue, mergeHybridSong, withDelayTimes, withHybridSongValue,
  withHybridWaveValue,
  type AmigaHybridConfig, type HybridSongBlocks, type HybridSongParam, type HybridWaveParam, type HybridWavetable,
} from '@/engine/amigahybrid/amigaHybridParams';
import {
  describeAmigaHybrid, getAmigaHybridWasm, peekAmigaHybridWasm, readHybridBlock, readHybridWavetables, withHybridSample, withHybridWavetables, writeHybridBlock,
  type AmigaHybridWasmModule,
} from '@/lib/import/formats/amigaHybridWasm';
import { markInstrumentEdited } from '@/lib/song/gridBaseline';
import { useFormatStore } from '@stores/useFormatStore';
import { useHistoryStore, type HybridSongState } from '@stores/useHistoryStore';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useProjectStore } from '@stores/useProjectStore';
import { useTrackerStore } from '@stores/useTrackerStore';
import { notify } from '@stores/useNotificationStore';

export function readHybridSong(m: AmigaHybridWasmModule, file: ArrayBuffer): HybridSongBlocks {
  const bytes = new Uint8Array(file);
  const { orders, tracks } = describeAmigaHybrid(m, bytes);
  return { effects: [...readHybridBlock(m, bytes, 0)], song: [...readHybridBlock(m, bytes, -2)], orders: orders.length, tracks };
}

const blocksOf = new WeakMap<ArrayBuffer, HybridSongState>();
/** The effects and settings of the loaded song; the same object until its file changes. Null without an Amiga Hybrid song. */
export function loadedHybridSong(): HybridSongState | null {
  const file = useFormatStore.getState().amigaHybridFileData;
  const m = peekAmigaHybridWasm();
  if (!file || !m) return null;
  let blocks = blocksOf.get(file);
  if (!blocks) {
    const bytes = new Uint8Array(file);
    blocksOf.set(file, blocks = { effects: [...readHybridBlock(m, bytes, 0)], song: [...readHybridBlock(m, bytes, -2)] });
  }
  return blocks;
}

/** The file with both blocks; null when the player refuses them. A delay has a time while it goes on or off, so the effects go in twice. */
function writeHybridSong(m: AmigaHybridWasmModule, file: ArrayBuffer, { effects, song }: Pick<HybridSongBlocks, 'effects' | 'song'>): ArrayBuffer | null {
  const timed = writeHybridBlock(m, new Uint8Array(file), 0, withDelayTimes(effects, 3));
  const set = timed && writeHybridBlock(m, timed, -2, song);
  return (set && writeHybridBlock(m, set, 0, effects)?.slice().buffer) ?? null;
}

/** The edited file takes the place of the loaded one: for saving, the next Play, and the song that plays. */
async function takeEditedFile(edited: { amigaHybridFileData: ArrayBuffer; uadeEditableFileData: ArrayBuffer | null }): Promise<void> {
  useFormatStore.setState(edited);
  markInstrumentEdited(); // Play builds the song from the stores
  useProjectStore.getState().markAsModified();
  const [{ peekTrackerReplayer }, { debouncedWasmEngineReexport }] = await Promise.all([import('@engine/TrackerReplayer'), import('@stores/useTrackerStore')]);
  debouncedWasmEngineReexport(true); // first: it compares the edit with the file of the playing song
  const playing = peekTrackerReplayer()?.getSong();
  if (playing?.amigaHybridFileData) Object.assign(playing, edited);
}

/** The player's memory for a song is 8 MB; half of it leaves room for the voices, the delays and more patterns. */
const MAX_FILE = 4 * 1024 * 1024;

/** Give a sample instrument (from 1) 8 bit samples, `rate` of them per second at its base note. */
export async function loadHybridSample(instrument: number, data: Int8Array, rate: number): Promise<void> {
  const m = await getAmigaHybridWasm();
  const { amigaHybridFileData: played, uadeEditableFileData: saved } = useFormatStore.getState();
  if (!played) return;
  const put = (file: ArrayBuffer): ArrayBuffer | null =>
    (file.byteLength + data.length > MAX_FILE ? null : withHybridSample(m, new Uint8Array(file), instrument, data, rate)?.slice().buffer ?? null);
  const file = put(played), copy = saved && put(saved);
  if (!file || (saved && !copy)) {
    notify.warning(data.length ? 'The sample is too long for the song' : 'The file holds no sound');
    return;
  }
  await takeEditedFile({ amigaHybridFileData: file, uadeEditableFileData: copy });
}

/** Both files with these blocks, in the stores and in the song that plays. False: the player refuses them. */
async function putHybridSong(m: AmigaHybridWasmModule, blocks: Pick<HybridSongBlocks, 'effects' | 'song'>): Promise<boolean> {
  const { amigaHybridFileData: played, uadeEditableFileData: saved } = useFormatStore.getState();
  if (!played) return false;
  const file = writeHybridSong(m, played, blocks);
  const copy = saved && writeHybridSong(m, saved, blocks);
  if (!file || (saved && !copy)) return false;
  const stored = takeEditedFile({ amigaHybridFileData: file, uadeEditableFileData: copy });
  const period = blocks.song[1] ? 161 : 124;
  const { instruments, updateInstrument } = useInstrumentStore.getState();
  for (const { id, amigaHybrid } of instruments) if (amigaHybrid && amigaHybrid.period !== period) updateInstrument(id, { amigaHybrid: { ...amigaHybrid, period } });
  await stored;
  return true;
}

/** The change from `from` to `to` in the loaded song; what was changed since `from` stays. The stores have it when this returns. */
export async function applyHybridSongChange(from: HybridSongState, to: HybridSongState): Promise<void> {
  const m = peekAmigaHybridWasm();
  const now = loadedHybridSong();
  if (!m || !now || !await putHybridSong(m, mergeHybridSong(now, from, to))) notify.warning('The song settings could not be changed');
}

/** Undo and redo of a song edit; with `from`, the blocks on the other side of the step, later changes stay. shortcut: tracks that left Four Channels come back on their side, not on a pan of their own. */
export async function restoreHybridSong(to: HybridSongState, from?: HybridSongState): Promise<void> {
  await getAmigaHybridWasm();
  await applyHybridSongChange(from ?? loadedHybridSong() ?? to, to);
}

/** One undo step for an edit of a patch or its freeze settings on the panel; a knob turned on and on is one step. Call it before the store has the edit. */
export function recordHybridPatchEdit(id: number, updates: Partial<AmigaHybridConfig>): void {
  const instrument = useInstrumentStore.getState().getInstrument(id);
  const amigaHybrid = instrument?.amigaHybrid;
  if (!amigaHybrid) return;
  const push = (label: string, coalesceKey?: string): void => useHistoryStore.getState().pushMultiAction('BULK_BLOCK_EDIT', `Edit ${label}`, [], undefined,
    [{ id, before: instrument, after: { ...instrument, amigaHybrid: { ...amigaHybrid, ...updates } } }], coalesceKey);
  const { kind = amigaHybrid.kind, frozen, params = amigaHybrid.params } = updates;
  if (kind !== amigaHybrid.kind) { push('Freeze'); return; }
  if (frozen) {
    const { patterns, patternOrder } = useTrackerStore.getState();
    const before = amigaHybrid.frozen ?? hybridFreezeStart(patterns, patternOrder, id);
    // The lowest note takes the highest along: the first one that moved is the knob.
    const turned = HYBRID_FREEZE_PARAMS.find(({ field }) => field && frozen[field] !== before[field]);
    if (turned) push(turned.label, `amiga-hybrid-freeze:${id}:${turned.key}`);
    return;
  }
  const changed = params.flatMap((byte, i) => (byte === amigaHybrid.params[i] ? [] : [i]));
  if (!changed.length) return;
  const def = HYBRID_PARAMS[amigaHybrid.kind].find((p) => p.offset === changed[0]);
  push(def?.label ?? 'Instrument', def && def.bit === undefined && !def.options ? `amiga-hybrid-patch:${id}:${changed.join()}` : undefined);
}

/** The ratio a compressor had when it was switched off, for the next time it is switched on in this file. */
let ratioBefore: { file: string | null; ratio: number } | null = null;

/** Set one control; `normalized`: the value is 0 to 1 over its range (MIDI). An edit on the panel is an undo step, a controller's is not. */
export async function setHybridSongValue(def: HybridSongParam, value: number, normalized = false): Promise<void> {
  const m = await getAmigaHybridWasm();
  // No await from here to the store write: two knobs moved at once both land.
  const { amigaHybridFileData: played, uadeEditableFileName: name } = useFormatStore.getState();
  if (!played) return;
  const before = readHybridSong(m, played);
  let v = value;
  if (normalized) {
    const n = Math.min(1, Math.max(0, value));
    v = def.options ? def.options[Math.round(n * (def.options.length - 1))].value : def.min + n * (hybridSongMax(before, def) - def.min);
  }
  let after = withHybridSongValue(before, def, v);
  const ratio = hybridSongParam('compressorRatio'), threshold = hybridSongParam('compressorThreshold');
  if (def.key === 'compressorOn' && ratio && threshold) {
    const was = hybridSongValue(before, ratio), is = hybridSongValue(after, ratio);
    if (was && !is) ratioBefore = { file: name, ratio: was };
    // Without a threshold this song never had it on: another song of the same name, or the file opened again.
    if (!was && is && ratioBefore?.file === name && hybridSongValue(before, threshold)) after = withHybridSongValue(before, ratio, ratioBefore.ratio);
  }
  if (after.effects.join() === before.effects.join() && after.song.join() === before.song.join()) return;
  const put = putHybridSong(m, after); // the stores have the edit when this returns
  if (!normalized && useFormatStore.getState().amigaHybridFileData !== played) {
    const turned = def.bit === undefined && !def.toggle && !def.options;
    const blocks = ({ effects, song }: HybridSongBlocks): Pick<HybridSongBlocks, 'effects' | 'song'> => ({ effects, song });
    useHistoryStore.getState().pushHybridSongAction(`Edit ${def.label}`, { before: blocks(before), after: blocks(after) }, turned ? `amiga-hybrid-song:${def.key}` : undefined);
  }
  if (!await put) notify.warning(`${def.label}: the player cannot play the song with this value`);
}

/** What the wavetable editor shows, all from 0: the Frames, Harmonics and Harmonic Level knobs (and their MIDI routes) edit this place. */
export const useHybridWaveSelection = create<{ table: number; frame: number; harmonic: number }>(() => ({ table: 0, frame: 0, harmonic: 0 }));

/** Other wavetables for the song: `change` gets those of the file and gives the new list. A held key goes on through other harmonic levels; for another size the playing song opens the file again and the key starts anew. */
export async function setHybridWavetables(change: (tables: HybridWavetable[]) => HybridWavetable[]): Promise<void> {
  const m = await getAmigaHybridWasm();
  const { amigaHybridFileData: played, uadeEditableFileData: saved } = useFormatStore.getState();
  if (!played) return;
  const before = readHybridWavetables(m, new Uint8Array(played));
  const after = change(before).slice(0, HYBRID_WAVETABLES);
  if (JSON.stringify(after) === JSON.stringify(before)) return;
  const put = (file: ArrayBuffer): ArrayBuffer | null =>
    (file.byteLength + after.length * 2056 > MAX_FILE ? null : withHybridWavetables(m, new Uint8Array(file), after)?.slice().buffer ?? null);
  const file = put(played), copy = saved && put(saved);
  if (!file || (saved && !copy)) {
    notify.warning(after.length < before.length ? 'An instrument plays this wavetable: give it another wave first' : 'The player cannot take this wavetable');
    return;
  }
  await takeEditedFile({ amigaHybridFileData: file, uadeEditableFileData: copy });
}

/** Set Frames, Harmonics or Harmonic Level of the selected wavetable; `normalized`: the value is 0 to 1 over its range (MIDI). */
export function setHybridWaveValue(def: HybridWaveParam, value: number, normalized = false): Promise<void> {
  const { table, frame, harmonic } = useHybridWaveSelection.getState();
  const v = normalized ? def.min + Math.min(1, Math.max(0, value)) * (def.max - def.min) : value;
  return setHybridWavetables((tables) => tables.map((t, i) => (i === table ? withHybridWaveValue(t, def.key, v, frame, harmonic) : t)));
}
