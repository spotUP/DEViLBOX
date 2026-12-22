/**
 * useFileNavigation - Custom hook for file listing, directory navigation,
 * and file I/O operations in the FileBrowser dialog.
 */

import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import {
  isFileSystemAccessSupported,
  requestDirectoryAccess,
  getCurrentDirectory,
  listDirectory,
  readFile,
  writeFile,
  createFile,
  deleteFile,
  pickSaveLocation,
  pickFiles,
} from '@/lib/fileSystemAccess';
import type { FileEntry } from '@/lib/fileSystemAccess';
import { hasElectronFS } from '@utils/electron';
import { readFileBrowserMemory, updateFileBrowserMemory, rememberScroll, scrollKey, type FileSortKey } from './fileBrowserMemory';
import { glideRowIntoView } from './glideRowIntoView';
import { sortEntries, type SortState } from '@/lib/file/sortEntries';
import {
  isServerFSAvailable,
  isManifestAvailable,
  listServerDirectory,
  listManifestDirectory,
  readServerFile,
  readStaticFile,
  writeServerFile,
  type ServerFileEntry,
} from '@/lib/serverFS';
import { useAuthStore } from '@stores/useAuthStore';
import {
  isAuthenticated,
  listUserFiles,
  getFile as getCloudFile,
  saveFile as saveCloudFile,
  deleteFile as deleteCloudFile,
  listRevisions,
  restoreRevision,
  type ServerFile,
  type FileRevision,
} from '@/lib/serverFilesApi';
import { FILE_DIALOG_EXTENSIONS, NATIVE_PICKER_EXTENSIONS } from '@/lib/file/fileDialogExtensions';
import { demoSongEntries } from '@/lib/file/demoSongEntries';
import { acquireNeighbourCompanions } from '@/lib/song/acquireSource';

// Build comprehensive accept string for file inputs (400+ supported formats)
export const ACCEPTED_FILE_FORMATS = FILE_DIALOG_EXTENSIONS.join(',');

export interface FileItem {
  id: string;
  name: string;
  isDirectory: boolean;
  path: string;
  size?: number;
  modifiedAt?: Date;
  source: 'filesystem' | 'cloud';
  handle?: FileSystemFileHandle | FileSystemDirectoryHandle;
  cloudId?: string;
}

export type FileSource = 'demo' | 'cloud' | 'online' | 'modland' | 'hvsc';

