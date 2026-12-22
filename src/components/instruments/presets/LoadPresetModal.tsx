/**
 * LoadPresetModal - Modal for loading factory & user presets into current instrument
 */

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useInstrumentStore } from '@stores';
import { usePresetStore, type PresetCategory as UserPresetCategory } from '@stores/usePresetStore';
import { notify } from '@stores/useNotificationStore';
import { PRESET_CATEGORIES, type PresetCategory, factoryPresetsByName } from '@constants/factoryPresets';
import { byName } from '@lib/presets/presetGroups';
import { visibleFactoryCategories } from '@constants/factoryPresets/visibleCategories';
import { useAllowedSynthTypes } from '@hooks/useAllowedSynthTypes';
import { getSynthInfo } from '@constants/synthCategories';
import { getToneEngine } from '@engine/ToneEngine';
import * as LucideIcons from 'lucide-react';
import { X, Search, Check, Zap, Trash2, Download, Upload, Tag, Library, FolderOpen } from 'lucide-react';
import * as Tone from 'tone';
import type { InstrumentConfig, InstrumentPreset } from '@typedefs/instrument';
import { NKSLibraryBrowser, type PresetLoadEvent } from '@components/midi/NKSLibraryBrowser';
import { setPendingPresetData } from '@lib/pendingPresetData';
import { Button } from '@components/ui/Button';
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
      return userPreset ? userPreset.config : null;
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
      updateInstrument(currentInstrumentId!, config);
    } else {
      createInstrument(config);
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
      const previewConfig = { ...config, id: 999, isLive: true } as InstrumentConfig;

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

  // Get category color
  const getCategoryColor = (category: string) => {
    const colors: Record<string, string> = {
      Bass: 'text-blue-400', Leads: 'text-yellow-400', Pads: 'text-purple-400',
      Drums: 'text-accent-error', 'TR-808': 'text-accent-error', 'TR-909': 'text-accent-warning',
      'TR-707': 'text-accent-error', 'TR-505': 'text-accent-warning', Chip: 'text-accent-highlight',
      Furnace: 'text-accent-success', FX: 'text-accent-success', Dub: 'text-accent-success',
      DubSiren: 'text-red-500', SpaceLaser: 'text-green-500', V2: 'text-amber-500',
      Sam: 'text-accent-warning', Synare: 'text-accent-warning', Drumnibus: 'text-accent-success',
      Keys: 'text-amber-600', MAME: 'text-pink-400', Module: 'text-lime-400',
      // User categories
      Lead: 'text-yellow-400', Pad: 'text-purple-400', Drum: 'text-red-400',
      User: 'text-text-secondary', All: 'text-ft2-highlight',
    };
    return colors[category] || 'text-ft2-highlight';
  };

  const presetCount = browseMode === 'factory' ? filteredFactoryPresets.length : filteredUserPresets.length;

  // In embedded mode, force Factory/User only (Library is a top-level tab in AddInstrumentDialog)
  const activeBrowseMode: BrowseMode = embedded && browseMode === 'library' ? 'factory' : browseMode;

  const innerContent = (
    <div className={`${embedded ? 'h-full' : 'w-full h-full'} bg-ft2-bg flex flex-col overflow-hidden`}>
      {/* Header — only in standalone mode */}
      {!embedded && (
        <div className="flex items-center justify-between px-4 py-3 bg-ft2-header border-b-2 border-ft2-border">
          <div>
            <h2 className="text-ft2-highlight font-bold text-sm uppercase tracking-widest">LOAD PRESET</h2>
            <p className="text-ft2-textDim text-[10px]">Browse, Jam and Load sounds</p>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex bg-ft2-bg rounded overflow-hidden border border-ft2-border">
              <Button variant="ghost" size="sm" data-ui="button"
                onClick={() => handleModeChange('factory')}
                className={`px-3 py-1.5 text-[10px] font-black uppercase tracking-tighter transition-all ${
                  activeBrowseMode === 'factory' ? 'bg-ft2-cursor text-ft2-bg' : 'text-ft2-textDim hover:text-ft2-text'
                }`}
              >Factory</Button>
              <Button variant="ghost" size="sm"
                onClick={() => handleModeChange('user')}
                className={`px-3 py-1.5 text-[10px] font-black uppercase tracking-tighter transition-all ${
                  activeBrowseMode === 'user' ? 'bg-accent-warning text-text-inverse' : 'text-ft2-textDim hover:text-ft2-text'
                }`}
              >User ({userPresets.length})</Button>
              <Button variant="primary" size="sm" data-ui="button" aria-pressed={activeBrowseMode === 'library'}
                onClick={() => handleModeChange('library')}
                className={`px-3 py-1.5 text-[10px] font-black uppercase tracking-tighter transition-all flex items-center gap-1 ${
                  activeBrowseMode === 'library' ? 'bg-accent-primary text-text-inverse' : 'text-ft2-textDim hover:text-ft2-text'
                }`}
              ><Library size={10} /> Library</Button>
            </div>
            <Button variant="ghost" size="sm" onClick={onClose} className="p-2 text-ft2-textDim hover:text-ft2-text hover:bg-ft2-border rounded transition-colors">
              <X size={20} />
            </Button>
          </div>
        </div>
      )}

      {/* Embedded mode: Factory/User sub-tabs */}
      {embedded && (
        <div className="flex items-center gap-2 px-4 py-2 bg-dark-bgSecondary border-b border-dark-border">
          <div className="flex bg-dark-bgTertiary rounded overflow-hidden border border-dark-border">
            <Button variant="primary" size="sm" data-ui="button" aria-pressed={activeBrowseMode === 'factory'}
              onClick={() => handleModeChange('factory')}
              className={`px-3 py-1 text-[10px] uppercase tracking-wide transition-all ${
                activeBrowseMode === 'factory' ? 'bg-accent-primary text-text-inverse' : 'text-text-muted hover:text-text-primary'
              }`}
            >Factory</Button>
            <Button variant="primary" size="sm" data-ui="button" aria-pressed={activeBrowseMode === 'user'}
              onClick={() => handleModeChange('user')}
              className={`px-3 py-1 text-[10px] uppercase tracking-wide transition-all ${
                activeBrowseMode === 'user' ? 'bg-accent-primary text-text-inverse' : 'text-text-muted hover:text-text-primary'
              }`}
            >User ({userPresets.length})</Button>
          </div>
        </div>
      )}

        {/* Search Bar — hidden in Library mode (has its own search) */}
        {activeBrowseMode !== 'library' && (
        <div className="px-4 py-3 bg-ft2-header border-b border-ft2-border">
          <div className="relative">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-ft2-textDim" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={activeBrowseMode === 'factory' ? 'Search factory presets...' : 'Search user presets by name, synth type, or tag...'}
              className="w-full pl-10 pr-4 py-2 bg-ft2-bg border border-ft2-border text-ft2-text rounded focus:border-ft2-highlight focus:outline-none placeholder:text-ft2-textDim/50"
              autoFocus
            />
          </div>
        </div>
        )}

        {/* Category Tabs — hidden in Library mode */}
        {activeBrowseMode !== 'library' && (
        <div className="flex flex-wrap gap-1 px-4 py-2 bg-ft2-header border-b border-ft2-border">
          {activeBrowseMode === 'factory' ? (
            factoryCategories.map((category) => {
              const isActive = activeCategory === category;
              return (
                <Button variant="ghost" size="sm" data-ui="button"
                  key={category}
                  onClick={() => handleCategoryChange(category)}
                  className={`
                    px-3 py-1.5 text-[10px] font-black rounded transition-all uppercase tracking-tighter
                    ${isActive
                      ? 'bg-ft2-cursor text-ft2-bg shadow-[0_0_15px_rgba(255,255,255,0.2)]'
                      : `bg-ft2-bg border border-ft2-border hover:border-ft2-highlight ${getCategoryColor(category)}`
                    }
                  `}
                >
                  {category}
                </Button>
              );
            })
          ) : (
            <>
              {userCategories.map((category) => {
                const isActive = userFilterCategory === category;
                return (
                  <Button variant="ghost" size="sm"
                    key={category}
                    onClick={() => { setUserFilterCategory(category); setSelectedUserPresetId(null); }}
                    className={`
                      px-3 py-1.5 text-[10px] font-black rounded transition-all uppercase tracking-tighter
                      ${isActive
                        ? 'bg-accent-warning text-text-inverse shadow-[0_0_15px_rgba(245,158,11,0.2)]'
                        : `bg-ft2-bg border border-ft2-border hover:border-accent-warning/50 ${getCategoryColor(category)}`
                      }
                    `}
                  >
                    {category}
                  </Button>
                );
              })}
              {/* Import/Export buttons in tab bar for user mode */}
              <div className="ml-auto flex items-center gap-1">
                <Button variant="ghost" size="sm" data-ui="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-2 py-1.5 text-[10px] rounded bg-ft2-bg border border-ft2-border hover:border-ft2-highlight text-ft2-textDim hover:text-ft2-text transition-all flex items-center gap-1"
                  title="Import presets from JSON file"
                >
                  <Upload size={10} /> Import
                </Button>
                <Button variant="ghost" size="sm" data-ui="button"
                  onClick={() => nksfInputRef.current?.click()}
                  className="px-2 py-1.5 text-[10px] rounded bg-ft2-bg border border-ft2-border hover:border-ft2-highlight text-ft2-textDim hover:text-ft2-text transition-all flex items-center gap-1"
                  title="Import .nksf preset files"
                >
                  <Upload size={10} /> NKSF
                </Button>
                <Button size="sm" variant="ghost" icon={<Upload size={10} />} onClick={() => presetFileInputRef.current?.click()} title={`Import synth preset files (${presetFileExtensions().join(', ')})`}>
                  SysEx
                </Button>
                <Button size="sm" variant="ghost" icon={<FolderOpen size={10} />} onClick={() => presetFolderInputRef.current?.click()} title="Import a folder: an .sfz with its samples, or a bank of preset files">
                  Folder
                </Button>
                <Button variant="ghost" size="sm" data-ui="button"
                  onClick={handleExportJSON}
                  className="px-2 py-1.5 text-[10px] rounded bg-ft2-bg border border-ft2-border hover:border-ft2-highlight text-ft2-textDim hover:text-ft2-text transition-all flex items-center gap-1"
                  title="Export all user presets as JSON"
                >
                  <Download size={10} /> Export
                </Button>
                <Button variant="ghost" size="sm" data-ui="button"
                  onClick={() => exportAllPresetsAsNKSF('DEViLBOX User')}
                  className="px-2 py-1.5 text-[10px] rounded bg-ft2-bg border border-ft2-border hover:border-ft2-highlight text-ft2-textDim hover:text-ft2-text transition-all flex items-center gap-1"
                  title="Export all presets as .nksf files"
                >
                  <Download size={10} /> NKS
                </Button>
              </div>
            </>
          )}
        </div>
        )} {/* end category tabs */}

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
          <div className="flex-1 overflow-y-auto p-4 scrollbar-ft2" key={`${activeBrowseMode}-${activeCategory}-${userFilterCategory}`}>
          {activeBrowseMode === 'factory' ? (
            // Factory presets
            filteredFactoryPresets.length === 0 ? (
              <div className="flex items-center justify-center h-full text-ft2-textDim font-mono text-sm uppercase">
                No presets found matching &quot;{searchQuery}&quot;
              </div>
            ) : (
              <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3">
                {filteredFactoryPresets.map((preset, index) => {
                  const synthInfo = getSynthInfo(preset.synthType || 'Synth');
                  const IconComponent = getIcon(synthInfo.icon);
                  const isSelected = selectedPresetName === preset.name;

                  return (
                    <Button variant="ghost" size="sm"
                      key={`${activeCategory}-${preset.name}-${index}`}
                      onClick={() => coarsePointer ? handleLoadPreset(preset) : handleFactoryPresetClick(preset)}
                      onDoubleClick={() => handleLoadPreset(preset)}
                      className={`
                        p-3 rounded border-2 text-left whitespace-normal flex-col min-w-0 overflow-hidden transition-all group
                        ${isSelected
                          ? 'bg-ft2-cursor text-ft2-bg border-ft2-cursor shadow-[0_0_20px_rgba(255,255,255,0.1)]'
                          : 'bg-ft2-header border-ft2-border hover:border-ft2-highlight hover:bg-ft2-bg'
                        }
                      `}
                    >
                      <div className="flex items-center gap-2 mb-1 w-full min-w-0">
                        <IconComponent size={14} className={`shrink-0 ${isSelected ? 'text-ft2-bg' : synthInfo.color}`} />
                        <span title={preset.name} className={`font-bold text-sm min-w-0 break-words line-clamp-2 ${isSelected ? 'text-ft2-bg' : 'text-ft2-text'}`}>
                          {preset.name}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-1 w-full min-w-0">
                        <span className={`text-[10px] font-mono uppercase min-w-0 truncate ${isSelected ? 'text-ft2-bg/80' : 'text-ft2-textDim'}`}>
                          {preset.synthType}
                        </span>
                        {preset.effects && preset.effects.length > 0 && (
                          <span data-ui="badge" className={`text-[9px] px-1.5 font-bold rounded shrink-0 ${isSelected ? 'bg-ft2-bg/20 text-ft2-bg' : 'bg-accent-success/20 text-accent-success'}`}>
                            {preset.effects.length} FX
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
                <span className="font-mono text-sm uppercase">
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
              <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3">
                {filteredUserPresets.map((preset) => {
                  const synthInfo = getSynthInfo(preset.synthType);
                  const IconComponent = getIcon(synthInfo.icon);
                  const isSelected = selectedUserPresetId === preset.id;

                  return (
                    <div
                      key={preset.id}
                      onClick={() => coarsePointer ? handleLoadUserPreset(preset.id, preset.config) : handleUserPresetClick(preset.id, preset.config)}
                      onDoubleClick={() => handleLoadUserPreset(preset.id, preset.config)}
                      className={`
                        p-3 rounded border-2 text-left min-w-0 overflow-hidden transition-all group cursor-pointer relative
                        ${isSelected
                          ? 'bg-accent-warning text-text-inverse border-accent-warning shadow-[0_0_20px_rgba(245,158,11,0.2)]'
                          : 'bg-ft2-header border-ft2-border hover:border-accent-warning/50 hover:bg-ft2-bg'
                        }
                      `}
                    >
                      {/* Delete button */}
                      <Button variant="default" size="sm"
                        onClick={(e) => handleDeleteUserPreset(e, preset.id)}
                        className={`absolute top-1 right-1 p-1 rounded opacity-0 group-hover:opacity-100 [@media(hover:none)]:opacity-100 transition-opacity ${
                          isSelected ? 'hover:bg-dark-bg/20 text-text-inverse/60' : 'hover:bg-accent-error/20 text-accent-error/60 hover:text-accent-error'
                        }`}
                        title="Delete preset"
                      >
                        <Trash2 size={12} />
                      </Button>

                      <div className="flex items-center gap-2 mb-1 min-w-0">
                        <IconComponent size={14} className={`shrink-0 ${isSelected ? 'text-text-inverse' : synthInfo.color}`} />
                        <span title={preset.name} className={`font-bold text-sm min-w-0 break-words line-clamp-2 ${isSelected ? 'text-text-inverse' : 'text-ft2-text'}`}>
                          {preset.name}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-1 mb-1 min-w-0">
                        <span className={`text-[10px] font-mono uppercase min-w-0 truncate ${isSelected ? 'text-text-inverse/70' : 'text-ft2-textDim'}`}>
                          {preset.synthType}
                        </span>
                        <span data-ui="badge" className={`text-[9px] px-1.5 font-bold rounded shrink-0 ${isSelected ? 'bg-dark-bg/10 text-text-inverse/70' : 'bg-accent-warning/10 text-accent-warning'}`}>
                          {preset.category}
                        </span>
                      </div>
                      {/* Tags */}
                      {preset.tags.length > 0 && (
                        <div className="flex flex-wrap gap-1 mt-1">
                          {preset.tags.slice(0, 3).map((tag) => (
                            <span
                              key={tag}
                              className={`text-[8px] px-1 rounded flex items-center gap-0.5 ${
                                isSelected ? 'bg-dark-bg/10 text-text-inverse/60' : 'bg-ft2-bg text-ft2-textDim'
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
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 px-4 py-3 pb-6 sm:pb-3 bg-ft2-header border-t-2 border-ft2-border safe-area-bottom">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4 min-w-0">
            <div className="text-ft2-textDim text-xs font-mono truncate">
              {presetCount} PRESET{presetCount !== 1 ? 'S' : ''} • {activeBrowseMode === 'factory' ? activeCategory.toUpperCase() : (userFilterCategory === 'All' ? 'ALL USER' : userFilterCategory.toUpperCase())}
              {(selectedPresetName || selectedUserPresetId) && <span className="ml-2 text-ft2-text hidden sm:inline">• DOUBLE-CLICK TO APPLY</span>}
            </div>

            {/* Jam Indicator - Hidden on mobile */}
            {selectedPreset && (
              <div className="hidden sm:flex items-center gap-2 px-2 py-1 bg-accent-warning/10 border border-accent-warning/30 rounded animate-pulse-glow">
                <Zap size={12} className="text-accent-warning fill-accent-warning" />
                <span className="text-[10px] font-black text-accent-warning uppercase tracking-widest">JAM ACTIVE</span>
              </div>
            )}
          </div>

          <div className="flex gap-2 w-full sm:w-auto">
            <Button variant="ghost" size="sm" data-ui="button"
              onClick={onClose}
              className="flex-1 sm:flex-none px-4 py-3 sm:py-2 bg-ft2-bg border border-ft2-border text-ft2-text hover:border-ft2-highlight rounded transition-colors text-xs uppercase"
            >
              Cancel
            </Button>
            <Button variant="ghost" size="sm" data-ui="button"
              onClick={() => {
                if (activeBrowseMode === 'user' && selectedUserPresetId) {
                  const preset = userPresets.find(p => p.id === selectedUserPresetId);
                  if (preset) handleLoadUserPreset(preset.id, preset.config);
                } else if (selectedPreset) {
                  handleLoadPreset(selectedPreset);
                }
              }}
              disabled={!selectedPreset}
              className="flex-1 sm:flex-none flex items-center justify-center gap-2 px-6 py-3 sm:py-2 bg-ft2-cursor text-ft2-bg font-black hover:bg-ft2-highlight rounded transition-all disabled:opacity-30 disabled:cursor-not-allowed uppercase text-xs"
            >
              <Check size={16} />
              Load Preset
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
    <div className="fixed inset-0 z-[99990] flex items-center justify-center bg-dark-bg/90">
      {innerContent}
    </div>,
    document.body
  );
};
