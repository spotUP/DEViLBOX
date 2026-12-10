/**
 * SweepDialog — write a template sweep for one master effect parameter onto
 * the Global automation lane (plan master-fx-automation-lanes 5.3).
 */

import React, { useState } from 'react';
import { Modal } from '@components/ui/Modal';
import { ModalHeader } from '@components/ui/ModalHeader';
import { ModalFooter } from '@components/ui/ModalFooter';
import { Button } from '@components/ui/Button';
import { Knob } from '@components/controls/Knob';
import { Toggle } from '@components/controls/Toggle';
import { CustomSelect } from '@components/common/CustomSelect';
import { useAudioStore } from '@stores/useAudioStore';
import { useTrackerStore } from '@stores/useTrackerStore';
import { useCursorStore } from '@stores/useCursorStore';
import { useAutomationStore } from '@stores/useAutomationStore';
import { masterFxAutomationGroups } from '@hooks/useChannelAutomationParams';
import {
  getMasterFxParamDefs, masterFxParamId, normalizeMasterFx, type MasterFxParamDef,
} from '@engine/automation/MasterFxAutomationParams';
import {
  SWEEP_TEMPLATES, CYCLIC_TEMPLATES, insertShapeOverRange, type SweepTemplate, type SweepSegment,
} from '@lib/automation/sweep';

export interface SweepDialogProps {
  isOpen: boolean;
  onClose: () => void;
  /** Effect preselected from the card that opened the dialog. */
  effectId: string;
}

const RANGES = ['This Pattern', 'Selection', 'Next 1 Patterns', 'Next 2 Patterns', 'Next 4 Patterns', 'Next 8 Patterns'] as const;
type SweepRange = typeof RANGES[number];
const RANGE_LABEL: Record<SweepRange, string> = {
  'This Pattern': 'This Pattern', 'Selection': 'Selection',
  'Next 1 Patterns': 'Next Pattern', 'Next 2 Patterns': 'Next 2 Patterns',
  'Next 4 Patterns': 'Next 4 Patterns', 'Next 8 Patterns': 'Next 8 Patterns',
};

/** Pattern segments covered by a range choice, in song order from the cursor. */
function segmentsFor(range: SweepRange): SweepSegment[] {
  const { patterns, currentPatternIndex, patternOrder, currentPositionIndex } = useTrackerStore.getState();
  const current = patterns[currentPatternIndex];
  if (!current) return [];
  if (range === 'This Pattern') return [{ patternId: current.id, rowStart: 0, rowEnd: current.length - 1 }];
  if (range === 'Selection') {
    const sel = useCursorStore.getState().selection;
    if (!sel) return [];
    const a = Math.min(sel.startRow, sel.endRow);
    const b = Math.max(sel.startRow, sel.endRow);
    return [{ patternId: current.id, rowStart: a, rowEnd: Math.min(b, current.length - 1) }];
  }
  const count = Number(range.split(' ')[1]);
  const out: SweepSegment[] = [];
  for (let i = 0; i < count; i++) {
    const p = patterns[patternOrder[currentPositionIndex + i] ?? -1];
    if (!p) break;
    out.push({ patternId: p.id, rowStart: 0, rowEnd: p.length - 1 });
  }
  return out;
}

export const SweepDialog: React.FC<SweepDialogProps> = ({ isOpen, onClose, effectId }) => {
  const effects = useAudioStore((s) => s.masterEffects);
  const effect = effects.find((e) => e.id === effectId);
  const defs = effect ? getMasterFxParamDefs(effect.type) : [];
  const [paramKey, setParamKey] = useState<string>(defs[0]?.key ?? '');
  const def: MasterFxParamDef | undefined = defs.find((d) => d.key === paramKey) ?? defs[0];
  const [template, setTemplate] = useState<SweepTemplate>('Rise');
  const [range, setRange] = useState<SweepRange>('This Pattern');
  const [from, setFrom] = useState<number | null>(null);
  const [to, setTo] = useState<number | null>(null);
  const [cycles, setCycles] = useState('4');
  const [returnToStart, setReturnToStart] = useState(true);

  if (!effect || !def) return null;
  const fromValue = from ?? def.min;
  const toValue = to ?? def.max;
  const label = masterFxAutomationGroups(effects).find((g) => g.params.some((p) => p.key.startsWith(`masterFx.${effectId}.`)))?.label ?? effect.type;

  const apply = () => {
    const segments = segmentsFor(range);
    const lengths = new Map(useTrackerStore.getState().patterns.map((p) => [p.id, p.length]));
    const param = masterFxParamId(effectId, def.key);
    insertShapeOverRange(
      param, segments, template, normalizeMasterFx(def, fromValue), normalizeMasterFx(def, toValue),
      CYCLIC_TEMPLATES.has(template) ? Number(cycles) : 1, returnToStart,
      (id) => lengths.get(id) ?? 0,
    );
    // Show the lane so the written sweep is visible.
    useAutomationStore.getState().addActiveParameter(-1, param);
    onClose();
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} size="sm">
      <ModalHeader title="Add Sweep" subtitle={label} onClose={onClose} />
      <div className="p-3 flex flex-col gap-3 text-[10px] font-mono text-text-secondary">
        <label className="flex flex-col gap-1">Parameter
          <CustomSelect
            value={def.key}
            onChange={(k) => { setParamKey(k); setFrom(null); setTo(null); }}
            options={defs.map((d) => ({ value: d.key, label: d.label }))}
          />
        </label>
        <label className="flex flex-col gap-1">Template
          <CustomSelect value={template} onChange={(v) => setTemplate(v as SweepTemplate)}
            options={SWEEP_TEMPLATES.map((t) => ({ value: t, label: t }))} />
        </label>
        <label className="flex flex-col gap-1">Range
          <CustomSelect value={range} onChange={(v) => setRange(v as SweepRange)}
            options={RANGES.map((r) => ({ value: r, label: RANGE_LABEL[r], disabled: r === 'Selection' && !useCursorStore.getState().selection }))} />
        </label>
        {CYCLIC_TEMPLATES.has(template) && (
          <label className="flex flex-col gap-1">Cycles
            <CustomSelect value={cycles} onChange={setCycles}
              options={['1', '2', '4', '8', '16'].map((c) => ({ value: c, label: c }))} />
          </label>
        )}
        <div className="flex justify-around">
          <Knob label="From" value={fromValue} min={def.min} max={def.max} unit={def.unit}
            logarithmic={def.scale === 'log'} onChange={setFrom} size="md" />
          <Knob label="To" value={toValue} min={def.min} max={def.max} unit={def.unit}
            logarithmic={def.scale === 'log'} onChange={setTo} size="md" />
        </div>
        <Toggle label="Return To Start Value After" value={returnToStart} onChange={setReturnToStart} />
      </div>
      <ModalFooter align="right">
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button variant="primary" onClick={apply}>Apply</Button>
      </ModalFooter>
    </Modal>
  );
};