// Helper to detect tracker module files (binary formats)
export const TRACKER_EXTENSIONS = [
  // Standard tracker formats (libopenmpt)
  '.mod', '.xm', '.it', '.s3m', '.fur', '.mptm', '.669', '.amf', '.ams', '.dbm',
  '.dmf', '.dsm', '.far', '.ftm', '.0cc', '.dnm', '.gdm', '.imf', '.mdl', '.med', '.mt2', '.mtm',
  '.okt', '.psm', '.ptm', '.sfx', '.stm', '.ult', '.umx',
  // HivelyTracker / AHX
  '.hvl', '.ahx',
  // Dedicated parsers
  '.mmd0', '.mmd1', '.mmd2', '.mmd3', '.digi',
  // Renoise (XRNS)
  '.xrns',
  // UADE exotic Amiga formats
  '.hip', '.hip7', '.hipc', '.hst', '.soc', '.sog', '.s7g', '.mcmd',
  '.tfmx', '.mdat', '.mdst',
  '.fc', '.fc13', '.fc14', '.fc2', '.fc3', '.fc4', '.sfc', '.smod', '.bfc', '.bsi',
  '.fred', '.gray',
  '.sid1', '.sid2', '.smn', '.bp', '.bp3', '.sndmon',
  '.bd', '.bds', '.dl', '.dln', '.dw', '.dwold', '.dh',
  '.rjp', '.rh', '.rho', '.mc', '.mcr', '.mco', '.jcb', '.jcbo',
  '.jp', '.jpn', '.jpnd', '.jt', '.jo', '.jmf', '.jpo', '.jpold',
  '.kim', '.kh', '.avp', '.mw', '.md', '.thm', '.tf', '.tmk',
  '.sb', '.wb', '.hn', '.tpu', '.hot', '.bye', '.ash', '.dz',
  '.scn', '.scr', '.snk', '.ps', '.pvp', '.pap', '.pat', '.dat',
  '.sa', '.sonic', '.jam', '.jc', '.ims', '.emod', '.qc',
  '.kris', '.puma', '.tcb', '.prt', '.synmod', '.ex', '.sg', '.mkii', '.mk2',
  '.lme', '.ma', '.ml',
  '.bss', '.dns', '.vss', '.sdr', '.osp', '.psa', '.sm', '.sc', '.sct',
  '.tw', '.spl', '.sfx13', '.sfx20', '.psf', '.sjs', '.mms', '.smus', '.snx',
  '.dm', '.dm1', '.dm2', '.dlm1', '.dlm2', '.dmu', '.dmu2', '.mug', '.mug2',
  '.mm4', '.mm8', '.sdata',
  '.aam', '.aon', '.aon4', '.aon8', '.adsc', '.core', '.cin',
  '.ea', '.mg', '.fw', '.glue', '.gm', '.gmc', '.dum', '.scumm',
  '.mok', '.riff', '.max', '.mon', '.dsr', '.dsc', '.dss',
  '.ems', '.emsv6', '.is', '.is20',
  '.mfp', '.ntp', '.mosh', '.npp', '.tits', '.alp', '.uds',
  '.sas', '.ss', '.fp', '.sun', '.trc', '.tro', '.tronic', '.dp',
  '.ufo', '.mus', '.abk', '.cust', '.custom', '.cm', '.rk',
  '.ast', '.aps', '.amc', '.mmdc', '.qpa', '.sqt', '.qts',
  '.jd', '.doda', '.ym', '.ymst', '.agi', '.mso',
  '.sng', '.tiny', '.one', '.two',
];

// Binary file formats that need ArrayBuffer loading (not JSON).
// Only .json, .xml, and .xt are text — everything else is binary.
// This avoids maintaining an ever-growing whitelist of 200+ format extensions.
const TEXT_EXTENSIONS = ['.json', '.xml', '.xt'];

export function isTrackerModule(filename: string): boolean {
  const lower = filename.toLowerCase();
  const ext = lower.slice(lower.lastIndexOf('.'));
  if (TRACKER_EXTENSIONS.includes(ext)) return true;
  // Also check Amiga prefix format: prefix.songname (e.g. "cm.viking_child")
  const dot = lower.indexOf('.');
  if (dot > 0) {
    const prefix = '.' + lower.slice(0, dot);
    if (TRACKER_EXTENSIONS.includes(prefix)) return true;
  }
  return false;
}

function isBinaryFile(filename: string): boolean {
  const ext = filename.toLowerCase().slice(filename.lastIndexOf('.'));
  return !TEXT_EXTENSIONS.includes(ext);
}


interface UseFileNavigationOptions {
  isOpen: boolean;
  fileSource: FileSource;
  onLoad: (data: object, filename: string) => void;
  onLoadTrackerModule?: (buffer: ArrayBuffer, filename: string, companionFiles?: Map<string, ArrayBuffer>, sourceKey?: string) => Promise<void>;
  onClose: () => void;
  currentProjectData?: () => object;
  mode?: 'load' | 'save';
  suggestedFilename: string;
  /** Pick-file mode: open at this folder (relative to public/data) instead of the remembered song path. */
  startDir?: string;
  /** Pick-file mode: only files with these extensions are listed (folders stay). */
  extensions?: string[];
  /** Pick-file mode: receives the raw bytes of the chosen file instead of onLoad / onLoadTrackerModule. */
  onPickFile?: (buffer: ArrayBuffer, filename: string) => void | Promise<void>;
}

/** The folder filter: the name contains the typed text, case ignored. An empty filter shows everything. */
function matchesFilter(name: string, filterText: string): boolean {
  return name.toLowerCase().includes(filterText.trim().toLowerCase());
}

