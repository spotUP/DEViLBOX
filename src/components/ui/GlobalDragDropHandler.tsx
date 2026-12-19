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
import { isSupportedFormat, isSupportedByHeader } from '@lib/import/FormatRegistry';
import { isSpeedySystemFormat } from '@lib/import/formats/SpeedySystemParser';
import { FILE_DIALOG_EXTENSIONS, PROJECT_JSON_EXTENSIONS } from '@/lib/file/fileDialogExtensions';
import { getDevilboxAudioContext } from '@/utils/audio-context';
import { presetFileExtensions } from '@/lib/presetImport';

interface GlobalDragDropHandlerProps {
  onFileLoaded: (file: File) => Promise<void>;
  onFolderLoaded?: (mainFile: File, companions: File[]) => Promise<void>;
  /** Called when a drop contains ONLY Sonix instrument companions (.instr/.ss) and no song. */
  onStandaloneInstruments?: (files: File[]) => Promise<void>;
  children: React.ReactNode;
}

// Everything the file dialog opens, plus the files only a drop imports
const SUPPORTED_EXTENSIONS = new Set([
  ...FILE_DIALOG_EXTENSIONS,
  // DEViLBOX instruments
  '.dbi',
  // SunVox patches and projects
  '.sunsynth', '.sunvox',
  // Behringer TD-3 patterns
  '.sqs', '.seq',
  // Audio samples
  '.wav', '.mp3', '.ogg', '.flac', '.aiff', '.aif', '.m4a', '.iff', '.8svx',
  // Synth preset files (DX7 / CZ SysEx, ...)
  ...presetFileExtensions(),
]);

const extensionOf = (filename: string): string => filename.slice(filename.lastIndexOf('.')).toLowerCase();

function isSupportedFile(filename: string): boolean {
  const lower = filename.toLowerCase();
  const ext = extensionOf(filename);
  if (SUPPORTED_EXTENSIONS.has(ext)) return true;
  // Also check prefix-based formats (e.g. sog.*, mcmd.*, hip.*)
  return isSupportedFormat(lower);
}

/**
 * Pick the main song file from a drop. Name-based support first; then a header
 * fallback for extensionless Amiga rips (SunTronic V1.3 "Delirium" songs ship as
 * `newest_play`, `paradroid.final`, etc. — the name reveals nothing, the DELIRIUM
 * magic is unambiguous). Reads only the header of each name-rejected candidate.
 */
async function pickMainFile(dropped: File[]): Promise<File | undefined> {
  const companion = await Promise.all(dropped.map(isCompanionFile));
  const candidates = dropped.filter((_, i) => !companion[i]);
  // A .json beside a song is usually its metadata, so it is main only when the drop holds nothing else to load
  const isProjectJson = (f: File) => PROJECT_JSON_EXTENSIONS.includes(extensionOf(f.name));
  const files = candidates.filter((f) => !isProjectJson(f));
  // An .sfz drop carries its .wav samples, which are supported files too: the .sfz is the main file
  // A TD-3 .seq/.sqs drop carries its .dbi sidecar: the pattern is the main file, never the instrument
  const byName = files.find((f) => /\.sfz$/i.test(f.name)) ?? files.find((f) => /\.(seq|sqs)$/i.test(f.name)) ?? files.find((f) => isSupportedFile(f.name));
  if (byName) return byName;
  for (const f of files) {
    try {
      const head = new Uint8Array(await f.slice(0, 0x1000).arrayBuffer()); // 8 Voices needs 0xD00
      if (isSupportedByHeader(head, f.name)) return f;
    } catch { /* unreadable candidate — skip */ }
  }
  return companion.includes(true) ? undefined : candidates.find(isProjectJson);
}

// Sonix instrument (.instr / .ss) and tech-routine (.tech — FORM/MIDI/SampledSound/
// Synthesis) files are companions of a .smus/.snx/.tiny song, never standalone modules.
// Never pick them as the main file or load them on their own — they'd fail (e.g. UADE
// "could not play: MIDI.tech") and steal the load from the real song. They still travel
// as companions so the Sonix WASM memfs can resolve them.
export function isCompanionOnly(filename: string): boolean {
  return /\.(instr|ss|tech)$/i.test(filename);
}

/** .ss is also the Speedy System song extension, so the content decides which one a file is. */
async function isCompanionFile(file: File): Promise<boolean> {
  if (!isCompanionOnly(file.name)) return false;
  return !(/\.ss$/i.test(file.name) && isSpeedySystemFormat(await file.slice(0, 0x200).arrayBuffer())); // the check reads 272 bytes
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

    const handleDrop = async (e: DragEvent) => {
      e.preventDefault();
      setIsDragging(false);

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
    window.addEventListener('dragleave', handleDragLeave);
    window.addEventListener('dragover', handleDragOver);
    window.addEventListener('drop', handleDrop);

    return () => {
      window.removeEventListener('dragenter', handleDragEnter);
      window.removeEventListener('dragleave', handleDragLeave);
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
