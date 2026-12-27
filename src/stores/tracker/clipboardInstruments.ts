/**
 * Copied notes carry their instruments, so a paste sounds as it did where it was copied.
 * The rules (identical one reused, others to free numbers) are the pattern library's.
 */
import type { TrackerCell } from '@typedefs';
import type { InstrumentConfig } from '@typedefs/instrument';
import type { InstrumentChange } from '../useHistoryStore';
import { getInstrumentStoreRefOrNull } from '../storeAccess';
import { findNextId, holdUrl, numberToken } from '../instrumentNumbers';
import { activeSongCapabilities } from '@hooks/useSongCapabilities';
import { freeSampleSlots, sampleSlotLimitNow } from '@engine/libopenmpt/sampleSlots';
import { planInstruments, remapColumns, sameInstrument, usedInstrumentIds } from '@/lib/patternLibrary/patternLibrary';

/** Late-bound: a static import of the instrument store pulls the pattern tools into its import cycle. */
const songInstruments = (): InstrumentConfig[] => getInstrumentStoreRefOrNull()?.getState().instruments ?? [];

type Columns = readonly (readonly TrackerCell[] | null)[];

/** Where each copied instrument lives now: at its own number after the copy, at the number a paste gave it after that. */
const homes = new WeakMap<readonly InstrumentConfig[], Map<number, { id: number; token: string }>>();

function settle(carried: readonly InstrumentConfig[], map: ReadonlyMap<number, number>): void {
  const home = homes.get(carried) ?? new Map<number, { id: number; token: string }>();
  for (const [from, id] of map) home.set(from, { id, token: numberToken(id) });
  homes.set(carried, home);
}

/** The instruments the copied cells use, as they are now. */
export function carryInstruments(columns: Columns): InstrumentConfig[] {
  const used = usedInstrumentIds(columns);
  const carried = songInstruments().filter((i) => used.has(i.id));
  for (const { sample } of carried) {
    holdUrl(sample?.url);
    Object.values(sample?.multiMap ?? {}).forEach(holdUrl);
  }
  settle(carried, new Map(carried.map((i) => [i.id, i.id])));
  return carried;
}

export interface PastePlan {
  /** The cells with the numbers their instruments have in this song. */
  columns: TrackerCell[][];
  /** The instruments the paste adds. */
  changes: InstrumentChange[];
  /** Why an instrument stays behind, or null. */
  refusal: string | null;
  /** Call once the added instruments are in the song: the next paste uses them again. */
  done: () => void;
}

/** Where the instruments of copied cells land in the open song. One that does not fit stays behind; its notes keep their number. */
export function planPaste(columns: TrackerCell[][], carried: readonly InstrumentConfig[] | undefined): PastePlan {
  const used = usedInstrumentIds(columns);
  const song = songInstruments();
  const home = carried && homes.get(carried);
  const caps = activeSongCapabilities();
  const map = new Map<number, number>();
  let refusal: string | null = null;
  let coming: InstrumentConfig[] = [];
  for (const inst of carried ?? []) {
    if (!used.has(inst.id)) continue;
    const at = home?.get(inst.id);
    if (at && at.token === numberToken(at.id) && song.some((i) => i.id === at.id)) map.set(inst.id, at.id);
    else if (caps.instrumentFits(inst.synthType) || song.some((i) => sameInstrument(i, inst))) coming.push(inst);
    else refusal ??= `${caps.formatName ?? 'This song'} cannot hold the instrument "${inst.name}" (${inst.synthType}).`;
  }
  const limit = sampleSlotLimitNow();
  const room = { nextId: findNextId, freeSampleSlots: limit === null ? null : freeSampleSlots(song, limit) };
  let plan = planInstruments({ instruments: coming }, song, room);
  while ('refusal' in plan) {
    const { refusedId } = plan;
    refusal ??= plan.refusal;
    coming = coming.filter((i) => i.id !== refusedId);
    plan = planInstruments({ instruments: coming }, song, room);
  }
  for (const [from, to] of plan.map) map.set(from, to);
  return { columns: remapColumns(columns, map), changes: plan.changes, refusal, done: () => { if (carried) settle(carried, map); } };
}
