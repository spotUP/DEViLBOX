/**
 * GoatTracker presets: the one function that puts a preset on an instrument, and the preset list the instrument
 * header, the Studio designer and the DAW view show.
 */
import { DEFAULT_GTULTRA, type InstrumentConfig } from '@typedefs/instrument';
import { GT_PRESET_CATEGORY_LABELS, SID_PRESETS, presetTablePrograms, type GTSIDPreset } from '@constants/gtultraPresets';
import { gtPresetConfig } from '@constants/synthPresets/gtultra';
import { useGTUltraStore } from '@stores/useGTUltraStore';
import { notify } from '@stores/useNotificationStore';
import type { PresetBank } from '@lib/presets/presetGroups';
import { createGoatTrackerAdapter, writeGTInstrumentName } from './gtDesignerAdapter';
import { allocateSequence } from './gtTableMemory';
import { DEFAULT_SID303, getSid303, sid303FirstSlot } from './sid303';
import { SID303_PRESETS, loadSid303Preset, matchSid303Preset, sid303PresetConfig } from './sid303Presets';

const PTR_FIELD = { wave: 'wavePtr', pulse: 'pulsePtr', filter: 'filterPtr' } as const;
const isGTSlot = (id: number) => id >= 1 && id <= 63;

/**
 * Writes the whole preset to instrument `slot`: envelope, waveform, timing, name and its table rows. Tables the preset
 * does not use are switched off, so nothing of the old sound stays. False (nothing changed) when a table is full.
 */
export function applyGTPreset(preset: GTSIDPreset, slot = useGTUltraStore.getState().currentInstrument): boolean {
  const { instrumentData, tableData } = useGTUltraStore.getState();
  const own = instrumentData[slot];
  if (!own || !isGTSlot(slot)) return false;
  if (sid303FirstSlot(slot) !== undefined) {
    notify.warning('Preset not loaded: this instrument is part of a SID 303. Choose another instrument.');
    return false;
  }
  const programs = presetTablePrograms(preset);
  // Every table is checked before the first write.
  const full = programs.find(({ kind, left }) => {
    const field = PTR_FIELD[kind];
    const others = instrumentData.filter((_, n) => n !== slot).map((i) => i[field]);
    return allocateSequence(tableData[kind].left, tableData[kind].right, others, own[field], left.length).ptr === 0;
  });
  if (full) {
    notify.warning(`Preset not loaded: the ${full.kind} table is full. Remove unused ${full.kind} rows to make room.`);
    return false;
  }
  const adapter = createGoatTrackerAdapter(slot);
  const { ad, sr, firstwave, vibdelay, gatetimer } = gtPresetConfig(preset);
  adapter.writeInstrument({ ad, sr, firstwave, vibdelay, gatetimer });
  for (const kind of ['wave', 'pulse', 'filter'] as const) {
    const program = programs.find((p) => p.kind === kind);
    if (program) adapter.writeProgram(kind, program.left.length, () => program);
    else adapter.setTablePointer(kind, 0);
  }
  adapter.setTablePointer('speed', 0);
  writeGTInstrumentName(slot, preset.name);
  return true;
}

/** With no engine yet, starts it and writes once its own read-back has landed (same wait as the standalone SID 303s). */
function applyWhenRunning(preset: GTSIDPreset, slot: number): boolean {
  if (useGTUltraStore.getState().engine) return applyGTPreset(preset, slot);
  void import('@engine/gtultra/startGTUltraEngine')
    .then((m) => m.startGTUltraEngine())
    .then((engine) => { if (engine) setTimeout(() => applyGTPreset(preset, slot), 500); });
  return true;
}

/**
 * The preset menu of GoatTracker instrument `id`: SID 303 presets for a SID 303, else the GoatTracker list.
 * `instrument` and `onChange` are the entry in the instrument list, for sounds that live there: a standalone SID 303
 * (its knobs and name) and a drum pad, which has no GoatTracker slot.
 */
export function gtPresetBank(id: number, instrument?: InstrumentConfig, onChange?: (updates: Partial<InstrumentConfig>) => void): PresetBank {
  const gtUltra = { ...DEFAULT_GTULTRA, ...instrument?.gtUltra };
  const set = isGTSlot(id) ? sid303FirstSlot(id) : undefined;
  if (gtUltra.sid303 || set !== undefined) {
    const own = { ...DEFAULT_SID303, ...gtUltra.sid303 };
    const matched = matchSid303Preset(set === undefined ? own : getSid303(set)?.cfg);
    return {
      presets: SID303_PRESETS,
      current: matched || (gtUltra.sid303 ? undefined : ''),
      onSelect: (name) => {
        const preset = SID303_PRESETS.find((p) => p.name === name);
        if (!preset) return false;
        if (set !== undefined) {
          if (!loadSid303Preset(name, 0, 0, set)) return false;
          if (gtUltra.sid303) onChange?.({ name });
        } else {
          onChange?.({ name, gtUltra: { ...gtUltra, sid303: sid303PresetConfig(preset, own) } });
        }
        return true;
      },
    };
  }
  // The instrument holds at most 15 characters of the name.
  const held = instrument?.name ?? useGTUltraStore.getState().instrumentData[id]?.name;
  return {
    current: SID_PRESETS.find((p) => p.name.slice(0, 15) === held?.slice(0, 15))?.name,
    presets: SID_PRESETS.map((p) => ({ name: p.name, group: GT_PRESET_CATEGORY_LABELS[p.category] })),
    onSelect: (name) => {
      const preset = SID_PRESETS.find((p) => p.name === name);
      if (!preset) return false;
      if (isGTSlot(id)) return applyWhenRunning(preset, id);
      onChange?.({ name, gtUltra: gtPresetConfig(preset) });
      return true;
    },
  };
}
