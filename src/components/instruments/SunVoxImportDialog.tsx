/**
 * SunVoxImportDialog — Import a .sunsynth file as a SunVox instrument.
 * (.sunvox song files are loaded directly via UnifiedFileLoader, no dialog needed.)
 */
import React, { useState, useEffect } from 'react';
import type { SunVoxConfig } from '@typedefs/instrument';
import { sunvoxPatchConfigFromFile } from '@/engine/sunvox/sunvoxPatchConfig';
import { PatchLoadButton } from '@components/instruments/controls/PatchLoadButton';
import { useDialogKeyboard } from '@hooks/useDialogKeyboard';

import { Button } from '../ui/Button';
interface SunVoxImportDialogProps {
  onClose: () => void;
  /** Called with the instrument name and SunVoxConfig; caller creates the instrument. */
  onImport: (name: string, config: SunVoxConfig) => void;
  /** Pre-supplied file (from drag-drop). When set, skip the file picker. */
  initialFile?: File;
}

interface PendingImport {
  name: string;
  config: SunVoxConfig;
}

export const SunVoxImportDialog: React.FC<SunVoxImportDialogProps> = ({ onClose, onImport, initialFile }) => {
  const [pending, setPending] = useState<PendingImport | null>(null);
  const [filename, setFilename] = useState<string>('');
  const [error, setError] = useState<string | null>(null);

  // Auto-load the initial file when provided (drag-drop path)
  useEffect(() => {
    if (!initialFile) return;
    setFilename(initialFile.name);

    const load = async () => {
      try {
        setPending(await sunvoxPatchConfigFromFile(initialFile));
        setError(null);
      } catch (err) {
        setPending(null);
        setError(`Could not read file: ${err instanceof Error ? err.message : String(err)}`);
      }
    };
    void load();
  }, [initialFile]);

  const handleFile = async (buffer: ArrayBuffer, name: string) => {
    setFilename(name);
    try {
      setPending(await sunvoxPatchConfigFromFile(new File([buffer], name)));
      setError(null);
    } catch (err) {
      setPending(null);
      setError(`Could not read file: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleImport = () => {
    if (!pending) return;
    onImport(pending.name, pending.config);
    onClose();
  };

  useDialogKeyboard({ isOpen: true, onConfirm: handleImport, onCancel: onClose });

  return (
    <div className="dialog-screen fixed inset-0 bg-dark-bg/80 flex items-center justify-center z-[10050]" onClick={onClose}>
      <div
        className="bg-ft2-bg border border-ft2-border p-4 rounded min-w-[340px] max-w-[500px] shadow-xl"
        onClick={e => e.stopPropagation()}
      >
        <h2 className="text-ft2-highlight font-mono font-bold text-sm mb-3">
          Import SunSynth Patch
        </h2>

        {!initialFile && (
          <div className="mb-3">
            <PatchLoadButton synthType="SunVoxSynth" onLoad={handleFile} />
          </div>
        )}

        {filename && !error && (
          <p className="text-ft2-textDim text-xs font-mono mb-2">{filename}</p>
        )}

        {error && (
          <p className="text-accent-error text-xs font-mono mb-2">{error}</p>
        )}

        <div className="flex gap-2 justify-end">
          <Button variant="ghost" size="sm" data-ui="button"
            onClick={onClose}
            className="px-3 py-1 text-xs font-mono text-ft2-text border border-ft2-border hover:border-ft2-highlight transition-colors"
          >
            Cancel
          </Button>
          <Button variant="ghost" size="sm" data-ui="button"
            onClick={handleImport}
            disabled={pending === null}
            className="px-3 py-1 text-xs font-mono bg-ft2-highlight text-ft2-bg disabled:opacity-40 disabled:cursor-default"
          >
            Import
          </Button>
        </div>
      </div>
    </div>
  );
};
