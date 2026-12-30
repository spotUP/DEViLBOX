/**
 * FileBrowser - Unified file browser for DEViLBOX
 * Combines:
 * - File System Access API (direct filesystem access in Chrome/Edge)
 * - Electron IPC (native OS filesystem access)
 * - Server API (jailed to data/ directory)
 */

import React, { useState, useRef, useCallback } from 'react';
import { X, Folder, FolderOpen, FileAudio, ArrowLeft, Trash2, File, Cloud, HardDrive, History, RotateCcw, Globe, ListFilter } from 'lucide-react';
import '@cubone/react-file-manager/dist/style.css';
import { hasElectronFS } from '@utils/electron';
import { isFileSystemAccessSupported } from '@/lib/fileSystemAccess';
import { useFileNavigation, isTrackerModule, type FileSource, getLastFileSource, setLastFileSource } from './useFileNavigation';
import { OnlinePanel } from './FilePreviewPanel';
import { useModalClose } from '@hooks/useDialogKeyboard';
import { useIsCoarsePointer } from '@hooks/useBreakpoint';
import { useResponsiveSafe } from '@/contexts/ResponsiveContext';
import { useDialogTypingTrap } from '@hooks/useDialogTypingTrap';
import { Button } from '@components/ui/Button';
import { SortHeaderCell } from '@components/common/SortHeaderCell';
import { formatFileSize } from '@/lib/file/sortEntries';

interface FileBrowserProps {
  isOpen: boolean;
  onClose: () => void;
  /** Song / project loads. Not used in pick-file mode (onPickFile set). */
  onLoad?: (data: object, filename: string) => void;
  onLoadTrackerModule?: (buffer: ArrayBuffer, filename: string, companionFiles?: Map<string, ArrayBuffer>, sourceKey?: string) => Promise<void>;
  onSave?: (getData: () => object) => void;
  mode?: 'load' | 'save';
  currentProjectData?: () => object;
  suggestedFilename?: string;
  /** Pick-file mode: open at this folder under public/data instead of the remembered song path. */
  startDir?: string;
  /** Pick-file mode: extensions listed, and offered by the From Disk picker (e.g. ['.sunsynth']). */
  extensions?: string[];
  /** Pick-file mode: receives the raw bytes and name of the chosen bundled or From Disk file. */
  onPickFile?: (buffer: ArrayBuffer, filename: string) => void | Promise<void>;
}

const noopLoad = (): void => {};

/** Finger height for the dialog's own buttons on a touch screen; a mouse keeps the compact row. */
const TOUCH_ROW = '[@media(pointer:coarse)]:min-h-[44px]';
/** Finger width as well, for a header cell or icon button narrower than that: "Size" was 20 px wide, the top folder 30. */
const TOUCH_WIDE = '[@media(pointer:coarse)]:min-w-[44px]';
const TOUCH_SQUARE = `${TOUCH_ROW} ${TOUCH_WIDE}`;

