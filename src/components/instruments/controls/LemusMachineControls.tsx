/**
 * LemusMachineControls.tsx - the plain editor of a lemus machine that has a CPU ROM (SH-101, TB-303): every control from the
 * machine's table, one section per panel section. The note keys of the TB-303 play notes until its ROM is there. What only the CPU reads is marked while the ROM is not there, with the
 * sentence that says what is missing and the button that loads it. Nothing here blocks playing.
 */
import React, { useEffect, useRef } from 'react';
import { Knob } from '@components/controls/Knob';
import { Toggle } from '@components/controls/Toggle';
import { CustomSelect } from '@components/common/CustomSelect';
import { Button } from '@components/ui/Button';
import { LEMUS_CONFIG_KEY, LEMUS_MACHINES, lemusPresetValues, lemusValues, lemusWithValue, type LemusConfig, type LemusMachine, type LemusParam } from '@engine/lemus/lemusMachines';
import { DEVILBOX_SOURCE_URL, LEMUS_SOURCE_URL } from '@/packages/lemus-shared/source';
import { showRomDialogForInstrument } from '@/stores/useRomDialogStore';
import { ParamSection, ParamKnobCell, PARAM_LABEL } from '../shared/ParamSection';
import { useLemusLive } from '@/packages/lemus-shared/useLemusLive';
import type { PackageControlsProps } from '@engine/registry/SynthDescriptor';
import { useLemusPanelKeys, useLemusRomStored } from '../hardware/lemus/useLemusPanelKeys';

export interface LemusMachineControlsProps {
  synthType: 'LemusSH101' | 'LemusTB303';
  config: Partial<LemusConfig>;
  onChange: (config: LemusConfig) => void;
  /** The instrument whose live voice reports the lamps and its memory */
  instrumentId?: number;
}

const SELECT_CLASS = 'bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs px-2 py-1';
const LINK_CLASS = 'text-accent-primary underline';
const isOnOff = (p: LemusParam): boolean => p.choices?.length === 2 && p.choices[0] === 'Off' && p.choices[1] === 'On';

