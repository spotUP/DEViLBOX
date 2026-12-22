/**
 * DX7Controls - the Library tab of the DX7 editor: the voice that sounds (name editor), the searchable curated library,
 * the built-in presets, the factory patch banks and the SysEx file loader.
 *
 * Voice loads go through the instrument's `dx7` config (the store loads the bank into the firmware: libraryBank,
 * bank/program, vcedPreset) or straight into the synth for a SysEx file. A load clears `dx7.vced`, the knob edits made
 * on the previous voice. Only the keys a load sets are sent; the rest of the DX7 config stays as the store holds it.
 */

import React, { useEffect, useCallback, useState, useMemo } from 'react';
import { byName } from '@lib/presets/presetGroups';
import { CustomSelect } from '@components/common/CustomSelect';
import { PatchLoadButton } from '@components/instruments/controls/PatchLoadButton';
import { SectionLabel } from '@components/instruments/shared/SectionLabel';
import { DX7Synth, type DX7PatchManifest } from '../../../engine/dx7/DX7Synth';
import { getToneEngine } from '../../../engine/ToneEngine';
import { importPresetFiles } from '@/lib/presetImport';
import { fetchDX7LibraryManifest, type DX7LibraryManifest } from '../../../engine/dx7/dx7Library';
import { Dx7LibraryBrowser } from './Dx7LibraryBrowser';
import { Dx7VoiceNameField } from './Dx7VoiceNameField';

interface DX7ControlsProps {
  instrument: {
    id: number;
    synthType: string;
    dx7?: {
      bank?: number;
      program?: number;
      vcedPreset?: string;
      libraryBank?: string;
    };
  };
  onChange: (updates: Record<string, unknown>) => void;
  /** The name of the voice the firmware plays; empty until the engine answers. */
  voiceName?: string;
  onRename?: (name: string) => void;
}

const PANEL = 'border border-dark-border rounded p-2 flex flex-col gap-2';
const CELL_ON = 'bg-accent-primary/20 text-accent-primary border border-accent-primary/40';
const CELL_OFF = 'bg-dark-bgTertiary text-text-secondary border border-transparent hover:bg-dark-bgHover hover:text-text-primary';

