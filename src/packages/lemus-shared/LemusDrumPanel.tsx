/**
 * LemusDrumPanel.tsx - a packaged machine of the lemus project with ROMs, shown with its own panel: LemusHardwareUI with the
 * note about the ROMs that are missing, the panel keys that play notes until the CPU's ROM is there, the song's tempo for the
 * status line, and the machine's lamps. Nothing here blocks playing.
 */
import React, { useMemo, useState } from 'react';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useTransportStore } from '@stores/useTransportStore';
import { LemusHardwareUI, type LemusPanel, type LemusPanelSource } from '@components/instruments/hardware/lemus/LemusHardwareUI';
import { useLemusPanelKeys } from '@components/instruments/hardware/lemus/useLemusPanelKeys';
import { lemusValues, type LemusMachine } from './machine';
import { RomNote } from './RomNote';
import { useLemusLive } from './useLemusLive';
import { useStoredRoms } from './useStoredRoms';

interface Props { panel: LemusPanel; machine: LemusMachine; synthType: string; instrumentId?: number; /** Which unit, for a panel of more than one */ model?: number }

export const LemusDrumPanel: React.FC<Props> = ({ panel, machine, synthType, instrumentId, model }) => {
  const stored = useInstrumentStore((s) => s.instruments.find((i) => i.id === instrumentId)?.lemus);
  const [live, setLive] = useState<readonly number[]>([]);
  const lamps = useLemusLive(machine, instrumentId, setLive);
  const roms = useStoredRoms(machine.roms);
  const hasCpu = Array.from({ length: machine.roms?.program ?? 1 }).every((_, i) => roms[i] === true);
  const keys = useLemusPanelKeys(instrumentId, hasCpu);
  const values = useMemo(() => lemusValues(machine, stored?.params), [machine, stored]);
  const sync = machine.params.findIndex((p) => p.key === 'sync');
  const bpm = useTransportStore((s) => (s.isPlaying && hasCpu && values[sync] > 0.5 ? s.bpm : 0));
  // What the adapters read (juce-wasm/lemus-ui/machines): the song's tempo, which ROM files are here, the unit's own readings
  const levels = useMemo(() => [bpm, ...(machine.roms?.files ?? []).map((_, i) => Number(roms[i] === true)), ...(model === undefined ? [] : [model]), ...live], [machine, bpm, roms, live, model]);
  // The store writes once per frame and keeps the last write only: each write carries the whole config.
  const write: LemusPanelSource['write'] = (index, value, params) => {
    if (keys.press(machine.params[index], value > 0.5)) return; // a note, not a setting
    const settings = params.map((v, i) => (keys.playsNote(machine.params[i]) ? values[i] : v));
    if (instrumentId !== undefined) useInstrumentStore.getState().updateInstrumentRealtime(instrumentId, { lemus: { ...stored, params: settings } });
  };
  return (
    <div className="[column-span:all] flex flex-col gap-2 w-full flex-1 min-h-0">
      <RomNote roms={machine.roms} stored={roms} synthType={synthType} instrumentId={instrumentId} />
      <LemusHardwareUI panel={panel} source={{ values, write, lamps, levels, rom: hasCpu }} instrumentId={instrumentId} />
    </div>
  );
};
