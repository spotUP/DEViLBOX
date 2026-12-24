/**
 * GoatTracker sounds on drum pads. A pad has no instrument number of its own (its id starts at 50000), so each pad
 * gets one free instrument slot of the song. The slot's name, "Drum Pad N", is the only record of who owns it: it is
 * saved in the .sng, so the pad finds its slot again after a reload, and another song simply has none yet.
 */
import { DEFAULT_GTULTRA, type GTUltraConfig } from '@typedefs/instrument';
import { SID_PRESETS, presetTablePrograms, type GTSIDPreset } from '@constants/gtultraPresets';
import { useDrumPadStore } from '@stores/useDrumPadStore';
import { useFormatStore } from '@stores/useFormatStore';
import { useGTUltraStore } from '@stores/useGTUltraStore';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { notify } from '@stores/useNotificationStore';
import { applyGTPreset } from './gtPresets';
import { createGoatTrackerAdapter, mirrorGTInstrument, writeGTInstrumentName, writeUnlisted } from './gtDesignerAdapter';
import { sequenceRows, usedRowMask } from './gtTableMemory';
import { findFreeSid303Slot, patternRefs } from './sid303';

const PTR_FIELD = { wave: 'wavePtr', pulse: 'pulsePtr', filter: 'filterPtr' } as const;
const KINDS = ['wave', 'pulse', 'filter'] as const;
type Programs = ReturnType<typeof useDrumPadStore.getState>['programs'];

const padName = (padId: number) => `Drum Pad ${padId}`;
const isGoatTrackerSong = () => useFormatStore.getState().editorMode === 'goattracker';

/** Slots the pad owns. A list instrument with another name at that number has taken the slot over. */
function ownedSlots(padId: number): number[] {
  const name = padName(padId);
  const { instruments } = useInstrumentStore.getState();
  return useGTUltraStore.getState().instrumentData.flatMap((view, slot) =>
    slot > 0 && view.name === name && !instruments.some((i) => i.id === slot && i.name !== name) ? [slot] : []);
}

const envelope = ({ ad, sr, firstwave, vibdelay, gatetimer }: GTUltraConfig) => ({ ad, sr, firstwave, vibdelay, gatetimer });

/** The slot holds this sound already: envelope bytes and table rows (a program's last row is a jump that depends on where it landed). */
function holds(slot: number, sound: GTUltraConfig, preset?: GTSIDPreset): boolean {
  const { instrumentData, tableData } = useGTUltraStore.getState();
  const view = instrumentData[slot];
  const bytes = envelope(sound);
  if ((Object.keys(bytes) as Array<keyof typeof bytes>).some((k) => view[k] !== bytes[k])) return false;
  const programs = preset ? presetTablePrograms(preset) : [];
  return KINDS.every((kind) => {
    const ptr = view[PTR_FIELD[kind]];
    const program = programs.find((p) => p.kind === kind);
    if (!program || !ptr) return !program && !ptr;
    const { left, right } = tableData[kind];
    return Array.from({ length: program.left.length - 1 }, (_, i) => i)
      .every((i) => left[ptr - 1 + i] === program.left[i] && right[ptr - 1 + i] === program.right[i]);
  });
}

/** Switch the slot's tables off and clear the rows only it used, so changing presets does not fill the tables. */
function clearTables(slot: number): void {
  const adapter = createGoatTrackerAdapter(slot);
  for (const kind of KINDS) {
    const { instrumentData, tableData } = useGTUltraStore.getState();
    const field = PTR_FIELD[kind];
    const { left, right } = tableData[kind];
    const ptr = instrumentData[slot][field];
    if (!ptr) continue;
    const used = usedRowMask(left, right, instrumentData.filter((_, n) => n !== slot).map((i) => i[field]), ptr);
    for (const row of sequenceRows(left, ptr)) {
      if (used[row]) continue;
      adapter.writeTableByte(kind, 'left', row, 0);
      adapter.writeTableByte(kind, 'right', row, 0);
    }
    adapter.setTablePointer(kind, 0);
  }
}

