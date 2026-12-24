/**
 * aProSysTables.ts - edit the tables of an AProSys song that belong to no instrument: steps, tracks, arpeggios and the
 * sample data. They live in the module's bytes only, so an edit writes the loaded module; a step or a track entry is
 * also what the grid shows, so the grid is read again from it. The playing engine gets the module at its next chance.
 */
import { parseAProSysFile, readSections, writeAProSysInstruments } from '@/lib/import/formats/AProSysParser';
import { writeField, type AProSysField } from '@/lib/import/formats/aProSysInstrument';
import { patchModuleByLayout } from '@/lib/export/layoutPatch';
import { baselineOf, extraBaselineOf, markInstrumentEdited, markSampleEdited, sampleIsEdited, setGridBaseline } from '@/lib/song/gridBaseline';
import { useFormatStore } from '@stores/useFormatStore';
import { useTrackerStore } from '@stores/useTrackerStore';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useTransportStore } from '@stores/useTransportStore';
import { useProjectStore } from '@stores/useProjectStore';
import { useHistoryStore } from '@stores/useHistoryStore';
import type { Pattern } from '@/types';

/** Section of the module each table is. */
const SECTION = { steps: 1, tracks: 2, arpeggios: 3, sampleData: 7 } as const;
export type AProSysSongTable = keyof typeof SECTION;

/** The loaded AProSys module, on whichever engine plays it; null for any other song. */
export function loadedAProSysModule(s = useFormatStore.getState()): ArrayBuffer | null {
  return s.uadePatternLayout?.formatId === 'aProSys' ? s.uadeEditableFileData ?? s.nuadeFileData : null;
}

/** The module with the grid's and the instruments' edits in it. */
export function currentAProSysBytes(): Uint8Array | null {
  const module = loadedAProSysModule();
  const layout = useFormatStore.getState().uadePatternLayout;
  if (!module || !layout) return null;
  const { bytes } = patchModuleByLayout(module, layout, useTrackerStore.getState().patterns);
  writeAProSysInstruments(new Uint8Array(module), bytes, useInstrumentStore.getState().instruments);
  return bytes;
}

export function aProSysTable(bytes: Uint8Array, table: AProSysSongTable): Uint8Array {
  const s = readSections(bytes)?.[SECTION[table]];
  return s ? bytes.subarray(s.at, s.at + s.len) : new Uint8Array(0);
}

/** `current` with the cells that differ between two reads of the module; every other cell stays as the user has it. */
function mergeGrid(current: Pattern[], before: Pattern[], after: Pattern[]): Pattern[] {
  return after.map((pattern, p) => {
    const mine = current[p];
    if (!mine) return pattern;
    return {
      ...mine,
      length: pattern.length,
      channels: mine.channels.map((channel, c) => ({
        ...channel,
        rows: (pattern.channels[c]?.rows ?? []).map((cell, r) => {
          const old = before[p]?.channels[c]?.rows[r];
          return old && channel.rows[r] && JSON.stringify(old) === JSON.stringify(cell) ? channel.rows[r]! : cell;
        }),
      })),
    };
  });
}

/** Write bytes of a table at an offset from its start. Bytes past its end are dropped. */
export function writeAProSysTable(table: AProSysSongTable, offset: number, values: ArrayLike<number>): void {
  const module = loadedAProSysModule();
  const before = currentAProSysBytes();
  if (!module || !before) return;
  const grid = table === 'steps' || table === 'tracks';
  // The grid and the instruments keep their own edits; only a new grid takes theirs into the module.
  const out = grid ? before.slice() : new Uint8Array(module.slice(0));
  const at = aProSysTable(out, table);
  let changed = false;
  for (let n = 0; n < values.length && offset + n < at.length; n++) {
    changed ||= at[offset + n] !== (values[n]! & 0xff);
    at[offset + n] = values[n]!;
  }
  if (!changed) return;

  const field = useFormatStore.getState().uadeEditableFileData ? 'uadeEditableFileData' : 'nuadeFileData';
  const name = useFormatStore.getState().uadePatternLayout?.formatId ?? '';
  const buffer = out.buffer as ArrayBuffer;
  if (grid) {
    const old = parseAProSysFile(before.slice().buffer as ArrayBuffer, name);
    const next = parseAProSysFile(buffer, name);
    const sampleEdited = sampleIsEdited();
    const patterns = mergeGrid(useTrackerStore.getState().patterns, old.patterns, next.patterns);
    setGridBaseline(baselineOf(next.patterns), extraBaselineOf(next.patterns));
    if (sampleEdited) markSampleEdited();
    useFormatStore.setState({ [field]: buffer, uadePatternLayout: next.uadePatternLayout });
    useTrackerStore.setState({ patterns });
    // An undone grid would be of the module before this edit.
    useHistoryStore.getState().clearHistory();
  } else {
    useFormatStore.setState({ [field]: buffer });
    if (table === 'sampleData') followSampleData(before, name);
  }
  markInstrumentEdited(); // Play builds the module from the stores
  useProjectStore.getState().markAsModified();
  void sendToEngine();
}

/** The plain samples that hold changed bytes: their keys play the new ones. */
function followSampleData(before: Uint8Array, name: string): void {
  const now = currentAProSysBytes();
  if (!now) return;
  const old = parseAProSysFile(before.slice().buffer as ArrayBuffer, name).instruments;
  for (const [i, inst] of parseAProSysFile(now.buffer as ArrayBuffer, name).instruments.entries()) {
    if (inst.sample && inst.sample.url !== old[i]?.sample?.url) useInstrumentStore.getState().updateInstrument(inst.id, { sample: inst.sample });
  }
}

export function setAProSysField(table: AProSysSongTable, base: number, field: AProSysField, value: number): void {
  const bytes = currentAProSysBytes();
  if (!bytes) return;
  const size = Math.ceil((field.bit + field.width) / 8);
  writeAProSysTable(table, base, writeField([...aProSysTable(bytes, table).subarray(base, base + size)], 0, field, value));
}

let sending = false;
let again = false;
/** Hand the module to the playing engine. Edits made while one is on its way go together in the next. */
async function sendToEngine(): Promise<void> {
  if (!useTransportStore.getState().isPlaying) return;
  if (sending) { again = true; return; }
  sending = true;
  try {
    do {
      again = false;
      const [{ playingDescriptor }, { applyEditedModuleToEngine }, { applyEditedModuleToChipRam }, { liveTrackerSong }, { UADEEngine }, { peekTrackerReplayer }] = await Promise.all([
        import('@/engine/replayer/liveCellEdits'),
        import('@/engine/replayer/engineModuleSwap'),
        import('@/engine/uade/liveModuleEdits'),
        import('@/lib/song/liveSong'),
        import('@/engine/uade/UADEEngine'),
        import('@engine/TrackerReplayer'),
      ]);
      const live = liveTrackerSong();
      const playing = peekTrackerReplayer()?.getSong();
      if (playing) {
        const { uadeEditableFileData, nuadeFileData, uadePatternLayout, patterns } = live;
        Object.assign(playing, { uadeEditableFileData, nuadeFileData, uadePatternLayout, patterns });
      }
      const desc = playingDescriptor(live);
      if (desc?.key === 'Nuade') await applyEditedModuleToEngine(live, desc, live.nuadeFileData);
      else {
        await applyEditedModuleToChipRam(live);
        if (UADEEngine.hasInstance()) UADEEngine.getInstance().rowLengthsChanged(live);
      }
    } while (again);
  } catch (err) {
    console.warn('[AProSys] The edit did not reach the playing song:', err);
  } finally {
    sending = false;
  }
}
