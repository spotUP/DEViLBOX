/**
 * amigaHybridSongEdits.ts - edit the effects, the song settings and the samples of an Amiga Hybrid song (.hyb). They belong to no
 * patch and live in the bytes of the file only, so an edit writes the loaded file; saving, the next Play and the
 * keyboard's node read it there. The playing song gets it by the route of a patch edit.
 */
import { create } from 'zustand';
import {
  HYBRID_WAVETABLES, hybridSongMax, hybridSongPeriod, withHybridSongValue, withHybridWaveValue,
  type HybridSongBlocks, type HybridSongParam, type HybridWaveParam, type HybridWavetable,
} from '@/engine/amigahybrid/amigaHybridParams';
import {
  describeAmigaHybrid, getAmigaHybridWasm, readHybridBlock, readHybridWavetables, withHybridSample, withHybridWavetables, writeHybridBlock,
  type AmigaHybridWasmModule,
} from '@/lib/import/formats/amigaHybridWasm';
import { markInstrumentEdited } from '@/lib/song/gridBaseline';
import { useFormatStore } from '@stores/useFormatStore';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useProjectStore } from '@stores/useProjectStore';
import { notify } from '@stores/useNotificationStore';

export function readHybridSong(m: AmigaHybridWasmModule, file: ArrayBuffer): HybridSongBlocks {
  const bytes = new Uint8Array(file);
  return { effects: [...readHybridBlock(m, bytes, 0)], song: [...readHybridBlock(m, bytes, -2)], orders: describeAmigaHybrid(m, bytes).orders.length };
}

/** The file with both blocks, the effects first (a delay needs its time before it is on); null when the player refuses them. */
function writeHybridSong(m: AmigaHybridWasmModule, file: ArrayBuffer, { effects, song }: HybridSongBlocks): ArrayBuffer | null {
  const first = writeHybridBlock(m, new Uint8Array(file), 0, effects);
  return (first && writeHybridBlock(m, first, -2, song)?.slice().buffer) ?? null;
}

/** The edited file takes the place of the loaded one: for saving, the next Play, and the song that plays. */
async function takeEditedFile(edited: { amigaHybridFileData: ArrayBuffer; uadeEditableFileData: ArrayBuffer | null }): Promise<void> {
  useFormatStore.setState(edited);
  markInstrumentEdited(); // Play builds the song from the stores
  useProjectStore.getState().markAsModified();
  const [{ peekTrackerReplayer }, { debouncedWasmEngineReexport }] = await Promise.all([import('@engine/TrackerReplayer'), import('@stores/useTrackerStore')]);
  const playing = peekTrackerReplayer()?.getSong();
  if (playing?.amigaHybridFileData) Object.assign(playing, edited);
  debouncedWasmEngineReexport(true);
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

/** Set one control; `normalized`: the value is 0 to 1 over its range (MIDI). */
export async function setHybridSongValue(def: HybridSongParam, value: number, normalized = false): Promise<void> {
  const m = await getAmigaHybridWasm();
  // No await from here to the store write: two knobs moved at once both land.
  const { amigaHybridFileData: played, uadeEditableFileData: saved } = useFormatStore.getState();
  if (!played) return;
  const before = readHybridSong(m, played);
  let v = value;
  if (normalized) {
    const n = Math.min(1, Math.max(0, value));
    v = def.options ? def.options[Math.round(n * (def.options.length - 1))].value : def.min + n * (hybridSongMax(before, def) - def.min);
  }
  const after = withHybridSongValue(before, def, v);
  if (after.effects.join() === before.effects.join() && after.song.join() === before.song.join()) return;
  const file = writeHybridSong(m, played, after);
  const copy = saved && writeHybridSong(m, saved, after);
  if (!file || (saved && !copy)) {
    notify.warning(`${def.label}: the player cannot play the song with this value`);
    return;
  }
  const stored = takeEditedFile({ amigaHybridFileData: file, uadeEditableFileData: copy });
  const period = hybridSongPeriod(after);
  if (period !== hybridSongPeriod(before)) {
    const { instruments, updateInstrument } = useInstrumentStore.getState();
    for (const { id, amigaHybrid } of instruments) if (amigaHybrid) updateInstrument(id, { amigaHybrid: { ...amigaHybrid, period } });
  }
  await stored;
}

/** What the wavetable editor shows, all from 0: the Frames, Harmonics and Harmonic Level knobs (and their MIDI routes) edit this place. */
export const useHybridWaveSelection = create<{ table: number; frame: number; harmonic: number }>(() => ({ table: 0, frame: 0, harmonic: 0 }));

/** Other wavetables for the song: `change` gets those of the file and gives the new list. The playing song opens the file again, so a held key starts anew. */
export async function setHybridWavetables(change: (tables: HybridWavetable[]) => HybridWavetable[]): Promise<void> {
  const m = await getAmigaHybridWasm();
  const { amigaHybridFileData: played, uadeEditableFileData: saved } = useFormatStore.getState();
  if (!played) return;
  const before = readHybridWavetables(new Uint8Array(played));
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