function writeSound(slot: number, padId: number, sound: GTUltraConfig, preset?: GTSIDPreset): boolean {
  return writeUnlisted(() => {
    clearTables(slot);
    if (preset && !applyGTPreset(preset, slot)) return false;
    // shortcut: table pointers without a preset name are dropped (they mean rows of another song), carry the rows on the pad when pads can hold own tables
    createGoatTrackerAdapter(slot).writeInstrument(envelope(sound));
    writeGTInstrumentName(slot, padName(padId));
    return true;
  });
}

/** In a GoatTracker song the slot is an instrument of the song: list it, and leave the user's selection alone. */
function listSlot(slot: number): void {
  const { instruments, currentInstrumentId } = useInstrumentStore.getState();
  if (!isGoatTrackerSong() || instruments.some((i) => i.id === slot)) return;
  mirrorGTInstrument(slot, true);
  useInstrumentStore.setState({ currentInstrumentId });
}

let warnedAt = -Infinity;

/**
 * The slot that plays pad `padId` of the current program, filled with the pad's sound; 0 when there is none to give.
 * A slot that patterns play is never rewritten: a changed pad moves to a free one.
 */
export function gtPadSlot(padId: number): number {
  const { programs, currentProgramId } = useDrumPadStore.getState();
  const config = programs.get(currentProgramId)?.pads.find((p) => p.id === padId)?.synthConfig;
  if (config?.synthType !== 'GTUltraSynth') return 0;
  const sound = { ...DEFAULT_GTULTRA, ...config.gtUltra };
  const preset = SID_PRESETS.find((p) => p.name === sound.name);

  const owned = ownedSlots(padId);
  const ready = owned.find((slot) => holds(slot, sound, preset));
  if (ready) return ready;
  const played = patternRefs().instruments;
  const listed = new Set(useInstrumentStore.getState().instruments.map((i) => i.id));
  const slot = owned.find((s) => !played.has(s)) ?? findFreeSid303Slot(1, listed);
  if (!slot) {
    if (performance.now() - warnedAt > 5000) {
      warnedAt = performance.now();
      notify.warning(`Drum pad ${padId} is silent: this song uses all 63 GoatTracker instruments. Remove one to make room.`);
    }
    return 0;
  }
  if (!writeSound(slot, padId, sound, preset)) return 0;
  listSlot(slot);
  return slot;
}

/** Give the slots of pad `padId` back to the song; one that patterns play stays. */
function freePadSlots(padId: number): void {
  const played = patternRefs().instruments;
  for (const slot of ownedSlots(padId)) {
    if (played.has(slot)) continue;
    writeUnlisted(() => {
      clearTables(slot);
      createGoatTrackerAdapter(slot).writeInstrument({ ad: 0, sr: 0, firstwave: 0, vibdelay: 0, gatetimer: 0 });
      writeGTInstrumentName(slot, '');
    });
    const list = useInstrumentStore.getState();
    if (list.instruments.some((i) => i.id === slot)) list.deleteInstrument(slot);
  }
}

const gtPads = (programs: Programs) =>
  new Set([...programs.values()].flatMap((p) => p.pads.filter((pad) => pad.synthConfig?.synthType === 'GTUltraSynth').map((pad) => pad.id)));

/**
 * Frees a pad's slot when its GoatTracker sound is removed or replaced in every program. Returns the unsubscribe.
 * shortcut: a sound removed while the engine is off keeps its slot in the saved song, sweep at load when that shows up
 */
export function watchPadSlots(): () => void {
  return useDrumPadStore.subscribe((state, prev) => {
    if (state.programs === prev.programs || !useGTUltraStore.getState().engine?.songReady) return;
    const now = gtPads(state.programs);
    for (const padId of gtPads(prev.programs)) if (!now.has(padId)) freePadSlots(padId);
  });
}
