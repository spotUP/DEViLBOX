/**
 * GoatTracker implementation of SidDesignerAdapter.
 * Reads useGTUltraStore on every call (no stale closures) and mirrors each engine write
 * into the store at once, because the worker refresh round trip is async.
 */
import { useGTUltraStore, gtInstrumentConfig, isGTInstrumentEmpty, type GTInstrumentView } from '@/stores/useGTUltraStore';
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import { allocateSequence } from './gtTableMemory';
import type {
  SidDesignerAdapter, SidDesignerInstrument, SidInstrumentPatch, SidTableBytes, SidTableKind,
} from '@/lib/sid/SidDesignerAdapter';

const TABLE_INDEX: Record<SidTableKind, number> = { wave: 0, pulse: 1, filter: 2, speed: 3 };
const PTR_FIELD = { wave: 'wavePtr', pulse: 'pulsePtr', filter: 'filterPtr', speed: 'speedPtr' } as const;

function table(kind: SidTableKind): SidTableBytes {
  const t = useGTUltraStore.getState().tableData[kind];
  return t ?? { left: new Uint8Array(255), right: new Uint8Array(255) };
}

function patchInstrument(inst: number, patch: Partial<GTInstrumentView>): void {
  useGTUltraStore.setState((s) => {
    const instrumentData = [...s.instrumentData];
    if (instrumentData[inst]) instrumentData[inst] = { ...instrumentData[inst], ...patch };
    return { instrumentData };
  });
  mirrorGTInstrument(inst, true);
}

/**
 * Copy GoatTracker instrument `id` from useGTUltraStore into the DEViLBOX instrument list
 * (what the instrument panel and MCP get_instrument read). `addMissing` lists a slot that
 * was empty until now; the engine read-back passes false and leaves song loading to loadInstruments.
 */
export function mirrorGTInstrument(id: number, addMissing: boolean): void {
  const view = useGTUltraStore.getState().instrumentData[id];
  if (!view || id < 1 || id > 63) return;
  const list = useInstrumentStore.getState();
  const existing = list.instruments.find(i => i.id === id);
  const cfg = gtInstrumentConfig(id, view);
  // Slots of a standalone SID 303 (gtUltra.sid303 on the instrument at its first slot) stay one instrument with its own name and knobs.
  const owner = list.instruments.find(i => i.synthType === 'GTUltraSynth' && i.gtUltra?.sid303 && id >= i.id && id <= i.id + 3);
  if (owner) {
    if (owner.id === id) list.updateInstrument(id, { gtUltra: { ...cfg.gtUltra, sid303: owner.gtUltra?.sid303 } });
    return;
  }
  if (existing?.synthType === 'GTUltraSynth') list.updateInstrument(id, { name: cfg.name, gtUltra: cfg.gtUltra });
  else if (!existing && addMissing && !unlisted && !isGTInstrumentEmpty(view)) list.addInstrument(cfg);
}

let unlisted = false;
/** Runs `write` without listing the slot it fills: addInstrument selects the new entry and exports the song again. */
export function writeUnlisted<T>(write: () => T): T {
  unlisted = true;
  try { return write(); } finally { unlisted = false; }
}

/** Rename GoatTracker instrument `inst` (16-byte name field: at most 15 characters plus the terminator). */
export function writeGTInstrumentName(inst: number, name: string): void {
  const clipped = name.slice(0, 15);
  useGTUltraStore.getState().engine?.setInstrumentName(inst, clipped);
  patchInstrument(inst, { name: clipped });
}

function writeRows(kind: SidTableKind, rows: Array<[row: number, l: number, r: number]>): void {
  const { engine, updateTableData } = useGTUltraStore.getState();
  const t = table(kind);
  const left = t.left.slice();
  const right = t.right.slice();
  for (const [row, l, r] of rows) {
    if (row < 0 || row >= 255) continue;
    left[row] = l & 0xFF;
    right[row] = r & 0xFF;
    engine?.setTableEntry(TABLE_INDEX[kind], 0, row, l & 0xFF);
    engine?.setTableEntry(TABLE_INDEX[kind], 1, row, r & 0xFF);
  }
  updateTableData(TABLE_INDEX[kind], left, right);
}

/** `slot` pins the adapter to one instrument (SID 303 installs four); default follows the selected one. */
export function createGoatTrackerAdapter(slot?: number): SidDesignerAdapter {
  const cur = () => slot ?? useGTUltraStore.getState().currentInstrument;
  const setPtr = (kind: SidTableKind, ptr: number) => {
    useGTUltraStore.getState().engine?.setInstrumentTablePtr(cur(), TABLE_INDEX[kind], ptr);
    patchInstrument(cur(), { [PTR_FIELD[kind]]: ptr });
  };

  return {
    currentInstrument: cur,

    readInstrument(): SidDesignerInstrument | null {
      const i = useGTUltraStore.getState().instrumentData[cur()];
      if (!i) return null;
      return {
        ad: i.ad, sr: i.sr, firstwave: i.firstwave, gatetimer: i.gatetimer, vibdelay: i.vibdelay, name: i.name,
        ptr: { wave: i.wavePtr, pulse: i.pulsePtr, filter: i.filterPtr, speed: i.speedPtr },
      };
    },

    writeInstrument(patch: SidInstrumentPatch): void {
      const engine = useGTUltraStore.getState().engine;
      const inst = cur();
      if (patch.ad !== undefined) engine?.setInstrumentAD(inst, patch.ad);
      if (patch.sr !== undefined) engine?.setInstrumentSR(inst, patch.sr);
      if (patch.firstwave !== undefined) engine?.setInstrumentFirstwave(inst, patch.firstwave);
      if (patch.gatetimer !== undefined) engine?.setInstrumentGatetimer(inst, patch.gatetimer);
      if (patch.vibdelay !== undefined) engine?.setInstrumentVibdelay(inst, patch.vibdelay);
      patchInstrument(inst, patch);
    },

    readTable: table,

    writeProgram(kind, rowCount, encode): number {
      const s = useGTUltraStore.getState();
      const inst = cur();
      const field = PTR_FIELD[kind];
      const ownPtr = s.instrumentData[inst]?.[field] ?? 0;
      const otherPtrs = s.instrumentData.filter((_, n) => n !== inst).map(i => i[field]);
      const t = table(kind);
      const alloc = allocateSequence(t.left, t.right, otherPtrs, ownPtr, rowCount);
      if (alloc.ptr === 0) return 0;
      const { left, right } = encode(alloc.ptr);
      const rows: Array<[number, number, number]> = alloc.freedRows.map(r => [r, 0, 0]);
      for (let k = 0; k < left.length; k++) rows.push([alloc.ptr - 1 + k, left[k], right[k]]);
      writeRows(kind, rows);
      if (alloc.ptr !== ownPtr) setPtr(kind, alloc.ptr);
      return alloc.ptr;
    },

    writeTableByte(kind, side, row, value): void {
      const t = table(kind);
      writeRows(kind, [[row, side === 'left' ? value : t.left[row], side === 'right' ? value : t.right[row]]]);
    },

    setTablePointer: setPtr,

    noteOn(note: number): void {
      useGTUltraStore.getState().engine?.jamNoteOn(0, note, cur());
    },

    noteOff(): void {
      useGTUltraStore.getState().engine?.jamNoteOff(0);
    },
  };
}