export const DX7Controls: React.FC<DX7ControlsProps> = ({ instrument, onChange, voiceName = '', onRename }) => {
  const [manifest, setManifest] = useState<DX7PatchManifest | null>(null);
  const [selectedBank, setSelectedBank] = useState(instrument.dx7?.bank ?? 0);
  const [selectedVoice, setSelectedVoice] = useState(instrument.dx7?.program ?? 0);
  const [library, setLibrary] = useState<DX7LibraryManifest | null>(null);
  const [importStatus, setImportStatus] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const cached = DX7Synth.getPatchManifest();
    if (cached) setManifest(cached);
    else DX7Synth.fetchPatchManifest().then(m => { if (m) setManifest(m); });
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchDX7LibraryManifest().then(m => { if (!cancelled && m) setLibrary(m); });
    return () => { cancelled = true; };
  }, []);

  // Create the synth when the editor opens (the first note would otherwise create it), so a file load finds it.
  useEffect(() => {
    getToneEngine().ensureInstrumentReady(instrument as never).catch((err) => console.warn('[DX7Controls] Failed to ensure synth ready:', err));
  }, [instrument.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const bankOptions = useMemo(() => (manifest?.banks ?? []).map((b, i) => ({
    value: String(i),
    label: `${b.file.replace('.syx', '').toUpperCase()} - ${b.voices[0] || 'Unknown'}...`,
  })), [manifest]);
  const currentBank = manifest?.banks[selectedBank];

  // Factory patch bank + voice. The store loads it into the synth from the config change.
  const pickPatch = useCallback((bankIndex: number, voiceIndex: number) => {
    setLoading(true);
    setSelectedBank(bankIndex);
    setSelectedVoice(voiceIndex);
    onChange({ dx7: { bank: bankIndex, program: voiceIndex, vcedPreset: undefined, libraryBank: undefined, vced: undefined } });
    setLoading(false);
  }, [onChange]);

  const pickPreset = useCallback((name: string) => {
    onChange({ dx7: { vcedPreset: name, bank: undefined, program: undefined, libraryBank: undefined, vced: undefined } });
  }, [onChange]);

  const pickLibraryVoice = useCallback((file: string, index: number) => {
    setSelectedVoice(index);
    onChange({ dx7: { libraryBank: file, program: index, bank: undefined, vcedPreset: undefined, vced: undefined } });
  }, [onChange]);

  // File loading goes through the preset importer (inspectDX7Sysex behind it) for bulk banks and single voices.
  const handleFile = useCallback(async (file: File) => {
    const result = await importPresetFiles([file], { synthType: 'DX7', instrumentId: instrument.id, update: onChange, save: false });
    const loaded = result.applied;
    setImportStatus(loaded ? `Loaded ${file.name} (${loaded.notes.join(', ')})` : result.errors.join('; '));
  }, [onChange, instrument.id]);

  const [presetNames, setPresetNames] = useState<string[]>([]);
  useEffect(() => {
    import('../../../engine/dx7/dx7presets').then(({ DX7_VCED_PRESETS }) => setPresetNames(DX7_VCED_PRESETS.map(p => p.name).sort((a, b) => byName({ name: a }, { name: b }))));
  }, []);

  const libraryCurrent = instrument.dx7?.libraryBank ? { file: instrument.dx7.libraryBank, index: instrument.dx7.program ?? 0 } : null;
  const fromBank = !instrument.dx7?.vcedPreset && !instrument.dx7?.libraryBank;

  return (
    <div className="flex flex-col gap-3 text-xs">
      <div className={PANEL}>
        <SectionLabel label="Current Voice" color="var(--color-accent)" />
        <div className="flex items-center gap-3 flex-wrap">
          <div className="text-accent-primary text-lg font-bold font-mono tracking-wide min-w-[10ch]">{voiceName || '...'}</div>
          {onRename && <Dx7VoiceNameField name={voiceName} onCommit={onRename} />}
          {loading && <span className="text-text-muted animate-pulse text-[10px]">Loading...</span>}
        </div>
        <div className="text-text-muted text-[10px] font-mono">
          {libraryCurrent ? `Library voice ${libraryCurrent.index + 1} of 32` : instrument.dx7?.vcedPreset ? 'Built-in preset' : currentBank ? `Patch bank ${currentBank.file.replace('.syx', '').toUpperCase()}, voice ${selectedVoice + 1} of 32` : 'Voice from the instrument'}
        </div>
      </div>

      {library && (
        <div className={PANEL}>
          <SectionLabel label={`Library (${library.banks.length} banks, ${library.banks.reduce((n, b) => n + b.voices.length, 0)} voices)`} color="var(--color-accent)" />
          <Dx7LibraryBrowser library={library} current={libraryCurrent} onPick={pickLibraryVoice} />
        </div>
      )}

      {presetNames.length > 0 && (
        <div className={PANEL}>
          <SectionLabel label="Built-in Presets" color="var(--color-accent)" />
          <div className="grid grid-cols-[repeat(auto-fill,minmax(8rem,1fr))] gap-1">
            {presetNames.map(name => (
              <button
                key={name}
                type="button"
                onClick={() => pickPreset(name)}
                title={name}
                className={`px-2 py-1 text-[10px] font-mono rounded truncate transition-colors ${instrument.dx7?.vcedPreset === name ? CELL_ON : CELL_OFF}`}
              >
                {name}
              </button>
            ))}
          </div>
        </div>
      )}

      {manifest && (
        <div className={PANEL}>
          <SectionLabel label={`Factory Patch Banks (${manifest.banks.length} banks, ${manifest.banks.length * 32} voices)`} color="var(--color-accent)" />
          <CustomSelect
            value={String(selectedBank)}
            onChange={(v) => pickPatch(Number(v), 0)}
            options={bankOptions}
            className="w-full bg-dark-bgTertiary text-text-primary border border-dark-borderLight rounded px-2 py-1 text-[10px] font-mono"
          />
          {currentBank && (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(8rem,1fr))] gap-1">
              {currentBank.voices.map((name, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => pickPatch(selectedBank, i)}
                  title={`${i + 1}. ${name}`}
                  className={`px-1.5 py-1 text-[10px] font-mono rounded truncate text-left transition-colors ${selectedVoice === i && fromBank ? CELL_ON : CELL_OFF}`}
                >
                  <span className="text-text-muted mr-1">{i + 1}.</span>{name}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <div
        className={`${PANEL} border-dashed`}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => { e.preventDefault(); const file = e.dataTransfer.files[0]; if (file) void handleFile(file); }}
      >
        <SectionLabel label="SysEx File" color="var(--color-accent)" />
        <div className="flex items-center gap-3 flex-wrap">
          <PatchLoadButton synthType="DX7" label="Load SysEx File" onLoad={(buffer, name) => void handleFile(new File([buffer], name))} />
          <span className="text-text-muted text-[10px] font-mono">{importStatus || 'A 32-voice bulk dump or a single-voice dump; drop a file here too'}</span>
        </div>
      </div>
    </div>
  );
};

export default DX7Controls;
