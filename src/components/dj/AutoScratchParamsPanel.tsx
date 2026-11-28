/**
 * Auto Scratch Settings (SCR D2): the Up Rough demo's scratch `param_schema` (tools/scratch.py :1299) as
 * DEViLBOX controls - Records (bulk selector + per-record boxes), S950 Grit, and one knob per
 * `SCRATCH_PARAMS` entry in the demo's groups. Every control writes the DJ store; DJAutoDJ.scratchTick
 * carries the values to the planner and the scratch voice pool.
 */
import React, { useCallback, useEffect, useRef } from 'react';
import { useDJStore } from '@/stores/useDJStore';
import { Button } from '@/components/ui/Button';
import { CustomSelect } from '@components/common/CustomSelect';
import { Knob } from '@components/controls/Knob';
import { Toggle } from '@components/controls/Toggle';
import { SCRATCH_PARAMS, type ScratchParamGroup, type ScratchParamSpec, type ScratchParams } from '@/engine/dj/scratch/scratchParams';
import { SCRATCH_PROFILES, scratchStyleFor } from '@/engine/dj/scratch/scratchStyles';
import { DEMO_PROFILES, type DemoFx, type DemoProfileName } from '@/engine/dj/scratch/scratchRender';
import { SCRATCH_RECORDS, SYNTH_SOURCE_NAMES, recordSetChoices, scratchRecordsFor } from '@/engine/dj/scratch/scratchCatalogue';

const GROUPS: readonly ScratchParamGroup[] = ['Density', 'Vocabulary', 'Velocity Response', 'Placement Velocity', 'Channel FX'];

const RECORD_LABELS: Readonly<Record<string, string>> = {
  style: 'Style Decides', all: 'All Records', synth: 'Synthesized Sources', bank: 'Record Bank',
  clean: 'Clean Records', pre_scratched: 'Pre-Scratched Records', off: 'None',
};
const recordLabel = (sel: string): string =>
  RECORD_LABELS[sel] ?? (sel.startsWith('cat:') ? `Category: ${sel.slice(4).replace(/_/g, ' ')}` : sel);

const CATEGORIES: readonly string[] = [...new Set(SCRATCH_RECORDS.map((r) => r.category))].sort();

/** The value the engine uses when the key is not overridden: the demo default, or the style's profile value. */
function styleValue(spec: ScratchParamSpec, scale: number, gestureCount: number, fx: DemoFx): number {
  if (spec.default !== null) return spec.default;
  if (spec.key === 'scale') return scale;
  if (spec.key === 'gesture_count') return gestureCount;
  if (spec.key === 'density_rate') return 1;
  const k = spec.key.slice(3) as keyof DemoFx;
  return fx[k] ?? (k === 'delay_s' ? 0.18 : 0);
}

export const AutoScratchParamsPanel: React.FC = () => {
  const params = useDJStore((s) => s.autoDJScratchParams);
  const grit = useDJStore((s) => s.autoDJScratchGrit);
  const records = useDJStore((s) => s.autoDJScratchRecords);
  const scratchStyle = useDJStore((s) => s.autoDJScratchStyle);
  const djStyle = useDJStore((s) => s.autoDJStyle);
  const setConfig = useDJStore((s) => s.setAutoDJConfig);

  // docs/CONTROL_PATTERNS.md: callbacks read the latest params from a ref, never a captured copy.
  const paramsRef = useRef<ScratchParams>(params);
  useEffect(() => { paramsRef.current = params; }, [params]);

  const choice = scratchStyleFor(scratchStyle, djStyle);
  const profile = SCRATCH_PROFILES[choice.profile];
  const demoFx = DEMO_PROFILES[profile.reference as DemoProfileName]?.fx ?? {};

  const setParam = useCallback((key: string, value: number) => {
    const next: ScratchParams = { ...paramsRef.current, [key]: value };
    paramsRef.current = next;
    setConfig({ scratchParams: next });
  }, [setConfig]);

  const resetGroup = useCallback((group: ScratchParamGroup) => {
    const next: Record<string, number> = { ...paramsRef.current };
    for (const p of SCRATCH_PARAMS) if (p.group === group) delete next[p.key];
    paramsRef.current = next;
    setConfig({ scratchParams: next });
  }, [setConfig]);

  const checked = scratchRecordsFor(records);
  const isChecked = (id: string): boolean => (checked === null ? false : checked.includes(id));
  const toggleRecord = (id: string, on: boolean) => {
    const base = checked ?? [];
    setConfig({ scratchRecords: on ? [...base.filter((r) => r !== id), id] : base.filter((r) => r !== id) });
  };
  const selector = Array.isArray(records) ? 'custom' : records;

  return (
    <div className="flex flex-col gap-3 text-[10px] font-mono text-text-primary" data-testid="auto-scratch-params">
      <section className="flex flex-col gap-2 border border-dark-borderLight rounded p-2 bg-dark-bgSecondary">
        <div className="flex items-center gap-2">
          <span className="text-text-muted">Records:</span>
          <CustomSelect
            value={selector}
            onChange={(v) => setConfig({ scratchRecords: v })}
            options={[
              ...(selector === 'custom' ? [{ value: 'custom', label: 'Checked Records' }] : []),
              ...recordSetChoices().map((c) => ({ value: c, label: recordLabel(c) })),
            ]}
            className="text-[10px]"
            title="Which records Auto Scratch picks from; ticking a record below overrides this selector, as in the demo"
          />
          <div className="flex-1" />
          <Toggle label="S950 Grit" value={grit} onChange={(v) => setConfig({ scratchGrit: v })} />
        </div>
        <div className="text-text-muted">Synthesized Sources</div>
        <div className="flex flex-wrap gap-2">
          {SYNTH_SOURCE_NAMES.map((n) => (
            <Toggle key={n} label={n.replace(/_/g, ' ')} value={isChecked(n)} onChange={(v) => toggleRecord(n, v)} />
          ))}
        </div>
        {CATEGORIES.map((cat) => (
          <div key={cat} className="flex flex-col gap-1">
            <div className="text-text-muted">{cat.replace(/_/g, ' ')}</div>
            <div className="flex flex-wrap gap-2">
              {SCRATCH_RECORDS.filter((r) => r.category === cat).map((r) => (
                <Toggle key={r.id} label={r.id.replace(/_/g, ' ')} value={isChecked(r.id)} onChange={(v) => toggleRecord(r.id, v)} />
              ))}
            </div>
          </div>
        ))}
      </section>

      {GROUPS.map((group) => (
        <section key={group} className="flex flex-col gap-2 border border-dark-borderLight rounded p-2 bg-dark-bgSecondary">
          <div className="flex items-center">
            <span className="text-text-secondary">{group}</span>
            <div className="flex-1" />
            <Button variant="ghost" onClick={() => resetGroup(group)} title={`Return every ${group} control to the style's value`}>
              Reset
            </Button>
          </div>
          <div className="flex flex-wrap gap-3">
            {SCRATCH_PARAMS.filter((p) => p.group === group).map((p) => (
              <Knob
                key={`${p.key}:${choice.profile}`}
                paramKey={`scratch.${p.key}`}
                label={p.label}
                value={params[p.key] ?? styleValue(p, profile.scale, profile.gestures.length, demoFx)}
                min={p.min}
                max={p.max}
                step={p.step}
                {...(p.unit ? { unit: p.unit } : {})}
                size="sm"
                isActive={params[p.key] !== undefined}
                title={params[p.key] === undefined ? `${p.label}: set by the style until moved` : p.label}
                onChange={(v) => setParam(p.key, v)}
              />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
};
