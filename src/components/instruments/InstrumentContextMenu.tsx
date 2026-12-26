/**
 * InstrumentContextMenu - the instrument row's menu: right-click on the row, or
 * the row's actions button (InstrumentActionsButton). Every per-instrument
 * action lives here, so the row shows one button instead of a button strip
 * (owner 2026-12-21: "hide them inside a context menu instead").
 */

import React, { useMemo, useState, useCallback, createContext, useContext } from 'react';
import {
  MoreHorizontal,
  ExternalLink,
  Download,
  Upload,
  FolderOpen,
  Edit3,
  Copy,
  Trash2,
  FileText,
  ClipboardPaste,
  ClipboardCopy,
  Save,
  RotateCcw,
  ArrowUp,
  ArrowDown,
} from 'lucide-react';
import { ContextMenu, useContextMenu, type MenuItemType } from '@components/common/ContextMenu';
import { RenameDialog } from '@components/common/RenameDialog';
import { ConfirmDialog } from '@components/common/ConfirmDialog';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useSongCapabilities } from '@hooks/useSongCapabilities';
import { Button } from '@components/ui/Button';
import { focusPopout } from '@components/ui/PopOutWindow';
import { isPanelPoppedOut, setPanelPoppedOut } from '@stores/useDockLayoutStore';
import { notify } from '@stores/useNotificationStore';
import { klysInstrumentIndex } from '@/engine/klystrack/klysInstrumentFields';
import {
  isStandaloneKlysInstrument,
  duplicateKlysInstrumentSlot,
  deleteKlysInstrumentSlot,
  loadKlysInstrumentFile,
  saveKlysInstrumentFile,
} from '@components/klystrack/klysInstrumentEdit';
import { exportAsAhi } from '@lib/export/HivelyExporter';
import { parseAhiFile } from '@lib/import/formats/HivelyParser';
import { exportMusicLineInstrument } from '@lib/export/MusicLineExporter';
import { parseMusicLineInstrument } from '@lib/import/formats/MusicLineParser';
import { readStampedInstrument, stampInstrument } from '@/lib/persistence/migrations';
import { pickFileBytes } from '@utils/pickFileBytes';
import { loadXIFile } from '@lib/instruments/instrumentEdits';
import type { InstrumentConfig } from '@typedefs/instrument';

/** A KlysSynth entry backed by a slot of the loaded klystrack song (the engine owns its instrument data). */
const isKlysSongSlot = (inst: InstrumentConfig): boolean =>
  inst.synthType === 'KlysSynth' && !isStandaloneKlysInstrument(klysInstrumentIndex(inst.id));