export const FileBrowser: React.FC<FileBrowserProps> = ({
  isOpen,
  onClose,
  onLoad,
  onLoadTrackerModule,
  mode,
  currentProjectData,
  suggestedFilename = 'untitled.dbx',
  startDir,
  extensions,
  onPickFile,
}) => {
  useModalClose({ isOpen, onClose });
  const pickMode = !!onPickFile;
  const [fileSource, _setFileSource] = useState<FileSource>(() => (pickMode ? 'demo' : getLastFileSource()));
  const setFileSource = (s: FileSource) => { if (!pickMode) setLastFileSource(s); _setFileSource(s); };
  const diskInputRef = useRef<HTMLInputElement | null>(null);
  const handleDiskFile = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onPickFile) return;
    await onPickFile(await file.arrayBuffer(), file.name);
    onClose();
  }, [onPickFile, onClose]);
  // A finger has no double-click (iOS turns double-tap into zoom): one tap loads a file.
  const coarsePointer = useIsCoarsePointer();
  const { isPhone } = useResponsiveSafe();
  const navKeyRef = useRef<(e: KeyboardEvent) => void>(() => {});
  const typingTrap = useDialogTypingTrap((e) => navKeyRef.current(e));

  const { fileListRef, handleQuickNavKey, ...nav } = useFileNavigation({
    isOpen,
    fileSource,
    onLoad: onLoad ?? noopLoad,
    onLoadTrackerModule,
    onClose,
    currentProjectData,
    mode,
    suggestedFilename,
    startDir,
    extensions,
    onPickFile,
  });

  navKeyRef.current = handleQuickNavKey;

  if (!isOpen) return null;

  return (
    <div {...typingTrap} className="dialog-screen fixed inset-0 bg-dark-bg/70 flex items-center justify-center z-[99990] focus:outline-none" onClick={onClose}>
      <div
        className="bg-dark-bgSecondary border border-dark-border rounded-lg shadow-xl w-full max-w-[90vw] md:max-w-[800px] h-[90vh] md:h-[600px] max-h-[80vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex-shrink-0 flex items-center justify-between px-4 py-1 sm:py-3 border-b border-dark-border">
          <h2 className="text-lg font-bold text-text-primary">
            {pickMode ? 'Load Patch' : mode === 'load' ? 'Load Module' : 'Save Module'}
          </h2>
          <Button variant="ghost" size="sm"
            onClick={onClose}
            className={`text-text-muted hover:text-text-primary ${TOUCH_SQUARE}`}
            aria-label="Close"
          >
            <X size={18} />
          </Button>
        </div>

        {/* Full current path, untruncated, selectable */}
        {fileSource === 'demo' && (
          <div
            data-testid="file-browser-path"
            className="flex-shrink-0 flex items-center sm:items-start gap-1.5 px-4 sm:py-2 bg-dark-bgTertiary border-b border-dark-border text-[10px] font-mono text-text-muted select-text break-all"
          >
            <Button variant="ghost" size="sm"
              type="button"
              aria-label="Go to top folder"
              className={`shrink-0 mt-px hover:text-accent-primary ${TOUCH_SQUARE}`}
              onClick={() => nav.setCurrentPath(nav.currentPath.startsWith('/') ? '/' : '')}
            >
              <FolderOpen size={12} />
            </Button>
            <span>
              {nav.currentPath.startsWith('/') && '/'}
              {nav.currentPath.split('/').filter(Boolean).map((part, i, parts) => {
                const target = (nav.currentPath.startsWith('/') ? '/' : '') + parts.slice(0, i + 1).join('/');
                return (
                  <span key={target}>
                    <Button variant="ghost" size="sm"
                      type="button"
                      className="hover:text-accent-primary hover:underline"
                      onClick={() => nav.setCurrentPath(target)}
                    >
                      {part}
                    </Button>
                    {i < parts.length - 1 && '/'}
                  </span>
                );
              })}
            </span>
          </div>
        )}

        {/* View Mode Tabs */}
        {/* The row wraps on a phone: four entries are wider than the dialog, and "Open Folder..." was off the edge. */}
        <div data-file-sources className="flex-shrink-0 flex flex-wrap border-b border-dark-border bg-dark-bgTertiary">
          {/* Demo Files Tab */}
          <Button variant="default" size="sm"
            onClick={() => {
              setFileSource('demo');
              nav.setSelectedFile(null);
            }}
            className={`flex items-center gap-2 px-4 py-2 text-sm font-medium [@media(pointer:coarse)]:min-h-[44px] transition-colors ${
              fileSource === 'demo'
                ? 'text-accent-primary border-b-2 border-accent-primary bg-dark-bgSecondary'
                : 'text-text-muted hover:text-text-primary'
            }`}
          >
            <HardDrive size={14} />
            Demo Files
          </Button>

          {/* Cloud Files Tab - only shown when logged in */}
          {!pickMode && nav.user && nav.isServerAvailable && (
            <Button variant="default" size="sm"
              onClick={() => {
                setFileSource('cloud');
                nav.setSelectedFile(null);
                nav.setCurrentPath('');
              }}
              className={`flex items-center gap-2 px-4 py-2 text-sm font-medium [@media(pointer:coarse)]:min-h-[44px] transition-colors ${
                fileSource === 'cloud'
                  ? 'text-accent-primary border-b-2 border-accent-primary bg-dark-bgSecondary'
                  : 'text-text-muted hover:text-text-primary'
              }`}
            >
              <Cloud size={14} />
              My Files
            </Button>
          )}

          {/* Online Tab — unified Modland + HVSC (only in load mode) */}
          {!pickMode && mode === 'load' && onLoadTrackerModule && (
            <Button variant="default" size="sm"
              onClick={() => {
                setFileSource('online');
                nav.setSelectedFile(null);
              }}
              className={`flex items-center gap-2 px-4 py-2 text-sm font-medium [@media(pointer:coarse)]:min-h-[44px] transition-colors ${
                fileSource === 'online'
                  ? 'text-accent-primary border-b-2 border-accent-primary bg-dark-bgSecondary'
                  : 'text-text-muted hover:text-text-primary'
              }`}
            >
              <Globe size={14} />
              Online
            </Button>
          )}

          {/* Spacer */}
          <div className="hidden sm:block flex-1" />

          {/* Browse Files button - opens native file picker */}
          {pickMode && (
            <div className="flex items-center px-2">
              <Button size="sm" onClick={() => diskInputRef.current?.click()}>From Disk</Button>
              <input
                ref={diskInputRef}
                type="file"
                accept={(extensions ?? []).join(',')}
                className="hidden"
                onChange={handleDiskFile}
                data-testid="patch-from-disk-input"
              />
            </div>
          )}
          {!pickMode && mode === 'load' && (
            <Button variant="ghost" size="sm"
              onClick={nav.handleBrowseFiles}
              className="px-4 py-2 text-sm font-medium [@media(pointer:coarse)]:min-h-[44px] text-text-muted hover:text-text-primary transition-colors"
            >
              Browse Files...
            </Button>
          )}
          
          {/* Open Folder button (when Web FS API available) */}
          {/* Only where the browser can open a folder: on iPhone Safari it cannot, and the button did nothing. */}
          {!pickMode && !hasElectronFS() && isFileSystemAccessSupported() && fileSource === 'demo' && (
            <Button variant="ghost" size="sm"
              onClick={nav.handleRequestFilesystemAccess}
              className="px-4 py-2 text-sm font-medium [@media(pointer:coarse)]:min-h-[44px] text-text-muted hover:text-text-primary transition-colors"
            >
              {nav.hasFilesystemAccess ? 'Filesystem' : 'Open Folder...'}
            </Button>
          )}
        </div>

        {/* Folder filter — shown for demo/cloud tabs */}
        {fileSource !== 'online' && (
          <div className="flex-shrink-0 flex items-center gap-2 px-4 sm:py-2 border-b border-dark-border bg-dark-bgTertiary">
            <ListFilter size={14} className="text-text-muted shrink-0" />
            <input
              type="text"
              value={nav.filterText}
              onChange={(e) => nav.setFilterText(e.target.value)}
              placeholder="Filter this folder"
              aria-label="Filter this folder"
              className="flex-1 bg-transparent text-text-primary text-sm placeholder:text-text-muted outline-none"
            />
            {nav.filterText && (
              <Button variant="ghost" size="sm"
                onClick={() => nav.setFilterText('')}
                className="text-text-muted hover:text-text-primary shrink-0"
                aria-label="Clear filter"
                title="Clear filter"
              >
                <X size={14} />
              </Button>
            )}
          </div>
        )}

        {/* Online panel renders its own toolbar + content */}
        {fileSource === 'online' ? (
          <OnlinePanel isOpen={isOpen} onLoadTrackerModule={onLoadTrackerModule} onClose={onClose} />
        ) : (
          <>
            {/* Cloud Files Info */}
            {fileSource === 'cloud' && nav.user && (
              <div className="flex-shrink-0 px-4 py-2 bg-accent-primary/10 border-b border-dark-border">
                <div className="flex items-center gap-1.5 text-xs text-accent-primary">
                  <Cloud size={14} /> Your saved files ({nav.cloudFiles.length})
                </div>
              </div>
            )}

            {/* File List */}
            <div ref={fileListRef} onScroll={nav.handleFileListScroll} className="flex-1 min-h-0 overflow-auto scroll-list p-4">
              {nav.error && (
                <div className="bg-accent-error/10 border border-accent-error/50 text-accent-error px-4 py-2 rounded mb-4 select-text">
                  {nav.error}
                </div>
              )}

              {nav.isLoading ? (
                <div className="flex items-center justify-center py-16 text-text-muted">
                  Loading...
                </div>
              ) : fileSource === 'cloud' && !nav.user ? (
                // Cloud mode but not logged in
                <div className="flex flex-col items-center justify-center py-16 text-text-muted">
                  <Cloud size={48} className="mb-4 text-text-muted/50" />
                  <p className="mb-2 text-lg font-medium">Sign in to save files</p>
                  <p className="mb-4 text-sm text-center max-w-md">
                    Create a free account to save your songs to the cloud and access them from any device.
                  </p>
                  <Button variant="ghost" size="sm"
                    onClick={() => setFileSource('demo')}
                    className="px-4 py-2 text-text-muted hover:text-text-primary"
                  >
                    View Demo Files Instead
                  </Button>
                </div>
              ) : nav.files.length === 0 && nav.filterText.trim() ? (
                <div className="flex flex-col items-center justify-center gap-3 py-16 text-text-muted">
                  <p>No name in this folder contains "{nav.filterText.trim()}"</p>
                  <Button variant="default" size="sm" onClick={() => nav.setFilterText('')}>Show all files</Button>
                </div>
              ) : nav.files.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-16 text-text-muted">
                  {fileSource === 'cloud' ? (
                    <>
                      <Cloud size={48} className="mb-4 text-text-muted/50" />
                      <p className="mb-2">No saved files yet</p>
                      <p className="text-sm text-center max-w-md">
                        {mode === 'save' 
                          ? 'Enter a filename below and click Save to save your first file.'
                          : 'Save a project first to see it here.'}
                      </p>
                    </>
                  ) : (
                    <>
                      <p className="mb-4">No files found</p>
                      {!hasElectronFS() && !nav.hasServerFS && !nav.hasFilesystemAccess && (
                        <Button variant="default" size="sm"
                          onClick={nav.handleRequestFilesystemAccess}
                          className="px-4 py-2 bg-accent-primary text-text-inverse rounded hover:bg-dark-bgHover"
                        >
                          Open Folder
                        </Button>
                      )}
                    </>
                  )}
                  {hasElectronFS() && !nav.electronDirectory && fileSource === 'demo' && (
                    <Button variant="default" size="sm"
                      onClick={async () => {
                        if (window.electron?.fs) {
                          const dir = await window.electron.fs.openDirectory();
                          if (dir) {
                            nav.setElectronDirectory(dir);
                            nav.setCurrentPath(dir);
                            nav.loadFiles();
                          }
                        }
                      }}
                      className="px-4 py-2 bg-accent-primary text-text-inverse rounded hover:bg-dark-bgHover"
                    >
                      Select Folder
                    </Button>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-2">
                  {/* Back button when in subdirectory (not for cloud files) */}
                  {nav.currentPath !== '' && nav.currentPath !== (pickMode ? startDir : '') && fileSource === 'demo' && (
                    <div
                      onClick={() => {
                        if (hasElectronFS() && nav.currentPath) {
                          const parentPath = nav.currentPath.split('/').slice(0, -1).join('/') || '/';
                          nav.setCurrentPath(parentPath);
                          nav.setElectronDirectory(parentPath);
                        } else if (nav.currentPath) {
                          const parentPath = nav.currentPath.split('/').slice(0, -1).join('/') || '';
                          nav.setCurrentPath(parentPath);
                        }
                        nav.setSelectedFile(null);
                      }}
                      data-file-row
                      className="sticky -top-4 z-10 -mx-4 -mt-4 flex items-center gap-3 px-4 py-3 cursor-pointer transition-colors bg-dark-bgSecondary hover:bg-dark-bgHover border-b border-dark-border"
                    >
                      <ArrowLeft size={18} className="text-text-muted" />
                      <div className="flex-1">
                        <div className="font-medium text-text-primary">.. (back)</div>
                      </div>
                    </div>
                  )}
                  {/* Sortable column headers, aligned with the row cells below */}
                  <div className="flex items-center gap-3 px-3 py-1 border-x border-transparent">
                    <div className="w-[18px] flex-shrink-0" />
                    <SortHeaderCell column="name" label="Name" sort={nav.sort} onSort={nav.setSort} className={`flex-1 ${TOUCH_ROW}`} />
                    <SortHeaderCell column="size" label="Size" sort={nav.sort} onSort={nav.setSort} className={`sm:w-16 ${TOUCH_ROW} ${TOUCH_WIDE}`} align="right" />
                    <SortHeaderCell column="modified" label="Modified" sort={nav.sort} onSort={nav.setSort} className={`sm:w-20 ${TOUCH_ROW} ${TOUCH_WIDE}`} align="right" />
                    <div className="hidden sm:block w-16 flex-shrink-0" />
                  </div>
                  <div className="flex flex-col gap-2" style={nav.fileRowsPadding}>
                  {nav.fileRows.map(({ file, index }) => (
                    <div
                      key={file.id}
                      ref={nav.measureFileRow}
                      data-index={index}
                      data-file-row
                      onClick={() => {
                        // Directories: open on single click
                        if (file.isDirectory) {
                          if (hasElectronFS()) {
                            nav.setCurrentPath(file.path);
                            nav.setElectronDirectory(file.path);
                          } else {
                            nav.setCurrentPath(file.path);
                          }
                          nav.setSelectedFile(null);
                          return;
                        }
                        // Files: select on single click
                        nav.setSelectedFile(file);
                        if (coarsePointer && mode === 'load') nav.handleLoad(file);
                      }}
                      onDoubleClick={() => {
                        if (file.isDirectory) return;
                        nav.setSelectedFile(file);
                        /* Pass `file` explicitly: the setSelectedFile above
                           hasn't flushed yet, so handleLoad's closure/ref
                           still sees the previous selection. */
                        if (mode === 'load') nav.handleLoad(file);
                      }}
                      className={`flex items-center gap-3 p-3 rounded cursor-pointer transition-colors ${
                        nav.selectedFile?.id === file.id
                          ? 'bg-accent-primary/20 border border-accent-primary'
                          : 'bg-dark-bgTertiary hover:bg-dark-bgHover border border-transparent'
                      }`}
                    >
                      <div className="text-text-muted flex-shrink-0">
                        {file.isDirectory
                          ? <Folder size={18} />
                          : isTrackerModule(file.name)
                            ? <FileAudio size={18} />
                            : <File size={18} />}
                      </div>
                      {/* Narrow dialog (phone): the name has the row to itself and wraps, so it is whole also at 320 px;
                          size and date stand small under it. From `sm` up they are the columns under the headers. */}
                      <div className="flex-1 min-w-0">
                        <div data-file-name className="font-medium text-text-primary break-words sm:truncate">{file.name}</div>
                        {!file.isDirectory && (file.size !== undefined || file.modifiedAt) && (
                          <div data-file-meta className="sm:hidden text-[10px] font-mono text-text-muted">
                            {[file.size !== undefined ? formatFileSize(file.size) : '', file.modifiedAt?.toLocaleDateString()].filter(Boolean).join('  ')}
                          </div>
                        )}
                      </div>
                      <div className="hidden sm:block w-16 flex-shrink-0 text-right text-xs font-mono text-text-muted">
                        {file.isDirectory ? '' : formatFileSize(file.size)}
                      </div>
                      <div className="hidden sm:block w-20 flex-shrink-0 text-right text-xs font-mono text-text-muted">
                        {file.modifiedAt?.toLocaleDateString() ?? ''}
                      </div>
                      <div className="sm:w-16 flex-shrink-0 flex items-center justify-end gap-1">
                      {/* Version history button for cloud files */}
                      {file.source === 'cloud' && file.cloudId && (
                        <Button variant="ghost" size="sm"
                          onClick={(e) => {
                            e.stopPropagation();
                            nav.loadRevisions(file.cloudId!, file.name);
                          }}
                          className="text-text-muted hover:text-accent-primary p-1"
                          title="Version History"
                          aria-label="Version History"
                        >
                          <History size={14} />
                        </Button>
                      )}
                      {!pickMode && nav.canDelete(file) && <Button variant="ghost" size="sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          nav.handleDelete(file);
                        }}
                        className="text-text-muted hover:text-accent-error p-1"
                        title="Delete"
                        aria-label="Delete"
                      >
                        <Trash2 size={14} />
                      </Button>}
                      </div>
                    </div>
                  ))}
                  </div>
                </div>
              )}
            </div>
          </>
        )}

        {/* Footer. On a phone one tap on a file loads it and the Close button is at the top, so a load
            dialog has no use for Cancel and Load: the room they took goes to the file list. */}
        {!(isPhone && coarsePointer && mode === 'load' && !pickMode) && (
        <div data-file-footer className="flex-shrink-0 flex items-center gap-4 px-4 py-3 border-t border-dark-border">
          {mode === 'save' && fileSource !== 'online' && (
            <input
              type="text"
              value={nav.saveFilename}
              onChange={(e) => nav.setSaveFilename(e.target.value)}
              placeholder="Filename"
              className="flex-1 px-3 py-2 bg-dark-bgTertiary border border-dark-border rounded text-text-primary"
            />
          )}
          <div className="flex-1" />
          <Button variant="ghost" size="sm"
            onClick={onClose}
            className={`px-4 py-2 text-text-muted hover:text-text-primary ${TOUCH_ROW}`}
          >
            {fileSource === 'online' ? 'Close' : 'Cancel'}
          </Button>
          {fileSource !== 'online' && (
            <Button variant="default" size="sm"
              onClick={mode === 'load' ? () => nav.handleLoad() : nav.handleSave}
              disabled={mode === 'load' && (!nav.selectedFile || nav.selectedFile.isDirectory)}
              className={`flex items-center gap-2 px-6 py-2 rounded font-medium ${TOUCH_ROW} ${
                (mode === 'load' && (!nav.selectedFile || nav.selectedFile.isDirectory))
                  ? 'bg-dark-bgTertiary text-text-muted cursor-not-allowed'
                  : 'bg-accent-primary text-text-inverse hover:bg-accent-primary/80'
              }`}
            >
              {fileSource === 'cloud' && <Cloud size={16} />}
              {mode === 'load' ? 'Load' : (fileSource === 'cloud' ? 'Save to Cloud' : 'Save')}
            </Button>
          )}
        </div>
        )}
      </div>

      {/* Version History Modal */}
      {nav.showRevisions && (
        <div className="dialog-screen fixed inset-0 bg-dark-bg/70 flex items-center justify-center z-[60]">
          <div className="bg-dark-bg border border-dark-border rounded-lg w-full max-w-[90vw] md:max-w-[400px] h-[500px] overflow-hidden max-h-[80vh] flex flex-col">
            {/* Header */}
            <div className="flex-shrink-0 flex items-center justify-between px-4 py-3 border-b border-dark-border">
              <div className="flex items-center gap-2">
                <History size={18} className="text-accent-primary" />
                <span className="font-semibold text-text-primary">Version History</span>
              </div>
              <Button variant="ghost" size="sm"
                onClick={nav.closeRevisions}
                className="text-text-muted hover:text-text-primary"
              >
                <X size={18} />
              </Button>
            </div>

            {/* File info */}
            <div className="flex-shrink-0 px-4 py-2 bg-dark-bgSecondary border-b border-dark-border">
              <span className="text-sm text-text-muted">File: </span>
              <span className="text-sm text-text-primary font-medium">{nav.revisionsFilename}</span>
            </div>

            {/* Revision list */}
            <div className="flex-1 min-h-0 overflow-y-auto scroll-list p-4">
              {nav.revisionsLoading ? (
                <div className="flex items-center justify-center py-8">
                  <div className="animate-spin w-6 h-6 border-2 border-accent-primary border-t-transparent rounded-full" />
                </div>
              ) : nav.revisions.length === 0 ? (
                <div className="text-center py-8 text-text-muted">
                  No previous versions available.
                  <br />
                  <span className="text-sm">Versions are saved when you update a file.</span>
                </div>
              ) : (
                <div className="space-y-2">
                  {nav.revisions.map((rev) => (
                    <div
                      key={rev.id}
                      className="flex items-center justify-between p-3 bg-dark-bgTertiary rounded border border-dark-border"
                    >
                      <div>
                        <div className="text-text-primary font-medium">
                          Version {rev.revisionNumber}
                        </div>
                        <div className="text-xs text-text-muted">
                          {new Date(rev.createdAt).toLocaleString()}
                        </div>
                      </div>
                      <Button variant="ghost" size="sm"
                        onClick={() => nav.handleRestoreRevision(rev.revisionNumber)}
                        disabled={nav.revisionsLoading}
                        className="flex items-center gap-1 px-3 py-1.5 bg-accent-primary/20 text-accent-primary hover:bg-accent-primary/30 rounded text-sm font-medium disabled:opacity-50"
                      >
                        <RotateCcw size={14} />
                        Restore
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="px-4 py-3 border-t border-dark-border text-xs text-text-muted">
              Up to 10 versions are kept. Restoring creates a backup of the current version.
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default FileBrowser;
