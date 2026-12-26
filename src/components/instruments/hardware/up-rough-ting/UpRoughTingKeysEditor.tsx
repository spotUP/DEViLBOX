/**
 * UpRoughTingKeysEditor.tsx - Keys mode in the editor: the same five values the front sets with Keys, Minus, Plus, X and
 * Y, each with its MIDI route (`upRoughTing.keys.<control>`).
 */
import React from 'react';
import { Knob } from '@components/controls/Knob';
import { Toggle } from '@components/controls/Toggle';
import { CustomSelect } from '@components/common/CustomSelect';
import type { UpRoughTingConfig } from '@engine/upRoughTing/upRoughTingParams';
import { TING_KEY_NAMES, TING_KEYS_RANGES, TING_SCALES, tingKeys, tingKeysRootName, withTingKeys } from '@engine/upRoughTing/upRoughTingKit';

const SCALES = TING_SCALES.map((s, i) => ({ value: String(i), label: s.name }));
const KEYS = TING_KEY_NAMES.map((name, i) => ({ value: String(i), label: name }));
const LABEL = 'text-[10px] text-text-muted';

export interface UpRoughTingKeysEditorProps {
  config: UpRoughTingConfig;
  /** Every change starts from what the store holds now. */
  change: (edit: (now: UpRoughTingConfig) => UpRoughTingConfig) => void;
  /** Keys goes on with the chosen pad, and the notes that sound end: the panel owns both. */
  onKeys: (on: boolean) => void;
  /** The name of the pad that Keys plays, as the display names it. */
  padName: string;
}

export const UpRoughTingKeysEditor: React.FC<UpRoughTingKeysEditorProps> = ({ config, change, onKeys, padName }) => {
  const keys = tingKeys(config);
  return (
    <div className="w-full max-w-3xl bg-dark-bgSecondary border border-dark-border rounded p-2 flex flex-wrap items-end gap-3">
      <div className="w-full text-[11px] font-medium text-text-secondary">Keys{keys.on ? `: ${padName} from ${tingKeysRootName(keys)}` : ''}</div>
      <Toggle label="Keys" value={keys.on} onChange={onKeys} />
      <label className="flex flex-col gap-1"><span className={LABEL}>Scale</span>
        <CustomSelect className="min-w-[9rem]" value={String(keys.scale)} options={SCALES} onChange={(v) => change((now) => withTingKeys(now, { scale: Number(v) }))} />
      </label>
      <label className="flex flex-col gap-1"><span className={LABEL}>Key</span>
        <CustomSelect className="min-w-[5rem]" value={String(keys.key)} options={KEYS} onChange={(v) => change((now) => withTingKeys(now, { key: Number(v) }))} />
      </label>
      <Knob size="sm" label="Octave" value={keys.octave} min={TING_KEYS_RANGES.octave[0]} max={TING_KEYS_RANGES.octave[1]} step={1} defaultValue={0}
        paramKey="upRoughTing.keys.octave" onChange={(v) => change((now) => withTingKeys(now, { octave: Math.round(v) }))} />
    </div>
  );
};
