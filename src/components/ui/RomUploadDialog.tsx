/**
 * RomUploadDialog - Modal for uploading ROM files when auto-load fails
 *
 * Appears when a ROM-dependent MAME synth (TR-707, C352, etc.) can't find
 * its ROM files in /public/roms/. Lets the user upload the ROM ZIP directly.
 */

import React, { useState, useCallback, useRef } from 'react';
import { Modal } from './Modal';
import { ModalHeader } from './ModalHeader';
import { ModalFooter } from './ModalFooter';
import { useRomDialogStore } from '@/stores/useRomDialogStore';
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import { getToneEngine } from '@engine/ToneEngine';
import { cacheRomImage, cacheUploadedRom, resolveUploadedRom, usesCombinedRomUpload } from '@engine/mame/MAMEROMLoader';
import { Button } from './Button';
import { HardDrive, Upload, Check, X, AlertTriangle } from 'lucide-react';
import type JSZipType from 'jszip';

export const RomUploadDialog: React.FC = () => {
  const { pendingRomRequest, dismissRomDialog } = useRomDialogStore();
  const updateInstrument = useInstrumentStore((s) => s.updateInstrument);
  const instruments = useInstrumentStore((s) => s.instruments);
  const [uploading, setUploading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleUpload = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !pendingRomRequest) return;

    setUploading(true);
    setError(null);

    try {
      const engine = getToneEngine();
      const { instrumentId, synthType } = pendingRomRequest;
      let cacheError: string | null = null;

      if (usesCombinedRomUpload(synthType)) {
        // The engine takes one combined image at offset 0, the same one that is cached
        const buffer = await file.arrayBuffer();
        const combined = await resolveUploadedRom(synthType, file.name, buffer);
        if (!combined) throw new Error('No ROM data in the uploaded file');
        engine.loadSynthROM(instrumentId, synthType, 0, combined);
        try {
          await cacheRomImage(synthType, combined);
        } catch (cacheErr) {
          console.error('[RomUpload] Caching failed:', cacheErr);
          cacheError = cacheErr instanceof Error ? cacheErr.message : 'Failed to cache ROM';
        }
      } else if (file.name.toLowerCase().endsWith('.zip')) {
        // Extract files from ZIP and load as ROM banks
        const JSZip = (await import('jszip')).default;
        const zip = new JSZip();
        const loadedZip = await zip.loadAsync(file);

        const files: { name: string; entry: JSZipType.JSZipObject }[] = [];
        loadedZip.forEach((relativePath, zipEntry) => {
          const isMetadata = relativePath.toLowerCase().match(/\.(txt|md|pdf|url|inf)$/);
          if (!zipEntry.dir && !isMetadata) {
            files.push({ name: relativePath, entry: zipEntry });
          }
        });

        files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));

        for (let i = 0; i < files.length; i++) {
          const fileData = await files[i].entry.async('uint8array');
          engine.loadSynthROM(instrumentId, synthType, i, fileData);
        }
      } else {
        // Single file upload
        const buffer = await file.arrayBuffer();
        const data = new Uint8Array(buffer);
        engine.loadSynthROM(instrumentId, synthType, 0, data);
      }

      // Banked synths: cache the combined layout too; a failure leaves the ROM loaded for this session
      if (!usesCombinedRomUpload(synthType)) {
        try {
          if (!(await cacheUploadedRom(synthType, file.name, await file.arrayBuffer()))) {
            cacheError = `${pendingRomRequest.chipName} has no saved ROM slot`;
          }
        } catch (cacheErr) {
          console.error('[RomUpload] Caching failed:', cacheErr);
          cacheError = cacheErr instanceof Error ? cacheErr.message : 'Failed to cache ROM';
        }
      }

      // Update instrument store to reflect ROM loaded
      const inst = instruments.find(i => i.id === instrumentId);
      if (inst) {
        updateInstrument(instrumentId, {
          parameters: { ...inst.parameters, _romsLoaded: 1 },
        });
      }

      if (cacheError) {
        setError(`ROM loaded for this session but not saved for next time: ${cacheError}`);
        setUploading(false);
        return;
      }

      setSuccess(true);
      useRomDialogStore.getState().romArrived(pendingRomRequest.instrumentId);
      setTimeout(() => {
        dismissRomDialog();
        setSuccess(false);
        setUploading(false);
      }, 1200);
    } catch (err) {
      console.error('[RomUpload] Failed:', err);
      setError(err instanceof Error ? err.message : 'Failed to load ROM file');
      setUploading(false);
    }

    // Reset file input
    if (fileInputRef.current) fileInputRef.current.value = '';
  }, [pendingRomRequest, instruments, updateInstrument, dismissRomDialog]);

  const handleDismiss = useCallback(() => {
    // Closed without a ROM is Skip: playing or opening the instrument does not ask again this session
    dismissRomDialog(!success);
    setSuccess(false);
    setError(null);
    setUploading(false);
  }, [dismissRomDialog, success]);

  if (!pendingRomRequest) return null;

  const { chipName, requiredZip, note, optional } = pendingRomRequest;

  return (
    <Modal
      isOpen={true}
      onClose={handleDismiss}
      size="md"
      closeOnBackdropClick={true}
      closeOnEscape={true}
    >
      <ModalHeader
        title={optional ? 'Load a ROM' : 'ROM Required'}
        subtitle={optional ? chipName : `${chipName} needs ROM data to produce sound`}
        icon={<HardDrive className="w-6 h-6 text-accent-warning" />}
      />

      <div className="p-4 space-y-4">
        {/* Explanation */}
        <div className="bg-accent-warning/10 border border-accent-warning/30 rounded-lg p-4">
          <div className="flex items-start gap-3">
            <AlertTriangle size={18} className="text-accent-warning mt-0.5 shrink-0" />
            <div className="text-sm">
              {note ? <p className="text-text-primary">{note}</p> : <>
              <p className="text-text-primary">
                This synth requires ROM files that couldn't be loaded automatically.
              </p>
              <p className="mt-2 text-text-secondary">
                Without ROMs, the synth will be silent. You can upload the ROM file
                below, or place it in <code className="text-accent-warning bg-dark-bgTertiary px-1 rounded">/public/roms/</code> for auto-loading.
              </p>
              </>}
            </div>
          </div>
        </div>

        {/* Expected file */}
        <div className="bg-dark-bgSecondary rounded-lg p-3">
          <div className="text-xs text-text-secondary uppercase tracking-wider mb-1">
            Expected ROM file
          </div>
          <div className="font-mono text-sm text-accent-warning">
            {requiredZip}
          </div>
        </div>

        {/* Upload area */}
        <div className="flex flex-col items-center gap-3">
          {success ? (
            <div className="flex items-center gap-2 text-accent-success py-4">
              <Check size={20} />
              <span className="font-medium">ROMs loaded successfully!</span>
            </div>
          ) : (
            <label className="w-full cursor-pointer">
              <div className={`
                border-2 border-dashed rounded-lg p-6
                flex flex-col items-center gap-2 transition-colors
                ${uploading
                  ? 'border-accent-warning/50 bg-accent-warning/10'
                  : 'border-dark-border hover:border-accent-warning/50 hover:bg-accent-warning/5'}
              `}>
                <Upload size={24} className={uploading ? 'text-accent-warning animate-pulse' : 'text-text-secondary'} />
                <span className="text-sm text-text-secondary">
                  {uploading ? 'Loading ROM...' : 'Click to upload ROM file (.zip or raw ROM)'}
                </span>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".zip,.bin,.rom,.vsm"
                className="hidden"
                onChange={handleUpload}
                disabled={uploading}
              />
            </label>
          )}

          {error && (
            <div className="text-sm text-accent-error bg-accent-error/10 border border-accent-error/30 rounded px-3 py-2 w-full">
              {error}
            </div>
          )}
        </div>
      </div>

      <ModalFooter>
        <div className="flex justify-end w-full">
          <Button onClick={handleDismiss} icon={<X size={16} />}>
            {success ? 'Close' : 'Skip'}
          </Button>
        </div>
      </ModalFooter>
    </Modal>
  );
};
