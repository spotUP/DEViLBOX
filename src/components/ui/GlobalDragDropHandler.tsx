/**
 * GlobalDragDropHandler - Handles drag and drop for all supported file formats
 * Supports:
 * - .dbx files (DEViLBOX projects)
 * - .xml files (DB303 patterns/presets)
 * - .sqs/.seq files (Behringer TD-3 patterns)
 * - Tracker modules (.mod, .xm, .it, .s3m, .fur, .mptm, etc.)
 * - MIDI files (.mid, .midi)
 * - Audio samples (.wav, .mp3, .ogg, .flac)
 */

import React, { useState, useEffect, useRef } from 'react';
import { Upload } from 'lucide-react';
import { pickMainFile } from '@/lib/import/companionDrop';
import { isCompanionOnly } from '@/lib/file/fileDialogExtensions';
import { getDevilboxAudioContext } from '@/utils/audio-context';

interface GlobalDragDropHandlerProps {
  onFileLoaded: (file: File) => Promise<void>;
  onFolderLoaded?: (mainFile: File, companions: File[]) => Promise<void>;
  /** Called when a drop contains ONLY Sonix instrument companions (.instr/.ss) and no song. */
  onStandaloneInstruments?: (files: File[]) => Promise<void>;
  children: React.ReactNode;
}

