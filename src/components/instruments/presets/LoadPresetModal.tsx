/**
 * LoadPresetModal - Modal for loading factory & user presets into current instrument
 */

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useInstrumentStore } from '@stores';
import { usePresetStore, type PresetCategory as UserPresetCategory } from '@stores/usePresetStore';
import { notify } from '@stores/useNotificationStore';
import { PRESET_CATEGORIES, type PresetCategory, factoryPresetsByName } from '@constants/factoryPresets';
import { fromPresetConfig } from '@lib/presets/presetConfig';
import { byName } from '@lib/presets/presetGroups';
import { visibleFactoryCategories } from '@constants/factoryPresets/visibleCategories';
import { useAllowedSynthTypes } from '@hooks/useAllowedSynthTypes';
import { getSynthInfo } from '@constants/synthCategories';
import { synthTypeCategory } from '@stores/instrumentCategoryColors';
import { getToneEngine } from '@engine/ToneEngine';
import * as LucideIcons from 'lucide-react';
import { X, Search, Check, Zap, Trash2, Download, Upload, Tag, FolderOpen } from 'lucide-react';
import * as Tone from 'tone';
import type { InstrumentConfig, InstrumentPreset } from '@typedefs/instrument';
import { NKSLibraryBrowser, type PresetLoadEvent } from '@components/midi/NKSLibraryBrowser';
import { setPendingPresetData } from '@lib/pendingPresetData';
import { Button } from '@components/ui/Button';
import { TabStrip } from '@components/ui/TabStrip';
import { CustomSelect } from '@components/common/CustomSelect';
import { useIsCoarsePointer } from '@hooks/useBreakpoint';
import { importPresetFiles, presetFileExtensions } from '@/lib/presetImport';
import { useRegisterOpenModal } from '@components/ui/useRegisterOpenModal';

type BrowseMode = 'factory' | 'user' | 'library';

interface LoadPresetModalProps {
  onClose: () => void;
  /** When true, renders inline without portal/overlay/header chrome */
  embedded?: boolean;
}

