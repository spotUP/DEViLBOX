/** D50Controls.tsx - knob panel of the Roland D-50: D50_LAYOUT, with the names, patch files and the wave ROM notice above it. */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { D50_LAYOUT } from '@/constants/synthLayouts/d50';
import { d50WithoutOldKnobs } from '@/engine/d50/d50Patch';
import { D50_NAMES, d50NameOf, d50NameWrites, type D50Name } from '@/engine/d50/d50Params';
import { Button } from '@components/ui/Button';
import { CustomSelect } from '@components/common/CustomSelect';
import { DOMSynthPanel } from './DOMSynthPanel';
import { d50Values, useD50Patches, useD50WavesMissing } from './useD50Patches';

interface D50ControlsProps {
  config: Record<string, unknown>;
  onChange: (updates: Record<string, unknown>) => void;
  instrumentId?: number;
}

const NameField: React.FC<{ name: D50Name; text: string; onWrite: (bytes: Record<string, number>) => void }> = ({ name, text, onWrite }) => {
  // The machine pads names with spaces, so a space typed at the end is only kept here until the field is left
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <label className="flex flex-col gap-1 text-[10px] text-text-secondary">
      {name.label}
      <input
        value={draft ?? text}
        maxLength={name.length}
        onChange={(e) => { setDraft(e.target.value); onWrite(d50NameWrites(name, e.target.value)); }}
        onBlur={() => setDraft(null)}
        className="w-44 px-2 py-1 bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs focus:outline-none focus:ring-1 focus:ring-accent-primary"
      />
    </label>
  );
};

export const D50Controls: React.FC<D50ControlsProps> = ({ config, onChange, instrumentId }) => {
  const stored = config.parameters as Record<string, unknown> | undefined;
  const values = useMemo(() => d50Values(stored), [stored]);
  const configRef = useRef({ stored, values });
  useEffect(() => { configRef.current = { stored, values }; }, [stored, values]);
  const fileRef = useRef<HTMLInputElement>(null);

  /** Only what changed is stored; the knobs of an older song become the bytes they stood for. */
  const write = useCallback((changed: Record<string, number>) => {
    const next: Record<string, unknown> = { ...d50WithoutOldKnobs({ ...configRef.current.stored }), ...changed };
    configRef.current = { stored: next, values: { ...configRef.current.values, ...changed } };
    onChange({ parameters: next });
  }, [onChange]);
  const fromPanel = useCallback((updates: Record<string, unknown>) => {
    const next = updates.parameters as Record<string, unknown>;
    // The panel writes lists as text and switches as true or false; the engine takes numbers
    const now = configRef.current.values;
    write(Object.fromEntries(Object.entries(next).map(([key, v]) => [key, Number(v)] as const).filter(([key, v]) => v !== now[key])));
  }, [write]);

  const { patches, current, choose, load } = useD50Patches(write);
  const wavesMissing = useD50WavesMissing(instrumentId);
  const panelConfig = useMemo(() => ({ ...config, parameters: values }), [config, values]);

  return (
    <div className="flex flex-col gap-3">
      {wavesMissing && (
        <div role="status" className="p-2 bg-dark-bgSecondary border border-accent-warning rounded text-xs text-text-primary">
          The PCM wave ROMs of the D-50 are not loaded. Synthesized partials play; partials that use a PCM wave are silent.
        </div>
      )}
      <div className="flex flex-wrap items-end gap-3">
        {D50_NAMES.map((name) => <NameField key={name.id} name={name} text={d50NameOf(name, (p) => values[`b${p}`])} onWrite={write} />)}
        <Button size="sm" onClick={() => fileRef.current?.click()}>Load Patch File</Button>
        <input
          ref={fileRef} type="file" accept=".syx" className="hidden" aria-label="D-50 patch file"
          onChange={(e) => { void load([...(e.target.files ?? [])]); e.target.value = ''; }}
        />
        {patches.length > 1 && (
          <CustomSelect
            value={String(current)} title="Patch of the loaded file" onChange={(v) => choose(Number(v))}
            options={patches.map((p, i) => ({ value: String(i), label: `${(i >> 3) + 1}${(i & 7) + 1} ${p.name}` }))}
          />
        )}
      </div>
      <DOMSynthPanel layout={D50_LAYOUT} config={panelConfig} onChange={fromPanel} instrumentId={instrumentId} />
    </div>
  );
};
