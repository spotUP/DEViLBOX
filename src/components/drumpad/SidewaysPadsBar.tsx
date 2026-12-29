/**
 * The one row above the pads of a phone held sideways (owner 2026-12-29, "B: eight big pads plus the eight knobs"): banks,
 * program, Stop all, and everything else of the Pads page in the More box.
 */
import React, { useState, useSyncExternalStore } from 'react';
import { CustomSelect } from '@components/common/CustomSelect';
import { Knob } from '@components/controls/Knob';
import { Modal } from '@components/ui/Modal';
import { ModalHeader } from '@components/ui/ModalHeader';
import { Button } from '@components/ui/Button';
import { DubBusPanel } from '../dub/DubBusPanel';
import { DJ_PAD_PRESETS } from '../../constants/djPadPresets';
import {
  cancelMIDIPadLearning, getDrumPadEngine, getMIDIPadLearningStatus, getMIDIPadLearningVersion, startMIDIPadManualLearn, subscribeMIDIPadLearning,
} from '@/hooks/drumpad/useMIDIPadRouting';
import { useDrumPadStore } from '@/stores/useDrumPadStore';
import type { PadBank } from '@/types/drumpad';
import { MPK_SLOT_COUNT, mpkSlotId, mpkSlotName } from '@/types/drumpad';
import { exportPadConfigs, importPadConfigs } from './padConfigFile';

const SELECT = 'h-11 min-w-0 rounded border border-dark-borderLight bg-dark-bgTertiary text-[11px] text-text-primary';
const BANKS: readonly PadBank[] = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

interface SidewaysPadsBarProps {
  volume: number;
  onVolume: (v: number) => void;
  formatVolume: (v: number) => string;
  onKillEffects: () => void;
  onLoadPreset: (id: string) => void;
  /** Edit pads: a tap opens the menu of a pad in place of playing it. */
  editing: boolean;
  onEditing: (editing: boolean) => void;
}

export const SidewaysPadsBar: React.FC<SidewaysPadsBarProps> = ({
  volume, onVolume, formatVolume, onKillEffects, onLoadPreset, editing, onEditing,
}) => {
  const programs = useDrumPadStore((s) => s.programs);
  const programId = useDrumPadStore((s) => s.currentProgramId);
  const bank = useDrumPadStore((s) => s.currentBank);
  const sixteen = useDrumPadStore((s) => s.controllerPadCount) >= 16;
  const [more, setMore] = useState(false);
  const [dubBus, setDubBus] = useState(false);
  useSyncExternalStore(subscribeMIDIPadLearning, getMIDIPadLearningVersion);
  const learn = getMIDIPadLearningStatus();
  const learning = learn.mode === 'manual';

  const slots = Array.from({ length: MPK_SLOT_COUNT }, (_, i) => ({ value: mpkSlotId(i + 1), label: programs.get(mpkSlotId(i + 1))?.name ?? mpkSlotName(i + 1) }));
  // A loaded preset is a program of its own, outside the eight slots.
  const options = slots.some((o) => o.value === programId) ? slots : [...slots, { value: programId, label: programs.get(programId)?.name ?? programId }];
  const action = (label: string, run: () => void, on = false) => (
    <Button variant={on ? 'primary' : 'default'} size="sm" className="h-11 !px-3 text-[11px]" onClick={() => { setMore(false); run(); }}>{label}</Button>
  );

  return (
    <div data-sideways-pads-bar className="relative z-40 flex shrink-0 items-center gap-1 border-b border-dark-border bg-dark-bgSecondary px-1 py-0.5">
      {BANKS.slice(0, sixteen ? 8 : 2).map((b) => (
        <Button key={b} variant={bank === b ? 'primary' : 'default'} size="sm" className={`h-11 ${sixteen ? 'min-w-[36px]' : 'min-w-[52px]'} !px-0 text-[11px]`}
          aria-label={`Bank ${b}`} aria-pressed={bank === b} onClick={() => useDrumPadStore.getState().setBank(b)}>{b}</Button>
      ))}
      <CustomSelect value={programId} onChange={(id) => useDrumPadStore.getState().loadProgram(id)} options={options} title="Program"
        className={`${SELECT} flex-1 justify-center`} />
      {learning && <Button variant="primary" size="sm" className="h-11 !px-3 text-[11px]" onClick={cancelMIDIPadLearning}>Hit pad {learn.currentPad} of {learn.padCount}, or cancel</Button>}
      {editing && <Button variant="primary" size="sm" className="h-11 !px-3 text-[11px]" onClick={() => onEditing(false)}>Done editing</Button>}
      <Button variant="default" size="sm" className="h-11 !px-4 text-[11px]" onClick={() => getDrumPadEngine()?.stopAll()}>Stop all</Button>
      <Button variant="default" size="sm" className={`h-11 !px-4 text-[11px] ${more ? '!bg-dark-bgActive' : ''}`} aria-expanded={more} onClick={() => setMore(!more)}>More</Button>

      {more && (
        <>
          <div data-box-backdrop className="fixed inset-0 z-40" onPointerDown={() => setMore(false)} />
          <div role="group" aria-label="More" className="absolute right-1 top-full z-50 mt-1 flex w-[380px] flex-col gap-2 rounded border border-dark-borderLight bg-dark-bgSecondary p-2 shadow-xl">
            <div className="flex items-center gap-3">
              <Knob value={volume} min={0} max={2} onChange={onVolume} size="sm" label="Pad volume" color="var(--color-text)" defaultValue={0.25} formatValue={formatVolume} />
              <CustomSelect value="" onChange={(id) => { setMore(false); onLoadPreset(id); }} placeholder="Load a preset"
                options={DJ_PAD_PRESETS.map((p) => ({ value: p.id, label: p.name }))} className={`${SELECT} flex-1`} />
            </div>
            <div className="grid grid-cols-3 gap-1">
              {action('Edit pads', () => onEditing(!editing), editing)}
              {action('Dub Bus', () => setDubBus(true))}
              {action('Learn pads', startMIDIPadManualLearn)}
              {action('Export', () => void exportPadConfigs(programs.get(programId)?.name ?? ''))}
              {action('Import', importPadConfigs)}
              <Button variant="danger" size="sm" className="h-11 !px-3 text-[11px]" title="Stops the dub bus, the master effects, held pads and note repeats, not the music"
                onClick={() => { setMore(false); onKillEffects(); }}>Kill effects</Button>
            </div>
          </div>
        </>
      )}
      <Modal isOpen={dubBus} onClose={() => setDubBus(false)}>
        <ModalHeader title="Dub Bus" onClose={() => setDubBus(false)} />
        <div className="min-h-0 overflow-y-auto p-3"><DubBusPanel inline /></div>
      </Modal>
    </div>
  );
};
