/**
 * LemusRomPanel.tsx - the lemus machines with a CPU (SH-101, TB-303) shown with their own panels: upstream's JUCE views
 * (machines/<id>/plugin/HardwareView.cpp), compiled to public/lemus-ui by juce-wasm/lemus-ui. They write
 * `instrument.lemus.params`. Without the CPU ROM everything plays; what only the CPU reads does nothing, and the sentence
 * above the panel and the panel's own status line say so. A panel key with a note plays it until the ROM is there
 * (useLemusPanelKeys).
 */
import React, { useMemo } from 'react';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useTransportStore } from '@/stores/useTransportStore';
import { showRomDialogForInstrument } from '@/stores/useRomDialogStore';
import { Button } from '@components/ui/Button';
import { LEMUS_CONFIG_KEY, LEMUS_MACHINES, LEMUS_PANEL_TYPES, lemusValues, type LemusConfig, type LemusMachine, type LemusSynthType } from '@engine/lemus/lemusMachines';
import { LemusHardwareUI, type LemusPanel, type LemusPanelSource } from './LemusHardwareUI';
import { useLemusLive } from '@/packages/lemus-shared/useLemusLive';
import { useLemusPanelKeys, useLemusRomStored } from './useLemusPanelKeys';

const RomPanel: React.FC<{ panel: LemusPanel; synthType: LemusSynthType; instrumentId?: number }> = ({ panel, synthType, instrumentId }) => {
  const machine: LemusMachine = LEMUS_MACHINES[synthType];
  const stored = useInstrumentStore((s) => s.instruments.find((i) => i.id === instrumentId)?.[LEMUS_CONFIG_KEY] as LemusConfig | undefined);
  const lamps = useLemusLive(machine, instrumentId);
  const hasRom = useLemusRomStored(machine);
  const keys = useLemusPanelKeys(instrumentId, hasRom);
  const values = useMemo(() => lemusValues(machine, stored?.params), [machine, stored]);
  // What the panel's status line reads of the song: its tempo while it clocks the unit's own sequencer, else 0.
  const sync = machine.params.findIndex((p) => p.key === 'sync');
  const bpm = useTransportStore((s) => (s.isPlaying && hasRom && values[sync] > 0.5 ? s.bpm : 0));
  const levels = useMemo(() => [bpm], [bpm]);
  // The store writes once per frame and keeps the last write only: each write carries the whole config.
  const write: LemusPanelSource['write'] = (index, value, params) => {
    if (keys.press(machine.params[index], value > 0.5)) return; // a note, not a setting
    // A key that sounds as a note is no setting: it stays as it is stored.
    const settings = params.map((v, i) => (keys.playsNote(machine.params[i]) ? values[i] : v));
    if (instrumentId !== undefined) useInstrumentStore.getState().updateInstrumentRealtime(instrumentId, { [LEMUS_CONFIG_KEY]: { ...stored, params: settings } });
  };
  return (
    <div className="[column-span:all] flex flex-col gap-2 w-full flex-1 min-h-0">
      {machine.rom && !hasRom && (
        /* As wide as the panel and no wider: on a phone the frame scales the view to its widest line (FaceplateTouchFrame). */
        <div className="w-0 min-w-full flex flex-wrap items-center gap-3 p-2 rounded border border-dark-border bg-dark-bgSecondary" data-lemus-rom="missing">
          <span className="flex-1 basis-40 min-w-0 text-[11px] text-text-secondary">{machine.rom.missing}</span>
          <Button size="sm" onClick={() => { if (instrumentId !== undefined) showRomDialogForInstrument(instrumentId, synthType, 'asked'); }}>Load CPU ROM</Button>
        </div>
      )}
      <LemusHardwareUI panel={panel} source={{ values, write, lamps, levels, rom: hasRom }} instrumentId={instrumentId} />
    </div>
  );
};

/** One component for each machine of the table that has a panel, by synth type */
export const LEMUS_ROM_PANELS: Partial<Record<LemusSynthType, React.FC<{ instrumentId?: number }>>> = Object.fromEntries(LEMUS_PANEL_TYPES.map((synthType) => {
  const machine: LemusMachine = LEMUS_MACHINES[synthType];
  const panel: LemusPanel = { id: machine.id, name: machine.label ?? machine.id, ...machine.panel! };
  const Panel: React.FC<{ instrumentId?: number }> = ({ instrumentId }) => <RomPanel key={instrumentId} panel={panel} synthType={synthType} instrumentId={instrumentId} />;
  return [synthType, Panel];
}));