/** Read the last file source the dialog was on. */
export function getLastFileSource(): FileSource {
  return readFileBrowserMemory().fileSource;
}

/** Persist the current dialog state so next open restores it. */
export function setLastFileSource(source: FileSource): void {
  updateFileBrowserMemory({ fileSource: source });
}

export function useFileNavigation({
  isOpen,
  fileSource,
  onLoad,
  onLoadTrackerModule,
  onClose,
  currentProjectData,
  suggestedFilename,
  startDir,
  extensions,
  onPickFile,
}: UseFileNavigationOptions) {
  /* Pick-file mode never touches the song browser's remembered path or folder. */
  const pickMode = !!onPickFile;
  const [rawFiles, setFiles] = useState<FileItem[]>([]);
  const [filterText, _setFilterText] = useState('');
  const [sort, _setSort] = useState<SortState<FileSortKey>>(() => readFileBrowserMemory().sort);
  const setSort = useCallback((next: SortState<FileSortKey>) => {
    updateFileBrowserMemory({ sort: next });
    _setSort(next);
  }, []);
  const files = useMemo(() => {
    const shown = rawFiles.filter(f => matchesFilter(f.name, filterText));
    return sortEntries(shown, sort, {
      name: (f) => f.name,
      size: (f) => (f.isDirectory ? undefined : f.size),
      modified: (f) => f.modifiedAt?.getTime(),
    }, { isFolder: (f) => f.isDirectory, tieBreak: 'name' });
  }, [rawFiles, filterText, sort]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<FileItem | null>(null);
  /* Mirror of `selectedFile` in a ref so `handleLoad` can be invoked in the
     same tick as `setSelectedFile` (e.g. double-clicking an unselected row)
     without reading a stale state value. */
  const selectedFileRef = useRef<FileItem | null>(null);
  useEffect(() => { selectedFileRef.current = selectedFile; }, [selectedFile]);
  const [saveFilename, setSaveFilename] = useState(suggestedFilename);
  const [hasFilesystemAccess, setHasFilesystemAccess] = useState(false);
  const [hasServerFS, setHasServerFS] = useState(false);
  const [currentPath, _setCurrentPath] = useState<string>(() => (pickMode ? (startDir ?? '') : readFileBrowserMemory().currentPath));
  const [electronDirectory, _setElectronDirectory] = useState<string | null>(() => (pickMode ? null : readFileBrowserMemory().electronDirectory));
  const [cloudFiles, setCloudFiles] = useState<ServerFile[]>([]);

  // Wrap setters to persist to module-level cache
  const setCurrentPath = useCallback((p: string) => {
    if (!pickMode) updateFileBrowserMemory({ currentPath: p });
    _setCurrentPath(p);
  }, [pickMode]);
  const setElectronDirectory = useCallback((d: string | null) => {
    if (!pickMode) updateFileBrowserMemory({ electronDirectory: d });
    _setElectronDirectory(d);
  }, [pickMode]);

  // The filter belongs to the folder on screen: another folder, tab or opening starts with the whole list
  // (owner 2026-12-22: a filter left on made the next folder look empty).
  const folderKey = `${isOpen}|${fileSource}|${currentPath}|${electronDirectory ?? ''}`;
  const [filteredFolder, setFilteredFolder] = useState(folderKey);
  if (filteredFolder !== folderKey) {
    setFilteredFolder(folderKey);
    _setFilterText('');
  }
  const setFilterText = useCallback((text: string) => {
    _setFilterText(text);
    // A file the filter hides must not stay the one Load opens.
    setSelectedFile(sel => (sel && !matchesFilter(sel.name, text) ? null : sel));
  }, []);

  // Revision history state
  const [showRevisions, setShowRevisions] = useState(false);
  const [revisions, setRevisions] = useState<FileRevision[]>([]);
  const [revisionsLoading, setRevisionsLoading] = useState(false);
  const [revisionsFileId, setRevisionsFileId] = useState<string | null>(null);
  const [revisionsFilename, setRevisionsFilename] = useState<string>('');

  // Manual double-tap detection for touch devices (iOS)
  const lastClickRef = useRef<{ id: string; time: number }>({ id: '', time: 0 });

  // Quick-nav: press 0-9 or a-z to jump to matching file
  const fileListRef = useRef<HTMLDivElement>(null);
  const jumpRef = useRef<{ typed: string; index: number; time: number }>({ typed: '', index: -1, time: 0 });

  // Auth state
  const user = useAuthStore((state) => state.user);
  const isServerAvailable = useAuthStore((state) => state.isServerAvailable);

  // Check filesystem access on mount
  useEffect(() => {
    const checkAccess = async () => {
      const hasElectron = hasElectronFS();
      const hasWebFS = isFileSystemAccessSupported() && !!getCurrentDirectory();

      setHasFilesystemAccess(hasElectron || hasWebFS);

      // Check server FS availability once on open (not in loadFiles to avoid loops).
      // A remembered browser folder must not skip it: outside Electron the list is still
      // the bundled manifest, and only the server listing carries size and date.
      if (!hasElectron) {
        const serverFS = await isServerFSAvailable();
        setHasServerFS(serverFS);
      }
    };

    if (isOpen) {
      checkAccess();
    }
  }, [isOpen]);

  // Quick-nav keyboard handler: 0-9, a-z jump to matching file
  // Called by the dialog's key trap, which keeps the key from reaching document
  // listeners, so this is not registered on document itself.
  const handleQuickNavKey = (e: KeyboardEvent): void => {
    if (!isOpen || fileSource === 'modland' || fileSource === 'hvsc' || fileSource === 'online') return;
    {
      // Skip if an input/select/textarea is focused
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;

      if (e.metaKey || e.ctrlKey || e.altKey) return;

      // Letters typed within a second of each other are one word ("ahx"). The
      // same letter again steps to the next row that starts with it. A word
      // starts with a letter or digit; after that a space or dot counts too.
      const key = e.key.toLowerCase();
      const now = Date.now();
      const last = jumpRef.current;
      const typed = now - last.time < 1000 ? last.typed + key : key;
      if (key.length !== 1 || !/^[a-z0-9]/.test(typed)) return;

      e.preventDefault();

      const repeats = [...typed].every((c) => c === key);
      const prefix = repeats ? key : typed;
      const matches: number[] = [];
      files.forEach((file, i) => {
        if (file.name.toLowerCase().startsWith(prefix)) {
          matches.push(i);
        }
      });
      // No row starts with the word: stay, and keep the word until the pause.
      const step = repeats && typed.length > 1 ? matches.indexOf(last.index) + 1 : 0;
      const targetIndex = matches.length ? matches[step % matches.length] : last.index;
      jumpRef.current = { typed, index: targetIndex, time: now };
      if (matches.length === 0) return;

      // Select the row, folders too: the highlight shows where the jump landed.
      // Load stays disabled while a folder is selected.
      setSelectedFile(files[targetIndex]);

      // Scroll into view — account for the "..(back)" row offset
      const hasBackRow = currentPath !== '' && fileSource === 'demo';
      const rowIndex = hasBackRow ? targetIndex + 1 : targetIndex;
      const container = fileListRef.current;
      if (container) {
        const rows = container.querySelectorAll('[data-file-row]');
        const row = rows[rowIndex];
        if (row) {
          glideRowIntoView(container, row, hasBackRow ? rows[0].getBoundingClientRect().height : 0);
        }
      }
    }
  };

  // Load files based on view mode
  const loadFiles = useCallback(async () => {
    // Modland and HVSC tabs handle their own data loading
    if (fileSource === 'modland' || fileSource === 'hvsc' || fileSource === 'online') return;

    setIsLoading(true);
    setError(null);

    try {
      let items: FileItem[] = [];

      // If viewing cloud files
      if (fileSource === 'cloud' && isAuthenticated()) {
        const files = await listUserFiles('songs');
        setCloudFiles(files);
        items = files.map((f: ServerFile) => ({
          id: f.id,
          name: f.filename,
          isDirectory: false,
          path: f.filename,
          size: f.size,
          modifiedAt: new Date(f.updatedAt),
          source: 'cloud' as const,
          cloudId: f.id,
        }));
        setFiles(items);
        setIsLoading(false);
        return;
      }

      // Demo files / filesystem mode
      if (hasElectronFS() && window.electron?.fs && !pickMode) {
        if (!electronDirectory) {
          setIsLoading(false);
          return;
        }

        const targetPath = electronDirectory || currentPath;
        if (targetPath) {
          const entries = await window.electron.fs.readdir(targetPath, []);
          items = entries.map((e) => ({
            id: e.path,
            name: e.name,
            isDirectory: e.isDirectory,
            path: e.path,
            size: e.size,
            modifiedAt: e.modifiedAt ? new Date(e.modifiedAt) : undefined,
            source: 'filesystem' as const,
          }));

        }
      } else {
        // Start with the build-time manifest (bundled static files — works everywhere including iOS)
        if (await isManifestAvailable()) {
          const targetPath = currentPath || '';
          const entries = await listManifestDirectory(targetPath);
          items = entries.map((e: ServerFileEntry) => ({
            id: e.path,
            name: e.name,
            isDirectory: e.isDirectory,
            path: e.path,
            source: 'filesystem' as const,
          }));
        }

        const manifestIds = new Set(items.map(i => i.id));

        // Supplement with server API entries (adds files not in the static bundle)
        if (hasServerFS) {
          try {
            const targetPath = currentPath || 'songs';
            const entries = await listServerDirectory(targetPath);
            const existing = new Map(items.map(i => [i.id, i]));
            for (const e of entries) {
              const known = existing.get(e.path);
              if (known) {
                // The static manifest lists names only: take size and date from the server.
                known.size = e.size;
                known.modifiedAt = e.modifiedAt ? new Date(e.modifiedAt) : undefined;
              } else {
                items.push({
                  id: e.path,
                  name: e.name,
                  isDirectory: e.isDirectory,
                  path: e.path,
                  size: e.size,
                  modifiedAt: e.modifiedAt ? new Date(e.modifiedAt) : undefined,
                  source: 'filesystem' as const,
                });
              }
            }
          } catch {
            // Server not available — manifest entries are enough
          }
        }

        const songsDir = (currentPath || 'songs').replace(/^\/+/, '');
        if (songsDir === 'songs' || songsDir.startsWith('songs/')) {
          items = demoSongEntries(items, songsDir.slice('songs/'.length), i => manifestIds.has(i.id));
        }

        if (extensions) {
          items = items.filter(i => i.isDirectory || extensions.includes(i.name.slice(i.name.lastIndexOf('.')).toLowerCase()));
        }

        if (items.length === 0 && !pickMode) {
          const dirHandle = getCurrentDirectory();
          if (dirHandle) {
            const entries = await listDirectory(dirHandle, []);
            items = entries.map((e: FileEntry) => ({
              id: e.path,
              name: e.name,
              isDirectory: e.isDirectory,
              path: e.path,
              size: e.size,
              modifiedAt: e.modifiedAt,
              source: 'filesystem' as const,
              handle: e.handle as FileSystemFileHandle,
            }));
          }
        }
      }


      setFiles(items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load files');
    } finally {
      setIsLoading(false);
    }
  }, [currentPath, electronDirectory, hasServerFS, fileSource, pickMode, extensions]);

  useEffect(() => {
    if (isOpen) {
      loadFiles();
    }
  }, [isOpen, loadFiles, fileSource]);

  // Put the list back where it was left once the folder's rows exist.
  useEffect(() => {
    if (!isOpen || isLoading) return;
    const el = fileListRef.current;
    if (!el) return;
    el.scrollTop = readFileBrowserMemory().scroll[scrollKey(fileSource, currentPath)] ?? 0;
  }, [isOpen, isLoading, fileSource, currentPath, rawFiles]);

  const handleFileListScroll = useCallback((e: { currentTarget: { scrollTop: number } }) => {
    if (isLoading) return;
    rememberScroll(scrollKey(fileSource, currentPath), e.currentTarget.scrollTop);
  }, [isLoading, fileSource, currentPath]);

  // Load revisions for a cloud file
  const loadRevisions = useCallback(async (fileId: string, filename: string) => {
    setRevisionsLoading(true);
    setRevisionsFileId(fileId);
    setRevisionsFilename(filename);
    setShowRevisions(true);
    try {
      const result = await listRevisions(fileId);
      setRevisions(result.revisions);
    } catch (err) {
      console.error('Failed to load revisions:', err);
      setRevisions([]);
    } finally {
      setRevisionsLoading(false);
    }
  }, []);

  // Restore a revision
  const handleRestoreRevision = useCallback(async (revisionNumber: number) => {
    if (!revisionsFileId) return;
    setRevisionsLoading(true);
    try {
      await restoreRevision(revisionsFileId, revisionNumber);
      await loadFiles();
      setShowRevisions(false);
      setRevisions([]);
      setRevisionsFileId(null);
    } catch (err) {
      console.error('Failed to restore revision:', err);
      setError(err instanceof Error ? err.message : 'Failed to restore revision');
    } finally {
      setRevisionsLoading(false);
    }
  }, [revisionsFileId, loadFiles]);

  // Request filesystem access
  const handleRequestFilesystemAccess = async () => {
    const handle = await requestDirectoryAccess();
    if (handle) {
      setHasFilesystemAccess(true);
      _setFilterText('');
    }
  };

  // Browse files using native file picker
  const handleBrowseFiles = async () => {
    setIsLoading(true);
    setError(null);

    try {
      if (isFileSystemAccessSupported()) {
        const handles = await pickFiles({
          multiple: false,
          types: [
            {
              description: 'All Supported Files',
              accept: {
                'application/octet-stream': NATIVE_PICKER_EXTENSIONS,
              },
            },
          ],
        });
        if (handles.length > 0) {
          const file = await handles[0].getFile();
          const filename = file.name;
          
          if (isBinaryFile(filename)) {
            if (onLoadTrackerModule) {
              const buffer = await file.arrayBuffer();
              await onLoadTrackerModule(buffer, filename);
              onClose();
            } else {
              throw new Error('Binary file loading not supported');
            }
          } else {
            const content = await file.text();
            const data = JSON.parse(content);
            onLoad(data, filename);
            onClose();
          }
        }
      } else {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = ACCEPTED_FILE_FORMATS;
        input.onchange = async (e) => {
          const file = (e.target as HTMLInputElement).files?.[0];
          if (file) {
            const filename = file.name;
            if (isBinaryFile(filename)) {
              if (onLoadTrackerModule) {
                const buffer = await file.arrayBuffer();
                await onLoadTrackerModule(buffer, filename);
                onClose();
              }
            } else {
              const content = await file.text();
              const data = JSON.parse(content);
              onLoad(data, filename);
              onClose();
            }
          }
        };
        input.click();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load file');
    } finally {
      setIsLoading(false);
    }
  };

  // Load selected file
  /**
   * Load either the currently-selected file OR an explicit `fileOverride`.
   *
   * The override exists because `handleLoad` is a closure that captures
   * `selectedFile` at render time. When the user double-clicks an unselected
   * row the caller runs `setSelectedFile(file); handleLoad();` back-to-back;
   * the `setSelectedFile` call schedules a state update but React hasn't
   * re-rendered yet, so `selectedFile` in this closure is still stale
   * (either `null` → silent return, or the previously-selected file → loads
   * the wrong song). Passing `fileOverride` lets the double-click path pass
   * the fresh `FileItem` directly and side-step the stale closure entirely.
   * The "Load" button in the footer still calls `handleLoad()` with no args
   * and falls through to `selectedFile` the normal way.
   */
  const handleLoad = async (fileOverride?: FileItem) => {
    const selectedFile = fileOverride ?? selectedFileRef.current;
    if (!selectedFile) return;
    setIsLoading(true);
    setError(null);

    try {
      if (onPickFile) {
        // Pick-file mode: bundled bytes (static first, then server API) go to the caller untouched.
        let picked: ArrayBuffer | null = null;
        if (selectedFile.path && await isManifestAvailable()) {
          try { picked = await readStaticFile(selectedFile.path); } catch { /* not in static bundle */ }
        }
        if (!picked && selectedFile.path && hasServerFS) {
          try { picked = await readServerFile(selectedFile.path); } catch { /* server doesn't have it */ }
        }
        if (!picked) throw new Error('Cannot read file');
        await onPickFile(picked, selectedFile.name);
        onClose();
        return;
      }

      // Handle cloud file loading
      if (selectedFile.source === 'cloud' && selectedFile.cloudId) {
        const cloudFile = await getCloudFile(selectedFile.cloudId);
        onLoad(cloudFile.data, cloudFile.filename);
        onClose();
        return;
      }

      // Check if this is a binary file (tracker module, .sqs/.seq, etc.)
      if (isBinaryFile(selectedFile.name)) {
        if (!onLoadTrackerModule) {
          throw new Error('Binary file loading not supported');
        }

        let buffer!: ArrayBuffer;

        if (selectedFile.source === 'filesystem') {
          if (hasElectronFS() && window.electron?.fs && selectedFile.path) {
            buffer = await window.electron.fs.readFile(selectedFile.path);
          } else if (selectedFile.path) {
            // Try static file first (bundled in deploy, works on all platforms including iOS),
            // then fall back to server API for files only available on the backend.
            let loaded = false;
            if (await isManifestAvailable()) {
              try {
                buffer = await readStaticFile(selectedFile.path);
                loaded = true;
              } catch {
                /* not in static bundle */
              }
            }
            if (!loaded && hasServerFS) {
              try {
                buffer = await readServerFile(selectedFile.path);
                loaded = true;
                console.log('[FileNav] Server file loaded:', buffer.byteLength, 'bytes');
              } catch (e) {
                console.warn('[FileNav] Server file failed:', e instanceof Error ? e.message : e);
              }
            }
            if (!loaded && selectedFile.handle) {
              const file = await (selectedFile.handle as FileSystemFileHandle).getFile();
              buffer = await file.arrayBuffer();
              loaded = true;
            }
            if (!loaded) {
              throw new Error('Cannot read tracker module');
            }
          } else if (selectedFile.handle) {
            const file = await (selectedFile.handle as FileSystemFileHandle).getFile();
            buffer = await file.arrayBuffer();
          } else {
            throw new Error('Cannot read tracker module');
          }
        } else {
          throw new Error('Cannot read tracker module');
        }

        // Auto-discover companion files (e.g. mdat.* → smpl.*, mfp.* → smp.*,
        // or a SunTronic module's external instr/ samples).
        const companions = selectedFile.path
          ? await acquireNeighbourCompanions(selectedFile.name, selectedFile.path.slice(0, selectedFile.path.lastIndexOf('/') + 1), buffer)
          : undefined;
        await onLoadTrackerModule(buffer, selectedFile.name, companions);
        onClose();
        return;
      }

      // Load file content
      let data: object | string;
      const isXmlFile = selectedFile.name.toLowerCase().endsWith('.xml');

      if (hasElectronFS() && window.electron?.fs && selectedFile.path) {
        const buffer = await window.electron.fs.readFile(selectedFile.path);
        const text = new TextDecoder().decode(buffer);
        data = isXmlFile ? text : JSON.parse(text);
      } else if (selectedFile.path) {
        // Try static first, then server API (same priority as binary files)
        let buffer: ArrayBuffer | null = null;
        if (await isManifestAvailable()) {
          try { buffer = await readStaticFile(selectedFile.path); } catch { /* not in static bundle */ }
        }
        if (!buffer && hasServerFS) {
          try { buffer = await readServerFile(selectedFile.path); } catch { /* server doesn't have it */ }
        }
        if (!buffer) throw new Error('Cannot read file');
        const text = new TextDecoder().decode(buffer);
        data = isXmlFile ? text : JSON.parse(text);
      } else if (selectedFile.handle) {
        const content = await readFile(selectedFile.handle as FileSystemFileHandle);
        data = isXmlFile ? content : JSON.parse(content);
      } else if (selectedFile.path && await isManifestAvailable()) {
        const buffer = await readStaticFile(selectedFile.path);
        const text = new TextDecoder().decode(buffer);
        data = isXmlFile ? text : JSON.parse(text);
      } else {
        throw new Error('Cannot read file');
      }

      onLoad(data as object, selectedFile.name);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load file');
    } finally {
      setIsLoading(false);
    }
  };

  // Save current project
  const handleSave = async () => {
    if (!currentProjectData) return;
    setIsLoading(true);
    setError(null);

    try {
      const data = currentProjectData();
      const filename = saveFilename.endsWith('.dbx') ? saveFilename : `${saveFilename}.dbx`;

      // Compress project data using DVBZ format
      const { compressProject } = await import('@/lib/projectCompression');
      const { savedSongToJson } = await import('@/lib/song/savedSong');
      const compressed = compressProject(savedSongToJson(data));

      if (fileSource === 'cloud' && isAuthenticated()) {
        await saveCloudFile(filename, data, 'songs');
        loadFiles();
        onClose();
        return;
      }

      if (hasElectronFS() && window.electron?.fs) {
        const targetPath = electronDirectory || currentPath;
        const fullPath = `${targetPath}/${filename}`;
        await window.electron.fs.writeFile(fullPath, compressed);
      } else if (hasServerFS) {
        const targetPath = currentPath ? `${currentPath}/${filename}` : `songs/${filename}`;
        await writeServerFile(targetPath, compressed);
      } else {
        const dirHandle = getCurrentDirectory();
        if (dirHandle) {
          await createFile(filename, compressed, dirHandle);
        } else {
          const handle = await pickSaveLocation(filename);
          if (handle) {
            await writeFile(handle, compressed);
          }
        }
      }

      loadFiles();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save file');
    } finally {
      setIsLoading(false);
    }
  };

  // Delete file
  // Only cloud files and files from the user's opened local folder can be deleted;
  // bundled and server library songs are read-only.
  const canDelete = (file: FileItem) =>
    (file.source === 'cloud' && !!file.cloudId) || !!file.handle;

  const handleDelete = async (file: FileItem) => {
    if (!canDelete(file)) return;
    if (!confirm(`Delete "${file.name}"?`)) return;

    try {
      if (file.source === 'cloud' && file.cloudId) {
        await deleteCloudFile(file.cloudId);
        loadFiles();
        return;
      }

      const dirHandle = getCurrentDirectory();
      if (dirHandle && file.handle) {
        await deleteFile(file.name, dirHandle);
      }
      loadFiles();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete file');
    }
  };

  const closeRevisions = useCallback(() => {
    setShowRevisions(false);
    setRevisions([]);
    setRevisionsFileId(null);
  }, []);

  return {
    // State
    files,
    sort,
    setSort,
    filterText,
    setFilterText,
    isLoading,
    error,
    setError,
    selectedFile,
    setSelectedFile,
    canDelete,
    saveFilename,
    setSaveFilename,
    hasFilesystemAccess,
    hasServerFS,
    currentPath,
    setCurrentPath,
    electronDirectory,
    setElectronDirectory,
    cloudFiles,

    // Revision state
    showRevisions,
    revisions,
    revisionsLoading,
    revisionsFilename,

    // Auth state (forwarded for convenience)
    user,
    isServerAvailable,

    // Handlers
    loadFiles,
    handleLoad,
    handleSave,
    handleDelete,
    handleBrowseFiles,
    handleRequestFilesystemAccess,
    loadRevisions,
    handleRestoreRevision,
    closeRevisions,

    // Refs
    fileListRef,
    handleFileListScroll,
    handleQuickNavKey,
    lastClickRef,
  };
}