/** Download bytes as `<instrument name>.<ext>`. */
function downloadInstrumentFile(bytes: Uint8Array, name: string, ext: string): void {
  const blob = new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${name.replace(/[^a-zA-Z0-9_\-]/g, '_') || 'instrument'}.${ext}`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/** Opens the enclosing row's menu at a screen point. */
const OpenMenuContext = createContext<((x: number, y: number) => void) | null>(null);

export interface InstrumentActionsButtonProps {
  className?: string;
  iconSize?: number;
}

/** The row's one actions button: opens the same menu as a right-click, under the button. */
export const InstrumentActionsButton: React.FC<InstrumentActionsButtonProps> = ({ className, iconSize = 12 }) => {
  const openAt = useContext(OpenMenuContext);
  return (
    <Button variant="ghost" size="sm" className={className}
      title="Instrument actions" aria-label="Instrument actions" aria-haspopup="menu"
      // The row previews the sound on pointer down and selects on click: the button does neither.
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        const r = e.currentTarget.getBoundingClientRect();
        openAt?.(r.left, r.bottom);
      }}
    >
      <MoreHorizontal size={iconSize} />
    </Button>
  );
};

interface InstrumentContextMenuProps {
  instrumentId: number;
  onEdit?: () => void;
  onSavePreset?: () => void;
  children: React.ReactNode;
  /** Class for the wrapper element (the instrument list passes "contents" so its rows stay subgrid items). */
  className?: string;
}

export const InstrumentContextMenu: React.FC<InstrumentContextMenuProps> = ({
  instrumentId,
  onEdit,
  onSavePreset,
  children,
  className,
}) => {
  const { position, open, openAt, close, isOpen } = useContextMenu();
  const { nameLength } = useSongCapabilities();
  const instruments = useInstrumentStore((s) => s.instruments);
  const setCurrentInstrument = useInstrumentStore((s) => s.setCurrentInstrument);
  const cloneInstrument = useInstrumentStore((s) => s.cloneInstrument);
  const deleteInstrument = useInstrumentStore((s) => s.deleteInstrument);
  const moveInstrument = useInstrumentStore((s) => s.moveInstrument);
  const updateInstrument = useInstrumentStore((s) => s.updateInstrument);


  // Dialog states
  const [showRenameDialog, setShowRenameDialog] = useState(false);
  const [showResetDialog, setShowResetDialog] = useState(false);

  const instrument = instruments.find((i) => i.id === instrumentId);
  const canDelete = instruments.length > 1;

  const handlePopOut = useCallback(() => {
    setCurrentInstrument(instrumentId);
    if (isPanelPoppedOut('instrument-editor')) {
      focusPopout('DEViLBOX — Instrument Editor');
    } else {
      setPanelPoppedOut('instrument-editor', true, { w: 1000, h: 800 });
    }
  }, [instrumentId, setCurrentInstrument]);

  // A klystrack song slot's data lives in the engine's song: the generic clone/delete would touch only the config shell.
  const handleDuplicate = useCallback(() => {
    if (instrument && isKlysSongSlot(instrument)) void duplicateKlysInstrumentSlot(klysInstrumentIndex(instrumentId));
    else cloneInstrument(instrumentId);
  }, [instrument, instrumentId, cloneInstrument]);

  const handleDelete = useCallback(() => {
    if (!canDelete) return;
    if (instrument && isKlysSongSlot(instrument)) void deleteKlysInstrumentSlot(klysInstrumentIndex(instrumentId));
    else deleteInstrument(instrumentId);
  }, [canDelete, instrument, instrumentId, deleteInstrument]);

  /** Save/load items for the instrument's own file format, if it has one. */
  const fileItems = useMemo((): MenuItemType[] => {
    if (!instrument) return [];
    const inst = instrument;
    const id = instrumentId;
    if (inst.synthType === 'HivelySynth') return [
      {
        id: 'save-ahi', label: 'Save instrument as .ahi file', icon: <Download size={14} />,
        onClick: () => { if (inst.hively) downloadInstrumentFile(exportAsAhi(inst.hively, inst.name), inst.name, 'ahi'); },
      },
      {
        id: 'load-ahi', label: 'Load instrument from .ahi file', icon: <Upload size={14} />,
        onClick: () => pickFileBytes('.ahi', (buffer) => {
          try {
            const { config, name } = parseAhiFile(buffer);
            updateInstrument(id, { hively: config, name });
          } catch (err) {
            console.error('[AhiLoad] Failed to parse .ahi:', err);
          }
        }),
      },
    ];
    if (isKlysSongSlot(inst)) return [
      {
        id: 'save-ki', label: 'Save klystrack instrument file (.ki)', icon: <Save size={14} />,
        onClick: () => void (async () => {
          const bytes = await saveKlysInstrumentFile(klysInstrumentIndex(id));
          if (bytes) downloadInstrumentFile(bytes, inst.name, 'ki');
          else notify.error('Could not save the klystrack instrument');
        })(),
      },
      {
        id: 'load-ki', label: 'Load klystrack instrument file (.ki)', icon: <FolderOpen size={14} />,
        onClick: () => pickFileBytes('.ki', async (buffer) => {
          if (!(await loadKlysInstrumentFile(klysInstrumentIndex(id), buffer))) {
            notify.error('Could not load the klystrack instrument file');
          }
        }),
      },
    ];
    if (inst.synthType === 'Sampler') return [
      {
        id: 'save-xi', label: 'Save instrument as .xi file', icon: <Download size={14} />,
        onClick: () => void (async () => {
          try {
            const { writeXI } = await import('@lib/export/XIExporter');
            downloadInstrumentFile(new Uint8Array(await writeXI(inst)), inst.name, 'xi');
          } catch (err) {
            notify.error(err instanceof Error ? err.message : String(err));
          }
        })(),
      },
      {
        id: 'load-xi', label: 'Load instrument from .xi file', icon: <Upload size={14} />,
        onClick: () => pickFileBytes('.xi', (buffer) => {
          try {
            loadXIFile(id, buffer);
          } catch (err) {
            notify.error(err instanceof Error ? err.message : String(err));
          }
        }),
      },
      {
        id: 'save-mli', label: 'Save instrument as .mli file', icon: <Download size={14} />,
        onClick: () => downloadInstrumentFile(exportMusicLineInstrument(inst), inst.name, 'mli'),
      },
      {
        id: 'load-mli', label: 'Load instrument from .mli file', icon: <Upload size={14} />,
        onClick: () => pickFileBytes('.mli', (buffer) => {
          try {
            const result = parseMusicLineInstrument(new Uint8Array(buffer));
            if (result) updateInstrument(id, { ...result, id });
          } catch (err) {
            console.error('[MliLoad] Failed to parse .mli:', err);
          }
        }),
      },
    ];
    return [];
  }, [instrument, instrumentId, updateInstrument]);

  const handleRename = useCallback((newName: string) => {
    updateInstrument(instrumentId, { name: newName });
  }, [instrumentId, updateInstrument]);

  const handleReset = useCallback(() => {
    updateInstrument(instrumentId, {
      synthType: 'Synth',
      oscillator: { type: 'sawtooth', detune: 0, octave: 0 },
      envelope: { attack: 0.01, decay: 0.2, sustain: 0.5, release: 0.3 },
      filter: { type: 'lowpass', frequency: 2000, Q: 1, rolloff: -12 },
      effects: [],
      volume: -6,
      pan: 0,
    });
  }, [instrumentId, updateInstrument]);

  const menuItems = useMemo((): MenuItemType[] => {
    if (!instrument) return [];

    return [
      // Edit
      {
        id: 'edit',
        label: 'Edit',
        icon: <Edit3 size={14} />,
        onClick: () => {
          setCurrentInstrument(instrumentId);
          onEdit?.();
        },
      },
      {
        id: 'pop-out',
        label: 'Pop out editor',
        icon: <ExternalLink size={14} />,
        onClick: handlePopOut,
      },
      { type: 'divider' },
      // Duplicate
      {
        id: 'duplicate',
        label: 'Duplicate',
        icon: <Copy size={14} />,
        onClick: handleDuplicate,
      },
      {
        id: 'move-up',
        label: 'Move Up',
        icon: <ArrowUp size={14} />,
        disabled: instruments[0]?.id === instrumentId,
        onClick: () => moveInstrument(instrumentId, 'up'),
      },
      {
        id: 'move-down',
        label: 'Move Down',
        icon: <ArrowDown size={14} />,
        disabled: instruments[instruments.length - 1]?.id === instrumentId,
        onClick: () => moveInstrument(instrumentId, 'down'),
      },
      // Delete
      {
        id: 'delete',
        label: 'Delete',
        icon: <Trash2 size={14} />,
        danger: true,
        disabled: !canDelete,
        onClick: handleDelete,
      },
      { type: 'divider' },
      // Rename
      {
        id: 'rename',
        label: 'Rename',
        icon: <FileText size={14} />,
        onClick: () => setShowRenameDialog(true),
      },
      { type: 'divider' },
      // Copy Settings
      {
        id: 'copy-settings',
        label: 'Copy Settings',
        icon: <ClipboardCopy size={14} />,
        onClick: () => {
          // Store in localStorage for clipboard
          localStorage.setItem('devilbox-instrument-clipboard', JSON.stringify(stampInstrument(instrument)));
        },
      },
      // Paste Settings
      {
        id: 'paste-settings',
        label: 'Paste Settings',
        icon: <ClipboardPaste size={14} />,
        onClick: () => {
          const clipboardData = localStorage.getItem('devilbox-instrument-clipboard');
          if (clipboardData) {
            try {
              const sourceInstrument = readStampedInstrument(JSON.parse(clipboardData) as InstrumentConfig);
              // Copy everything except id and name
              const { id: _id, name: _name, ...settings } = sourceInstrument;
              void _id; void _name;
              updateInstrument(instrumentId, settings);
            } catch (e) {
              console.error('Failed to paste instrument settings:', e);
            }
          }
        },
      },
      { type: 'divider' },
      // Save as Preset
      {
        id: 'save-preset',
        label: 'Save as Preset',
        icon: <Save size={14} />,
        onClick: () => {
          onSavePreset?.();
        },
      },
      // Reset to Default
      {
        id: 'reset',
        label: 'Reset to Default',
        icon: <RotateCcw size={14} />,
        danger: true,
        onClick: () => setShowResetDialog(true),
      },
      ...(fileItems.length ? [{ type: 'divider' } as const, ...fileItems] : []),
    ];
  }, [
    fileItems,
    handlePopOut,
    handleDuplicate,
    handleDelete,
    instrument,
    instrumentId,
    canDelete,
    setCurrentInstrument,
    moveInstrument,
    instruments,
    updateInstrument,
    onEdit,
    onSavePreset,
  ]);

  return (
    <div onContextMenu={open} className={className}>
      <OpenMenuContext.Provider value={openAt}>{children}</OpenMenuContext.Provider>
      {isOpen && (
        <ContextMenu
          items={menuItems}
          position={position}
          onClose={close}
        />
      )}

      {/* Rename Dialog */}
      <RenameDialog
        isOpen={showRenameDialog}
        currentName={instrument?.name || ''}
        onConfirm={handleRename}
        onClose={() => setShowRenameDialog(false)}
        title="Rename Instrument"
        placeholder="Enter instrument name"
        maxLength={nameLength ?? undefined}
      />

      {/* Reset Confirmation Dialog */}
      <ConfirmDialog
        isOpen={showResetDialog}
        title="Reset Instrument"
        message="Reset this instrument to default settings? This cannot be undone."
        confirmLabel="Reset"
        danger
        onConfirm={handleReset}
        onClose={() => setShowResetDialog(false)}
      />
    </div>
  );
};