export const LoadPresetModal: React.FC<LoadPresetModalProps> = ({ onClose, embedded = false }) => {
  useRegisterOpenModal(!embedded);
  const currentInstrumentId = useInstrumentStore((s) => s.currentInstrumentId);
  const instruments = useInstrumentStore((s) => s.instruments);
  const updateInstrument = useInstrumentStore((s) => s.updateInstrument);
  const applyPreset = useInstrumentStore((s) => s.applyPreset);
  const createInstrument = useInstrumentStore((s) => s.createInstrument);
  const setPreviewInstrument = useInstrumentStore((s) => s.setPreviewInstrument);
  const {
    userPresets,
    deletePreset,
    addToRecent,
    exportPresets,
    importPresets,
    importNKSFFiles,
    exportAllPresetsAsNKSF,
  } = usePresetStore();

  const [browseMode, setBrowseMode] = useState<BrowseMode>('factory');
  const [activeCategory, setActiveCategory] = useState<PresetCategory>('Bass');
  const [userFilterCategory, setUserFilterCategory] = useState<UserPresetCategory | 'All'>('All');
  const [searchQuery, setSearchQuery] = useState('');
  // A finger has no double-click (iOS turns double-tap into zoom): one tap loads the preset.
  const coarsePointer = useIsCoarsePointer();
  const [selectedPresetName, setSelectedPresetName] = useState<string | null>(null);
  const [selectedUserPresetId, setSelectedUserPresetId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const nksfInputRef = useRef<HTMLInputElement>(null);
  const presetFileInputRef = useRef<HTMLInputElement>(null);
  const presetFolderInputRef = useRef<HTMLInputElement>(null);

  const { allowed } = useAllowedSynthTypes();
  const factoryCategories = visibleFactoryCategories(allowed);
  const userCategories: (UserPresetCategory | 'All')[] = ['All', 'Bass', 'Lead', 'Pad', 'Drum', 'FX', 'User'];

  // Handle mode change
  const handleModeChange = (mode: BrowseMode) => {
    setBrowseMode(mode);
    setSelectedPresetName(null);
    setSelectedUserPresetId(null);
    setSearchQuery('');
  };

  // Handle category change - reset selection and search
  const handleCategoryChange = (category: PresetCategory) => {
    setActiveCategory(category);
    setSelectedPresetName(null);
    setSearchQuery('');
  };

  // Find the selected preset object (factory or user)
  const selectedPreset = useMemo(() => {
    if (browseMode === 'user' && selectedUserPresetId) {
      const userPreset = userPresets.find(p => p.id === selectedUserPresetId);
      return userPreset ? fromPresetConfig(userPreset.config) : null;
    }
    if (browseMode === 'factory' && selectedPresetName) {
      return (PRESET_CATEGORIES[activeCategory] as InstrumentPreset['config'][]).find(p => p.name === selectedPresetName) || null;
    }
    return null;
  }, [browseMode, selectedPresetName, activeCategory, selectedUserPresetId, userPresets]);

  // Handle Escape key to close modal
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  // Handle preview instrument sync
  useEffect(() => {
    if (selectedPreset) {
      const previewConfig = {
        ...selectedPreset,
        id: 999,
        isLive: true,
      } as InstrumentConfig;

      setPreviewInstrument(previewConfig);
      try {
        getToneEngine().invalidateInstrument(999);
      } catch {
        // Ignored
      }
    } else {
      setPreviewInstrument(null);
    }

    return () => {
      setPreviewInstrument(null);
      // Dispose the preview engine instance to prevent stale sounds
      try {
        getToneEngine().invalidateInstrument(999);
      } catch {
        // Engine may not be available during teardown
      }
    };
  }, [selectedPreset, setPreviewInstrument]);

  // Keyboard support for jamming (2 Octaves, Standard Tracker Layout)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (document.activeElement?.tagName === 'INPUT') return;

      const keyMap: Record<string, string> = {
        'z': 'C4', 's': 'C#4', 'x': 'D4', 'd': 'D#4', 'c': 'E4', 'v': 'F4',
        'g': 'F#4', 'b': 'G4', 'h': 'G#4', 'n': 'A4', 'j': 'A#4', 'm': 'B4',
        ',': 'C5',
        'q': 'C5', '2': 'C#5', 'w': 'D5', '3': 'D#5', 'e': 'E5', 'r': 'F5',
        '5': 'F#5', 't': 'G5', '6': 'G#5', 'y': 'A5', '7': 'A#5', 'u': 'B5',
        'i': 'C6'
      };

      const note = keyMap[e.key.toLowerCase()];
      if (note && selectedPreset) {
        const engine = getToneEngine();
        const previewConfig = { ...selectedPreset, id: 999, isLive: true } as InstrumentConfig;
        engine.triggerPolyNoteAttack(999, note, 1, previewConfig);
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (document.activeElement?.tagName === 'INPUT') return;

      const keyMap: Record<string, string> = {
        'z': 'C4', 's': 'C#4', 'x': 'D4', 'd': 'D#4', 'c': 'E4', 'v': 'F4',
        'g': 'F#4', 'b': 'G4', 'h': 'G#4', 'n': 'A4', 'j': 'A#4', 'm': 'B4',
        ',': 'C5',
        'q': 'C5', '2': 'C#5', 'w': 'D5', '3': 'D#5', 'e': 'E5', 'r': 'F5',
        '5': 'F#5', 't': 'G5', '6': 'G#5', 'y': 'A5', '7': 'A#5', 'u': 'B5',
        'i': 'C6'
      };

      const note = keyMap[e.key.toLowerCase()];
      if (note && selectedPreset) {
        const engine = getToneEngine();
        const previewConfig = { ...selectedPreset, id: 999, isLive: true } as InstrumentConfig;
        engine.triggerPolyNoteRelease(999, note, previewConfig);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, [selectedPreset]);

  // Get icon for synth type
  const getIcon = (iconName: string) => {
    const Icon = (LucideIcons as unknown as Record<string, React.ComponentType<{ size?: number; className?: string }>>)[iconName];
    return Icon || LucideIcons.Music2;
  };

  // Filter factory presets
  const filteredFactoryPresets = useMemo(() => {
    const categoryPresets = factoryPresetsByName(activeCategory);
    if (!searchQuery.trim()) return categoryPresets;
    const query = searchQuery.toLowerCase();
    return categoryPresets.filter((preset) =>
      preset.name?.toLowerCase().includes(query) ||
      preset.synthType?.toLowerCase().includes(query)
    );
  }, [activeCategory, searchQuery]);

  // Filter user presets
  const filteredUserPresets = useMemo(() => {
    let presets = [...userPresets].sort(byName);
    if (userFilterCategory !== 'All') {
      presets = presets.filter(p => p.category === userFilterCategory);
    }
    if (!searchQuery.trim()) return presets;
    const query = searchQuery.toLowerCase();
    return presets.filter((preset) =>
      preset.name.toLowerCase().includes(query) ||
      preset.synthType.toLowerCase().includes(query) ||
      preset.tags.some(t => t.toLowerCase().includes(query))
    );
  }, [userPresets, userFilterCategory, searchQuery]);

  // Handle loading a preset
  const handleLoadPreset = (preset: InstrumentPreset['config']) => {
    const hasCurrentInstrument = currentInstrumentId !== null && instruments.some(i => i.id === currentInstrumentId);
    if (hasCurrentInstrument) {
      updateInstrument(currentInstrumentId!, preset);
    } else {
      createInstrument(preset);
    }
    onClose();
  };

  // Handle loading a user preset
  const handleLoadUserPreset = (presetId: string, config: InstrumentPreset['config']) => {
    addToRecent(presetId);
    const hasCurrentInstrument = currentInstrumentId !== null && instruments.some(i => i.id === currentInstrumentId);
    if (hasCurrentInstrument) {
      applyPreset(currentInstrumentId!, config);
    } else {
      createInstrument(fromPresetConfig(config));
    }
    onClose();
  };

  // Auto-preview on click (factory)
  const handleFactoryPresetClick = async (preset: InstrumentPreset['config']) => {
    setSelectedPresetName(preset.name || null);
    setSelectedUserPresetId(null);

    try {
      // Start audio context if needed (required for first interaction)
      await Tone.start();

      const engine = getToneEngine();
      const previewConfig = { ...preset, id: 999, isLive: true } as InstrumentConfig;

      // Ensure WASM synths are initialized before triggering
      await engine.ensureInstrumentReady(previewConfig);

      engine.triggerPolyNoteAttack(999, 'C4', 1, previewConfig);
      setTimeout(() => {
        engine.triggerPolyNoteRelease(999, 'C4', previewConfig);
      }, 300);
    } catch (error) {
      console.warn('[LoadPresetModal] Factory preview failed:', error);
    }
  };

  // Auto-preview on click (user)
  const handleUserPresetClick = async (presetId: string, config: InstrumentPreset['config']) => {
    setSelectedUserPresetId(presetId);
    setSelectedPresetName(null);

    try {
      // Start audio context if needed (required for first interaction)
      await Tone.start();

      const engine = getToneEngine();
      const previewConfig = { ...fromPresetConfig(config), id: 999, isLive: true } as InstrumentConfig;

      // Ensure WASM synths are initialized before triggering
      await engine.ensureInstrumentReady(previewConfig);

      engine.triggerPolyNoteAttack(999, 'C4', 1, previewConfig);
      setTimeout(() => {
        engine.triggerPolyNoteRelease(999, 'C4', previewConfig);
      }, 300);
    } catch (error) {
      console.warn('[LoadPresetModal] User preview failed:', error);
    }
  };

  // Delete user preset
  const handleDeleteUserPreset = (e: React.MouseEvent, presetId: string) => {
    e.stopPropagation();
    deletePreset(presetId);
    if (selectedUserPresetId === presetId) {
      setSelectedUserPresetId(null);
    }
    notify.success('Preset deleted', 2000);
  };

  // Export user presets as JSON
  const handleExportJSON = () => {
    const presets = exportPresets();
    if (presets.length === 0) {
      notify.warning('No user presets to export');
      return;
    }
    const blob = new Blob([JSON.stringify(presets, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'devilbox-presets.json';
    a.click();
    URL.revokeObjectURL(url);
    notify.success(`Exported ${presets.length} presets`, 2000);
  };

  // Import user presets from JSON
  const handleImportJSON = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const presets = JSON.parse(reader.result as string);
        if (Array.isArray(presets)) {
          importPresets(presets);
          notify.success(`Imported ${presets.length} presets`, 2000);
        } else {
          notify.error('Invalid preset file format');
        }
      } catch {
        notify.error('Failed to parse preset file');
      }
    };
    reader.readAsText(file);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  // Import NKSF files
  const handleImportNKSF = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const imported = await importNKSFFiles(Array.from(files));
    if (imported.length > 0) {
      notify.success(`Imported ${imported.length} NKSF presets`, 2000);
    } else {
      notify.error('Failed to import NKSF files');
    }
    if (nksfInputRef.current) nksfInputRef.current.value = '';
  };

  // Synth preset files (DX7 / CZ SysEx, ...): saved to the user presets and loaded into the current instrument
  const handleImportPresetFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    // File pick and folder pick share this path; an .sfz arrives with its samples as companions, as on drop
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) return;
    const result = await importPresetFiles(files, { instrumentId: currentInstrumentId ?? undefined });
    if (result.errors.length > 0) notify.error(result.errors.join('; '));
    if (result.presets.length > 0) notify.success(`Imported ${result.presets.length} preset${result.presets.length === 1 ? '' : 's'}${result.applied ? `, ${result.applied.name} loaded` : ''}`, 2000);
  };

  // One card look for factory and user presets. In Modern Dark the unselected card takes the darker ground of the synth cards (data-synth-card).
  const presetCardClass = (isSelected: boolean) => `p-2 rounded border text-left whitespace-normal flex-col min-w-0 overflow-hidden items-stretch !justify-start transition-colors group ${
    isSelected
      ? 'bg-ft2-cursor text-ft2-bg border-ft2-cursor hover:bg-ft2-cursor hover:text-ft2-bg'
      : 'bg-ft2-header text-ft2-text border-ft2-border hover:border-ft2-highlight'
  }`;

  const presetCount = browseMode === 'factory' ? filteredFactoryPresets.length : filteredUserPresets.length;

  // In embedded mode, force Factory/User only (Library is a top-level tab in AddInstrumentDialog)
  const activeBrowseMode: BrowseMode = embedded && browseMode === 'library' ? 'factory' : browseMode;

  const innerContent = (
    <div data-synth-browser-ground className={`${embedded ? 'h-full' : 'w-full h-full'} bg-ft2-bg flex flex-col overflow-hidden`}>
      {/* Header — only in standalone mode */}
      {!embedded && (
        <div className="flex items-center justify-between px-4 py-2 bg-ft2-header border-b border-ft2-border">
          <h2 className="text-ft2-text font-medium text-xs">Load preset</h2>
          <Button variant="icon" size="icon" onClick={onClose} title="Close" aria-label="Close">
            <X size={16} />
          </Button>
        </div>
      )}

      {/* One toolbar row: source, search, category, and for user presets import and export. It wraps in a narrow
          window. The category is a select, not a list at the left: 48 names fit no side list without taking card
          width, and a select works the same on a phone. */}
      <div data-preset-toolbar className="flex flex-wrap items-center gap-2 px-4 py-2 bg-ft2-header border-b border-ft2-border">
        <TabStrip
          ariaLabel="Preset source"
          className="shrink-0"
          tabHeight={coarsePointer ? 32 : undefined}
          tabs={[
            { id: 'factory' as const, label: 'Factory' },
            { id: 'user' as const, label: `User (${userPresets.length})` },
            // Embedded: Library is a top-level tab of Add Instrument.
            ...(embedded ? [] : [{ id: 'library' as const, label: 'Library' }]),
          ]}
          active={activeBrowseMode}
          onChange={handleModeChange}
        />
        {activeBrowseMode !== 'library' && (
          <>
            <div className="relative flex-1 min-w-[140px]">
              <Search size={12} className="absolute left-2 top-1/2 -translate-y-1/2 text-text-muted" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={activeBrowseMode === 'factory' ? 'Search factory presets' : 'Search user presets by name, synth type or tag'}
                className="w-full h-6 pl-7 pr-2 bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary text-[11px] focus:outline-none focus:ring-1 focus:ring-accent-primary placeholder:text-text-muted"
                autoFocus
              />
            </div>
            {activeBrowseMode === 'factory' ? (
              <CustomSelect
                prefix="Category"
                title="Preset category"
                value={activeCategory}
                onChange={(v) => handleCategoryChange(v as PresetCategory)}
                options={[...factoryCategories].sort((a, b) => byName({ name: a }, { name: b })).map((c) => ({ value: c, label: c }))}
              />
            ) : (
              <>
                <CustomSelect
                  prefix="Category"
                  title="Preset category"
                  value={userFilterCategory}
                  onChange={(v) => { setUserFilterCategory(v as UserPresetCategory | 'All'); setSelectedUserPresetId(null); }}
                  options={userCategories.map((c) => ({ value: c, label: c }))}
                />
                <div data-preset-transfer className="flex flex-wrap items-center gap-1">
                  <Button size="sm" variant="default" icon={<Upload size={10} />} onClick={() => fileInputRef.current?.click()} title="Import presets from JSON file">
                    Import JSON
                  </Button>
                  <Button size="sm" variant="default" icon={<Upload size={10} />} onClick={() => nksfInputRef.current?.click()} title="Import .nksf preset files">
                    Import NKSF
                  </Button>
                  <Button size="sm" variant="default" icon={<Upload size={10} />} onClick={() => presetFileInputRef.current?.click()} title={`Import synth preset files (${presetFileExtensions().join(', ')})`}>
                    Import SysEx
                  </Button>
                  <Button size="sm" variant="default" icon={<FolderOpen size={10} />} onClick={() => presetFolderInputRef.current?.click()} title="Import a folder: an .sfz with its samples, or a bank of preset files">
                    Import folder
                  </Button>
                  <Button size="sm" variant="default" icon={<Download size={10} />} onClick={handleExportJSON} title="Export all user presets as JSON">
                    Export JSON
                  </Button>
                  <Button size="sm" variant="default" icon={<Download size={10} />} onClick={() => exportAllPresetsAsNKSF('DEViLBOX User')} title="Export all presets as .nksf files">
                    Export NKSF
                  </Button>
                </div>
              </>
            )}
          </>
        )}
      </div>

        {/* Library Browser (NKS + DEViLBOX presets) */}
        {activeBrowseMode === 'library' ? (
          <div className="flex-1 min-h-0">
            <NKSLibraryBrowser onLoadPreset={({ preset, data }: PresetLoadEvent) => {
              // DEViLBOX synth presets → create instrument with the right synth type
              if ('synth' in preset && preset.synth) {
                const synthTypeMap: Record<string, string> = {
                  helm: 'Helm', surge: 'Surge', obxf: 'OBXf', odin2: 'Odin2', dexed: 'DX7',
                };
                const synthType = synthTypeMap[preset.synth];
                if (synthType) {
                  const hasCurrentInstrument = currentInstrumentId !== null && instruments.some(i => i.id === currentInstrumentId);
                  if (hasCurrentInstrument) {
                    updateInstrument(currentInstrumentId!, { name: preset.name, synthType: synthType as InstrumentConfig['synthType'] });
                  } else {
                    createInstrument({ name: preset.name, synthType: synthType as InstrumentConfig['synthType'] });
                  }

                  // Store preset data so the hardware UI can pick it up on mount
                  if (data) {
                    const presetType = preset.synth === 'helm' ? 'helm' : 'dexed';
                    setPendingPresetData(presetType as 'helm' | 'dexed', data);
                  }

                  onClose();
                }
              }
              notify.success(`Loaded: ${preset.name}`);
            }} />
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto scroll-list p-4 scrollbar-ft2" key={`${activeBrowseMode}-${activeCategory}-${userFilterCategory}`}>
          {activeBrowseMode === 'factory' ? (
            // Factory presets
            filteredFactoryPresets.length === 0 ? (
              <div className="flex items-center justify-center h-full text-ft2-textDim text-xs">
                No presets found matching &quot;{searchQuery}&quot;
              </div>
            ) : (
              <div data-preset-grid className="grid gap-2 [grid-template-columns:repeat(auto-fill,minmax(150px,1fr))]">
                {filteredFactoryPresets.map((preset, index) => {
                  const synthInfo = getSynthInfo(preset.synthType || 'Synth');
                  const IconComponent = getIcon(synthInfo.icon);
                  const isSelected = selectedPresetName === preset.name;

                  return (
                    <Button variant="ghost" size="sm"
                      key={`${activeCategory}-${preset.name}-${index}`}
                      data-synth-card={isSelected ? undefined : ''}
                      data-lamp={synthTypeCategory(preset.synthType || 'Synth')}
                      aria-pressed={isSelected}
                      onClick={() => coarsePointer ? handleLoadPreset(preset) : handleFactoryPresetClick(preset)}
                      onDoubleClick={() => handleLoadPreset(preset)}
                      className={presetCardClass(isSelected)}
                    >
                      <div className="flex items-start gap-2 w-full min-w-0">
                        <IconComponent data-lamp-print={isSelected ? undefined : ''} size={14} className={`shrink-0 mt-px ${isSelected ? 'text-ft2-bg' : synthInfo.color}`} />
                        <span title={preset.name} className="font-medium text-xs leading-4 min-w-0 break-words line-clamp-2">
                          {preset.name}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-1 w-full min-w-0">
                        <span className="text-[10px] leading-4 min-w-0 truncate opacity-70">
                          {preset.synthType}
                        </span>
                        {preset.effects && preset.effects.length > 0 && (
                          <span data-ui="badge" className={`text-[9px] leading-4 px-1 rounded shrink-0 ${isSelected ? 'bg-ft2-bg/20 text-ft2-bg' : 'bg-accent-success/20 text-accent-success'}`}>
                            {preset.effects.length} effects
                          </span>
                        )}
                      </div>
                    </Button>
                  );
                })}
              </div>
            )
          ) : (
            // User presets
            filteredUserPresets.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full gap-3 text-ft2-textDim">
                <span className="text-xs">
                  {userPresets.length === 0 ? 'No user presets yet' : `No presets matching "${searchQuery}"`}
                </span>
                {userPresets.length === 0 && (
                  <p className="text-xs text-center max-w-md">
                    Save presets from the instrument editor to build your library.
                    You can also import presets using the buttons above.
                  </p>
                )}
              </div>
            ) : (
              <div data-preset-grid className="grid gap-2 [grid-template-columns:repeat(auto-fill,minmax(150px,1fr))]">
                {filteredUserPresets.map((preset) => {
                  const synthInfo = getSynthInfo(preset.synthType);
                  const IconComponent = getIcon(synthInfo.icon);
                  const isSelected = selectedUserPresetId === preset.id;

                  return (
                    <div
                      key={preset.id}
                      data-synth-card={isSelected ? undefined : ''}
                      data-lamp={synthTypeCategory(preset.synthType)}
                      onClick={() => coarsePointer ? handleLoadUserPreset(preset.id, preset.config) : handleUserPresetClick(preset.id, preset.config)}
                      onDoubleClick={() => handleLoadUserPreset(preset.id, preset.config)}
                      className={`flex cursor-pointer relative ${presetCardClass(isSelected)}`}
                    >
                      {/* Delete button */}
                      <Button variant="icon" size="icon"
                        onClick={(e) => handleDeleteUserPreset(e, preset.id)}
                        className={`absolute top-1 right-1 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100 transition-opacity ${isSelected ? 'text-ft2-bg' : 'text-accent-error'}`}
                        title="Delete preset"
                        aria-label={`Delete ${preset.name}`}
                      >
                        <Trash2 size={12} />
                      </Button>

                      <div className="flex items-start gap-2 min-w-0 pr-5">
                        <IconComponent data-lamp-print={isSelected ? undefined : ''} size={14} className={`shrink-0 mt-px ${isSelected ? 'text-ft2-bg' : synthInfo.color}`} />
                        <span title={preset.name} className="font-medium text-xs leading-4 min-w-0 break-words line-clamp-2">
                          {preset.name}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-1 min-w-0">
                        <span className="text-[10px] leading-4 min-w-0 truncate opacity-70">
                          {preset.synthType}
                        </span>
                        <span data-ui="badge" className={`text-[9px] leading-4 px-1 rounded shrink-0 ${isSelected ? 'bg-ft2-bg/20 text-ft2-bg' : 'bg-accent-warning/10 text-accent-warning'}`}>
                          {preset.category}
                        </span>
                      </div>
                      {/* Tags */}
                      {preset.tags.length > 0 && (
                        <div className="flex flex-wrap gap-1 mt-1">
                          {preset.tags.slice(0, 3).map((tag) => (
                            <span
                              key={tag}
                              className={`text-[9px] px-1 rounded flex items-center gap-0.5 ${
                                isSelected ? 'bg-ft2-bg/20 text-ft2-bg' : 'bg-ft2-header text-ft2-textDim'
                              }`}
                            >
                              <Tag size={7} />
                              {tag}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )
          )}
        </div>
        )} {/* end factory/user branch */}

        {/* Footer — hidden in Library mode */}
        {activeBrowseMode !== 'library' && (
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 px-4 py-2 pb-6 sm:pb-2 bg-ft2-header border-t border-ft2-border safe-area-bottom">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4 min-w-0">
            <div className="text-ft2-textDim text-[11px] truncate">
              {presetCount} preset{presetCount !== 1 ? 's' : ''} in {activeBrowseMode === 'factory' ? activeCategory : (userFilterCategory === 'All' ? 'all user categories' : userFilterCategory)}
              {(selectedPresetName || selectedUserPresetId) && <span className="ml-2 text-ft2-text hidden sm:inline">Double-click to apply</span>}
            </div>

            {/* Jam Indicator - Hidden on mobile */}
            {selectedPreset && (
              <div className="hidden sm:flex items-center gap-1 text-[11px] text-accent-warning">
                <Zap size={12} className="fill-accent-warning" />
                Jam active
              </div>
            )}
          </div>

          <div className="flex gap-2 w-full sm:w-auto">
            <Button variant="default" data-ui="button"
              onClick={onClose}
              className="flex-1 sm:flex-none"
              style={coarsePointer ? { height: 40 } : undefined}
            >
              Cancel
            </Button>
            <Button variant="primary" data-ui="button" icon={<Check size={12} />}
              style={coarsePointer ? { height: 40 } : undefined}
              onClick={() => {
                if (activeBrowseMode === 'user' && selectedUserPresetId) {
                  const preset = userPresets.find(p => p.id === selectedUserPresetId);
                  if (preset) handleLoadUserPreset(preset.id, preset.config);
                } else if (selectedPreset) {
                  handleLoadPreset(selectedPreset);
                }
              }}
              disabled={!selectedPreset}
              className="flex-1 sm:flex-none"
            >
              Load preset
            </Button>
          </div>
        </div>
        )} {/* end footer */}

        {/* Hidden file inputs */}
        <input
          ref={fileInputRef}
          type="file"
          accept=".json"
          className="hidden"
          onChange={handleImportJSON}
        />
        <input
          ref={nksfInputRef}
          type="file"
          accept=".nksf"
          multiple
          className="hidden"
          onChange={handleImportNKSF}
        />
        <input
          ref={presetFileInputRef}
          type="file"
          accept={[...presetFileExtensions(), '.sfzh', '.wav', '.flac', '.ogg', '.mp3', '.aiff', '.aif'].join(',')}
          multiple
          className="hidden"
          onChange={handleImportPresetFiles}
        />
        <input
          ref={presetFolderInputRef}
          type="file"
          {...({ webkitdirectory: '', directory: '' } as React.InputHTMLAttributes<HTMLInputElement>)}
          className="hidden"
          onChange={handleImportPresetFiles}
        />
      </div>
  );

  if (embedded) {
    return innerContent;
  }

  return createPortal(
    <div className="dialog-screen fixed inset-0 z-[99990] flex items-center justify-center bg-dark-bg/90">
      {innerContent}
    </div>,
    document.body
  );
};
