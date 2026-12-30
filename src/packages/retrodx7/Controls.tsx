/**
 * Controls.tsx - the editor of the firmware-free DX7. Every control is generated from the parameter table, one section per
 * operator and per part of the unit, with the plot of that part above its controls and the algorithm drawn in the Voice
 * section. The voice name, the library of free voice banks and a user's own voices or banks (.syx) are at the top.
 *
 * Reference: thoughts/shared/research/retrodx7-parameter-audit-2026-12-29.md
 */
import React, { useEffect, useRef, useState } from 'react';
import { Knob } from '@components/controls/Knob';
import { Toggle } from '@components/controls/Toggle';
import { CustomSelect } from '@components/common/CustomSelect';
import { Button } from '@components/ui/Button';
import { resolveColor } from '@components/ui/controlColor';
import { ParamSection, ParamKnobCell, PARAM_LABEL } from '@components/instruments/shared/ParamSection';
import { CurveCanvas } from '@components/instruments/curves/CurveCanvas';
import { Dx7AlgorithmDiagram } from '@components/instruments/shared/Dx7AlgorithmDiagram';
import { Dx7LibraryBrowser } from '@components/instruments/controls/Dx7LibraryBrowser';
import { Dx7VoiceNameField } from '@components/instruments/controls/Dx7VoiceNameField';
import { fetchDX7LibraryBank, fetchDX7LibraryManifest, type DX7LibraryManifest } from '@engine/dx7/dx7Library';
import type { PackageControlsProps } from '@engine/registry/SynthDescriptor';
import { dx7Plots } from './curves';
import { PARAMS, at, nameToState, printValue, stateToName } from './machine';
import { SOURCE_URL } from './source';
import { readDx7Sysex, type Dx7Voice } from './sysex';
import { useDx7Values } from './useDx7';

const SECTIONS = [...new Set(PARAMS.map((p) => p.section))];
const SELECT_CLASS = 'bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs px-2 py-1';
const noMarkerValue = () => 0;

export const RetroDX7Controls: React.FC<PackageControlsProps> = ({ config, onChange }) => {
  const { values, state, set, load } = useDx7Values(config, onChange);
  const file = useRef<HTMLInputElement>(null);
  const [bank, setBank] = useState<{ voices: Dx7Voice[]; chosen: number; error?: string }>({ voices: [], chosen: 0 });
  const [library, setLibrary] = useState<DX7LibraryManifest | null>(null);
  const [picked, setPicked] = useState<{ file: string; index: number } | null>(null);
  const [libraryError, setLibraryError] = useState('');
  const plots = dx7Plots((key) => values[at(key)], [resolveColor('var(--hue-cyan)')]);

  useEffect(() => {
    let gone = false;
    void fetchDX7LibraryManifest().then((m) => { if (!gone && m) setLibrary(m); });
    return () => { gone = true; };
  }, []);

  // A voice holds no function, wheel or pedal: those rows keep their values
  const take = (voice: Dx7Voice) => load(voice.params, voice.state);
  const open = async (chosen: File | undefined) => {
    if (!chosen) return;
    const voices = readDx7Sysex(new Uint8Array(await chosen.arrayBuffer()));
    if (voices.length === 0) { setBank({ voices, chosen: 0, error: `No DX7 voice in ${chosen.name}` }); return; }
    setBank({ voices, chosen: 0 });
    setPicked(null);
    take(voices[0]);
  };
  const pick = async (bankFile: string, index: number) => {
    try {
      const voices = readDx7Sysex(new Uint8Array(await fetchDX7LibraryBank(bankFile)));
      if (!voices[index]) throw new Error('no such voice');
      setLibraryError('');
      setPicked({ file: bankFile, index });
      take(voices[index]);
    } catch {
      setLibraryError(`The bank ${bankFile} could not be loaded`);
    }
  };

  const control = (index: number) => {
    const p = PARAMS[index];
    const value = values[index];
    if (p.choices?.length === 2 && p.choices[0] === 'Off') {
      return <Toggle key={p.key} label={p.name} value={value > 0.5} onChange={(on) => set(index, on ? 1 : 0)} />;
    }
    if (p.choices) {
      return (
        <label key={p.key} className="flex flex-col gap-1">
          <span className={PARAM_LABEL}>{p.name}</span>
          <CustomSelect
            value={String(value)} onChange={(v) => set(index, Number(v))} className={SELECT_CLASS}
            options={p.choices.map((label, i) => ({ value: String(i), label }))}
          />
        </label>
      );
    }
    return (
      <ParamKnobCell key={p.key} label={p.name}>
        <Knob
          value={value} min={p.min} max={p.max} defaultValue={p.def} size="sm" paramKey={`retroDx7.${p.key}`} bipolar={p.min < 0}
          step={p.continuous ? undefined : 1} formatValue={(v) => printValue(p, v)} onChange={(v) => set(index, p.continuous ? v : Math.round(v))}
        />
      </ParamKnobCell>
    );
  };

  return (
    <div className="flex flex-col gap-3 p-3" data-retrodx7-editor>
      <div className="flex flex-wrap items-center gap-3">
        <Dx7VoiceNameField name={stateToName(state) || 'INIT VOICE'} onCommit={(name) => load([], nameToState(name))} />
        <Button variant="default" size="sm" onClick={() => file.current?.click()}>Load SysEx File</Button>
        <input
          ref={file} type="file" accept=".syx" className="hidden" aria-label="SysEx file"
          onChange={(e) => { void open(e.target.files?.[0]); e.target.value = ''; }}
        />
        {bank.voices.length > 1 && (
          <CustomSelect
            value={String(bank.chosen)} className={SELECT_CLASS}
            onChange={(v) => { setBank({ ...bank, chosen: Number(v) }); setPicked(null); take(bank.voices[Number(v)]); }}
            options={bank.voices.map((voice, i) => ({ value: String(i), label: `${i + 1} ${voice.name}` }))}
          />
        )}
        {bank.error && <span role="alert" className="text-[10px] text-accent-error">{bank.error}</span>}
        <span className="text-[10px] text-text-muted">
          DX7 emulation from the{' '}
          <a className="text-accent-primary underline" href={SOURCE_URL} target="_blank" rel="noreferrer">retromulator source</a>, licence GPL-3.0.
          It runs without the firmware and without the factory voices of the unit; the library below and your own DX7 voices and banks
          from a SysEx file load here. Not affiliated with Yamaha.
        </span>
      </div>

      <ParamSection title="Library">
        {library
          ? <Dx7LibraryBrowser library={library} current={picked} onPick={(bankFile, index) => { void pick(bankFile, index); }} />
          : <span className="text-[10px] text-text-muted">The library of free voice banks is loading.</span>}
        {libraryError && <span role="alert" className="text-[10px] text-accent-error">{libraryError}</span>}
      </ParamSection>

      <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))' }}>
        {SECTIONS.map((section) => {
          const plot = plots[section];
          return (
            <ParamSection key={section} title={section}>
              {plot && (
                <div className="mb-2" data-retrodx7-plot={section}>
                  <CurveCanvas curve={plot.curve} series={plot.series} readout={plot.readout} accent={plot.series[0].color ?? ''} get={noMarkerValue} />
                </div>
              )}
              {section === 'Voice' && <Dx7AlgorithmDiagram algorithm={values[at('algorithm')] - 1} feedback={values[at('feedback')]} className="mb-2" />}
              <div className="flex flex-wrap items-end gap-3">
                {PARAMS.map((p, index) => (p.section === section ? control(index) : null))}
              </div>
            </ParamSection>
          );
        })}
      </div>
    </div>
  );
};