export const LemusMachineControls: React.FC<LemusMachineControlsProps> = ({ synthType, config, onChange, instrumentId }) => {
  const machine: LemusMachine = LEMUS_MACHINES[synthType];
  const values = lemusValues(machine, config.params);
  const configRef = useRef({ ...config, params: values });
  useEffect(() => { configRef.current = { ...config, params: lemusValues(machine, config.params) }; }, [config, machine]);
  const lamps = useLemusLive(machine, instrumentId);
  const hasRom = useLemusRomStored(machine);
  const keys = useLemusPanelKeys(instrumentId, hasRom);

  const write = (params: number[]) => {
    configRef.current = { ...configRef.current, params };
    onChange(configRef.current);
  };
  const set = (index: number, value: number) => write(lemusWithValue(machine, configRef.current.params, index, value));
  const loadPreset = (name: string) => {
    const preset = machine.presets.find((p) => p.name === name);
    if (!preset) return;
    // A preset is a sound: the sequencer stays as it is
    const sound = lemusPresetValues(machine, preset);
    write(sound.map((value, i) => (machine.params[i].needsRom ? configRef.current.params[i] : value)));
  };

  const control = (p: LemusParam, index: number) => {
    const value = values[index];
    const waits = p.needsRom && !hasRom && !keys.playsNote(p);
    const label = waits ? `${p.name} (needs ROM)` : p.name;
    if (p.button) {
      const isDown = value > 0.5 || keys.isDown(p);
      const press = (on: boolean) => { if (!keys.press(p, on) && (configRef.current.params[index] > 0.5) !== on) set(index, on ? 1 : 0); };
      return (
        <Button
          key={p.key} size="sm" variant={isDown ? 'primary' : 'default'} disabled={waits} aria-pressed={isDown} aria-label={label} title={label}
          onPointerDown={(e) => { if (e.button === 0) press(true); }}
          onPointerUp={(e) => { if (e.button === 0) press(false); }}
          onPointerLeave={(e) => { if (e.buttons & 1) press(false); }}
          onContextMenu={(e) => { e.preventDefault(); press(!isDown); }}
        >
          {p.name}
        </Button>
      );
    }
    if (!p.choices) {
      return (
        <div key={p.key} className={waits ? 'opacity-50' : undefined} title={p.hint}>
          <ParamKnobCell label={label}>
            <Knob
              value={value} min={p.min} max={p.max} defaultValue={p.def} size="sm" paramKey={`${LEMUS_CONFIG_KEY}.${p.key}`}
              bipolar={p.min < 0} formatValue={(v) => v.toFixed(p.max > 100 ? 0 : p.max - p.min > 2 ? 1 : 2)}
              onChange={(v) => set(index, v)}
            />
          </ParamKnobCell>
        </div>
      );
    }
    if (isOnOff(p)) {
      return <div key={p.key} className={waits ? 'opacity-50' : undefined} title={p.hint}><Toggle label={label} value={value > 0.5} onChange={(on) => set(index, on ? 1 : 0)} /></div>;
    }
    return (
      <label key={p.key} className={`flex flex-col gap-1${waits ? ' opacity-50' : ''}`} title={p.hint}>
        <span className={PARAM_LABEL}>{label}</span>
        <CustomSelect value={String(value)} onChange={(v) => set(index, Number(v))} options={p.choices.map((name, i) => ({ value: String(i), label: name }))} className={SELECT_CLASS} />
      </label>
    );
  };

  return (
    <div className="flex flex-col gap-3 p-3" data-lemus-editor={synthType}>
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2">
          <span className={PARAM_LABEL}>Preset</span>
          <CustomSelect value="" onChange={loadPreset} options={machine.presets.map((p) => ({ value: p.name, label: p.name }))} placeholder="Choose a preset" className={SELECT_CLASS} />
        </label>
        {machine.lamps?.map((name, bit) => (hasRom || machine.ownLamps?.includes(name)) && (
          <span key={name} className="flex items-center gap-1 text-[10px] text-text-secondary" data-lemus-lamp={name} data-lit={((lamps >> bit) & 1) === 1}>
            <span className={`inline-block w-2 h-2 rounded-full ${((lamps >> bit) & 1) === 1 ? 'bg-accent-error' : 'bg-dark-bgTertiary'}`} />
            {name}
          </span>
        ))}
        <span className="text-[10px] text-text-muted">
          {machine.label} circuit emulation from the{' '}
          <a className={LINK_CLASS} href={LEMUS_SOURCE_URL} target="_blank" rel="noreferrer">lemus source</a>, licence AGPL-3.0.
          DEViLBOX runs it unchanged and is open under the same terms:{' '}
          <a className={LINK_CLASS} href={DEVILBOX_SOURCE_URL} target="_blank" rel="noreferrer">DEViLBOX source</a>.
          Not affiliated with {machine.maker}.
        </span>
      </div>

      {machine.rom && !hasRom && (
        <div className="flex flex-wrap items-center gap-3 p-2 rounded border border-dark-border bg-dark-bgSecondary" data-lemus-rom="missing">
          <span className="flex-1 min-w-[16rem] text-[11px] text-text-secondary">{machine.rom.missing}</span>
          <Button size="sm" onClick={() => { if (instrumentId !== undefined) showRomDialogForInstrument(instrumentId, synthType); }}>Load CPU ROM</Button>
        </div>
      )}

      <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(320px, 100%), 1fr))' }}>
        {[...new Set(machine.params.map((p) => p.section))].map((section) => (
          <ParamSection key={section} title={section}>
            <div className="flex flex-wrap items-end gap-3">
              {machine.params.map((p, index) => (p.section === section ? control(p, index) : null))}
            </div>
            {machine.params.filter((p) => p.section === section && p.hint).map((p) => (
              <span key={p.key} className="text-[10px] text-text-muted">{p.name}: {p.hint}</span>
            ))}
          </ParamSection>
        ))}
      </div>
    </div>
  );
};

export const Sh101Controls: React.FC<PackageControlsProps> = (props) => <LemusMachineControls synthType="LemusSH101" {...props} />;
export const Tb303Controls: React.FC<PackageControlsProps> = (props) => <LemusMachineControls synthType="LemusTB303" {...props} />;