async function readFilesFromEntry(entry: FileSystemEntry): Promise<File[]> {
  if (entry.isFile) {
    return new Promise<File[]>((resolve, reject) => {
      (entry as FileSystemFileEntry).file((f) => {
        // Attach the entry's fullPath so companion files preserve directory structure
        // (e.g. "/Zoundmonitor/Samples/electom" → "Samples/electom" relative to main)
        if (entry.fullPath && !(f as any).webkitRelativePath) {
          Object.defineProperty(f, 'webkitRelativePath', {
            value: entry.fullPath.replace(/^\//, ''),
            writable: false,
          });
        }
        resolve([f]);
      }, reject);
    });
  } else if (entry.isDirectory) {
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    const allEntries: FileSystemEntry[] = [];
    await new Promise<void>((resolve, reject) => {
      const read = () => {
        reader.readEntries((batch) => {
          if (batch.length === 0) resolve();
          else { allEntries.push(...batch); read(); }
        }, reject);
      };
      read();
    });
    const nested = await Promise.all(allEntries.map(readFilesFromEntry));
    return nested.flat();
  }
  return [];
}

export const GlobalDragDropHandler: React.FC<GlobalDragDropHandlerProps> = ({
  onFileLoaded,
  onFolderLoaded,
  onStandaloneInstruments,
  children,
}) => {
  const [isDragging, setIsDragging] = useState(false);
  // Keep refs so window event handlers always call the latest versions
  // without needing to re-register listeners on every render.
  const onFileLoadedRef = useRef(onFileLoaded);
  useEffect(() => { onFileLoadedRef.current = onFileLoaded; }, [onFileLoaded]);
  const onFolderLoadedRef = useRef(onFolderLoaded);
  useEffect(() => { onFolderLoadedRef.current = onFolderLoaded; }, [onFolderLoaded]);
  const onStandaloneInstrumentsRef = useRef(onStandaloneInstruments);
  useEffect(() => { onStandaloneInstrumentsRef.current = onStandaloneInstruments; }, [onStandaloneInstruments]);

  useEffect(() => {
    const handleDragEnter = (e: DragEvent) => {
      e.preventDefault();
      if (!e.dataTransfer || e.dataTransfer.items.length === 0) return;
      const hasFiles = Array.from(e.dataTransfer.items).some(item => item.kind === 'file');
      if (hasFiles) setIsDragging(true);
    };

    const handleDragLeave = (e: DragEvent) => {
      // relatedTarget is null only when the drag leaves the browser window entirely.
      // Moving between elements on the page keeps relatedTarget non-null, so we
      // ignore those transitions and avoid flickering the overlay off.
      if (e.relatedTarget === null) setIsDragging(false);
    };

    const handleDragOver = (e: DragEvent) => { e.preventDefault(); };

    const hideOverlay = () => setIsDragging(false);

    const handleDrop = async (e: DragEvent) => {
      e.preventDefault();

      // A drop is a user gesture — resume the AudioContext synchronously (before any await)
      // so playback isn't blocked by the browser autoplay policy. Without this, dropping a
      // song on a freshly-loaded page (context 'suspended') plays silent until you click
      // elsewhere. Clicks unlock via a separate listener; drops did not.
      try {
        const ctx = getDevilboxAudioContext();
        if (ctx.state !== 'running') void ctx.resume();
      } catch { /* best-effort unlock */ }

      // If a child component (e.g. SampleEditor, DJ deck) has its own drop handler and
      // already processed this file, skip the app-level handler to avoid double-handling.
      const target = e.target as HTMLElement;
      if (
        target.closest('[data-sample-drop-zone]') ||
        target.closest('[data-dj-deck-drop]') ||
        target.closest('[data-dj-playlist-drop]')
      ) return;

      // Check if any item is a directory OR multiple items were dropped
      const items = e.dataTransfer ? Array.from(e.dataTransfer.items) : [];
      const fileItems = items.filter(item => item.kind === 'file');
      const entries = fileItems
        .map(item => item.webkitGetAsEntry?.() ?? null)
        .filter((entry): entry is FileSystemEntry => entry !== null);

      const hasFolder = entries.some(entry => entry.isDirectory);
      const isMultiFile = fileItems.length > 1;

      if ((hasFolder || isMultiFile) && onFolderLoadedRef.current) {
        const allFiles: File[] = (await Promise.all(entries.map(readFilesFromEntry))).flat();
        // Prefer a real module as main; companion-only files (.instr/.ss) can never be main.
        const mainFile = await pickMainFile(allFiles);
        if (mainFile) {
          const companions = allFiles.filter(f => f !== mainFile);
          try {
            await onFolderLoadedRef.current(mainFile, companions);
          } catch (err) {
            console.error('[DragDrop] Failed to load folder:', err);
          }
          return;
        }
        // No song in the drop — but a folder of Sonix instrument companions (.instr/.ss)
        // can be added straight to the instrument bank.
        const instrOnly = allFiles.filter(f => isCompanionOnly(f.name));
        if (instrOnly.length > 0 && onStandaloneInstrumentsRef.current) {
          try {
            await onStandaloneInstrumentsRef.current(instrOnly);
          } catch (err) {
            console.error('[DragDrop] Failed to add standalone instruments:', err);
          }
          return;
        }
      }

      const files = e.dataTransfer ? Array.from(e.dataTransfer.files) : [];
      if (files.length === 0) return;

      // A real module is the main file; .instr/.ss are Sonix companions only.
      const file = await pickMainFile(files);
      if (!file) {
        // No song file — but a lone Sonix instrument (.instr/.ss) goes to the bank.
        const instrOnly = files.filter(f => isCompanionOnly(f.name));
        if (instrOnly.length > 0 && onStandaloneInstrumentsRef.current) {
          try {
            await onStandaloneInstrumentsRef.current(instrOnly);
          } catch (err) {
            console.error('[DragDrop] Failed to add standalone instruments:', err);
          }
          return;
        }
        console.warn('[DragDrop] No supported files found');
        return;
      }

      // Multi-file formats: if companion files were dropped together, pass them along.
      // e.g. mdat.songname + smpl.songname dropped together → use smpl as companion.
      const companions = files.filter(f => f !== file);
      if (companions.length > 0 && onFolderLoadedRef.current) {
        try {
          await onFolderLoadedRef.current(file, companions);
          return;
        } catch (err) {
          console.error('[DragDrop] Failed to load with companions:', err);
        }
      }

      try {
        await onFileLoadedRef.current(file);
      } catch (error) {
        console.error('[DragDrop] Failed to load file:', error);
      }
    };

    // Use window-level listeners so drops work everywhere, over any view
    // divs that are appended to document.body outside the React tree of this component.
    window.addEventListener('dragenter', handleDragEnter);
    // Capture: a drop target that stops propagation (DJ deck, playlist, pattern grid) must not leave the overlay up.
    window.addEventListener('dragleave', handleDragLeave, true);
    window.addEventListener('drop', hideOverlay, true);
    window.addEventListener('dragover', handleDragOver);
    window.addEventListener('drop', handleDrop);

    return () => {
      window.removeEventListener('dragenter', handleDragEnter);
      window.removeEventListener('dragleave', handleDragLeave, true);
      window.removeEventListener('drop', hideOverlay, true);
      window.removeEventListener('dragover', handleDragOver);
      window.removeEventListener('drop', handleDrop);
    };
  }, []); // Empty — event handlers use refs, no deps needed

  return (
    <div className="relative w-full h-full">
      {children}
      
      {/* Drag overlay */}
      {isDragging && (
        <div className="fixed inset-0 z-[99990] bg-dark-bg/80 flex items-center justify-center pointer-events-none animate-fade-in">
          <div className="bg-dark-bg border-2 border-accent-primary border-dashed rounded-xl p-12 flex flex-col items-center gap-4 shadow-2xl">
            <Upload size={64} className="text-accent-primary animate-bounce" />
            <div className="text-center">
              <p className="text-2xl font-bold text-text-primary mb-2">
                Drop a file or folder here
              </p>
              <p className="text-text-muted text-sm">
                Supports .dbx, .dbi, .xml, .mod, .xm, .it, .s3m, .fur, .mid, and more
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
