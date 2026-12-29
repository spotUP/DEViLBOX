/**
 * The one row above the pads of a phone held sideways (owner 2026-12-29, "B: eight big pads plus the eight knobs"): banks,
 * program, Stop all, and everything else of the Pads page in the More box.
 *
 * Held upright (`upright`, owner 2026-12-29, "A: eight big pads, knobs below") it is the same row in the order of the
 * drawing: program, Bank A, Bank B, Stop and "...". There the box also holds Perform, the name of the program and the
 * loudness meter, which the rows it replaces and the status line had.
 */
import React, { useState, useSyncExternalStore } from 'react';
import { MoreHorizontal } from 'lucide-react';
import { useMobilePanelStore } from '@stores/useMobilePanelStore';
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

/** The name of the program as a field: written back when the field is left or Enter is pressed. */
const ProgramName: React.FC<{ id: string; name: string }> = ({ id, name }) => {
  const [draft, setDraft] = useState(name);
  const commit = () => { const next = draft.trim(); if (next && next !== name) useDrumPadStore.getState().renameProgram(id, next); else setDraft(name); };
  return (
    <label className="flex items-center gap-2 text-[10px] text-text-secondary">
      Program name
      <input type="text" value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
        className="h-11 min-w-0 flex-1 rounded border border-dark-borderLight bg-dark-bgTertiary px-2 text-xs text-text-primary outline-none focus:border-accent-primary" />
    </label>
  );
};

interface SidewaysPadsBarProps {
  volume: number;
  onVolume: (v: number) => void;
  formatVolume: (v: number) => string;
  onKillEffects: () => void;
  onLoadPreset: (id: string) => void;
  /** Edit pads: a tap opens the menu of a pad in place of playing it. */
  editing: boolean;
  onEditing: (editing: boolean) => void;
  /** A phone held upright: the order of its drawing, and the box over the whole width. */
  upright?: boolean;
  /** Upright only: opens Perform, the pads alone on the whole screen. */
  onPerform?: () => void;
}

export const SidewaysPadsBar: React.FC<SidewaysPadsBarProps> = ({
  volume, onVolume, formatVolume, onKillEffects, onLoadPreset, editing, onEditing, upright = false, onPerform,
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

  const loudness = useMobilePanelStore((st) => st.panels.find((panel) => panel.id === 'loudness'));
  const setBank = (b: PadBank) => useDrumPadStore.getState().setBank(b);
  const banks = upright && sixteen ? (
    // Eight banks have no room beside the program on an upright phone.
    <CustomSelect value={bank} onChange={(b) => setBank(b as PadBank)} options={BANKS.map((b) => ({ value: b, label: `Bank ${b}` }))} title="Bank"
      className={`${SELECT} w-24 shrink-0 justify-center`} />
  ) : BANKS.slice(0, sixteen ? 8 : 2).map((b) => (
    <Button key={b} variant={bank === b ? 'primary' : 'default'} size="sm" className={`h-11 shrink-0 ${upright ? 'min-w-[56px] !px-1' : `${sixteen ? 'min-w-[36px]' : 'min-w-[52px]'} !px-0`} text-[11px]`}
      aria-label={`Bank ${b}`} aria-pressed={bank === b} onClick={() => setBank(b)}>{upright ? `Bank ${b}` : b}</Button>
  ));
  const program = (
    <CustomSelect value={programId} onChange={(id) => useDrumPadStore.getState().loadProgram(id)} options={options} title="Program"
      className={`${SELECT} flex-1 justify-center`} />
  );
  const learnButton = learning && <Button variant="primary" size="sm" className={`h-11 !px-3 text-[11px] ${upright ? 'flex-1' : ''}`} onClick={cancelMIDIPadLearning}>Hit pad {learn.currentPad} of {learn.padCount}, or cancel</Button>;
  const editButton = editing && <Button variant="primary" size="sm" className={`h-11 !px-3 text-[11px] ${upright ? 'flex-1' : ''}`} onClick={() => onEditing(false)}>Done editing</Button>;

  return (
    <div data-sideways-pads-bar data-upright-pads-bar={upright || undefined} className={`relative z-40 flex shrink-0 flex-wrap items-center gap-1 border-b border-dark-border bg-dark-bgSecondary px-1 ${upright ? 'py-1 safe-area-top' : 'py-0.5'}`}>
      {upright ? <>{program}{banks}</> : <>{banks}{program}</>}
      {!upright && learnButton}
      {!upright && editButton}
      <Button variant="default" size="sm" className={`h-11 shrink-0 text-[11px] ${upright ? 'min-w-[48px] !border-accent-error/60 !px-2 !text-accent-error' : '!px-4'}`} aria-label="Stop all" onClick={() => getDrumPadEngine()?.stopAll()}>{upright ? 'Stop' : 'Stop all'}</Button>
      <Button variant="default" size="sm" className={`h-11 shrink-0 text-[11px] ${upright ? 'w-11 !px-0' : '!px-4'} ${more ? '!bg-dark-bgActive' : ''}`} aria-label="More" aria-expanded={more} onClick={() => setMore(!more)}>
        {upright ? <MoreHorizontal size={18} /> : 'More'}
      </Button>
      {/* Upright the row is full: what is going on takes a row of its own while it lasts. */}
      {upright && (learning || editing) && <div className="flex w-full gap-1">{learnButton}{editButton}</div>}

      {more && (
        <>
          <div data-box-backdrop className="fixed inset-0 z-40" onPointerDown={() => setMore(false)} />
          <div role="group" aria-label="More" className={`absolute right-1 top-full z-50 mt-1 flex flex-col gap-2 rounded border border-dark-borderLight bg-dark-bgSecondary p-2 shadow-xl ${upright ? 'left-1' : 'w-[380px]'}`}>
            {upright && <ProgramName key={programId} id={programId} name={programs.get(programId)?.name ?? ''} />}
            <div className="flex items-center gap-3">
              <Knob value={volume} min={0} max={2} onChange={onVolume} size={upright ? 'md' : 'sm'} label="Pad volume" color="var(--color-text)" defaultValue={0.25} formatValue={formatVolume} />
              <CustomSelect value="" onChange={(id) => { setMore(false); onLoadPreset(id); }} placeholder="Load a preset"
                options={DJ_PAD_PRESETS.map((p) => ({ value: p.id, label: p.name }))} className={`${SELECT} flex-1`} />
            </div>
            <div className="grid grid-cols-3 gap-1">
              {action('Edit pads', () => onEditing(!editing), editing)}
              {action('Dub Bus', () => setDubBus(true))}
              {action('Learn pads', startMIDIPadManualLearn)}
              {action('Export', () => void exportPadConfigs(programs.get(programId)?.name ?? ''))}
              {action('Import', importPadConfigs)}
              {upright && onPerform && action('Perform', onPerform)}
              {upright && loudness?.onPress && action('Loudness meter', loudness.onPress)}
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
