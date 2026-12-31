/**
 * PresetDropdown - Synth preset selector
 * Provides quick access to quality presets for each synth type
 */

import React, { useCallback, useState, useRef, useEffect, useMemo } from 'react';
import { ChevronDown, ChevronRight, Music, Search, Tag, X } from 'lucide-react';
import { FACTORY_PRESETS, getFactoryPresetGroupKey } from '@constants/factoryPresets';
import { byName, groupPresets, countPresets, presetGroupPath, type PresetBank, type PresetGroup } from '@lib/presets/presetGroups';
import type { FurnaceConfig, SynthType, InstrumentConfig, InstrumentPreset } from '@typedefs/instrument';
import { getSynthInfo } from '@constants/synthCategories';
import { fromPresetConfig } from '@lib/presets/presetConfig';
import { presetFurnace } from '@lib/furnace/presetFurnace';
import { useClickOutside } from '@hooks/useClickOutside';
import { usePresetStore } from '@stores/usePresetStore';
import { applyLibraryPatch, parseLibraryPatch, patchLibraryFormat } from '@lib/presetImport';
import { lastPickWins, libraryPatchBytes, listPatchLibrary, type LibraryPatch } from '@lib/presets/patchLibrary';
import { asPresetStep, wholePatchParameters } from '@lib/presets/replacePreset';
import { notify } from '@stores/useNotificationStore';

import { AnchoredPopover } from '../../ui/AnchoredPopover';
import { Button } from '../../ui/Button';
import { BottomSheet } from '@components/ui/BottomSheet';
interface PresetDropdownProps {
  synthType: SynthType;
  /**
   * For synth types that host several machines (the generic 'Buzzmachine'),
   * the loaded machine: only its presets are listed - another machine's preset
   * would swap the machine.
   */
  machineType?: string;
  /** The instrument the list is for. With it the synth's own shipped patches are listed too: loading one needs its running synth. */
  instrumentId?: number;
  currentPresetName?: string;
  onChange: (updates: Partial<InstrumentConfig>) => void;
  /** Replaces the factory and song presets, and `onChange`. */
  bank?: PresetBank;
  /** Opens the list over the page: for a header inside a panel that clips. */
  floating?: boolean;
  /** Phone: a full-width 44 px "Preset" button, and the list as a sheet with finger-high rows. */
  phone?: boolean;
}

/** A list longer than this gets a search field on a phone. */
const SEARCH_FROM = 100;

export const PresetDropdown: React.FC<PresetDropdownProps> = ({
  synthType,
  machineType,
  instrumentId,
  currentPresetName: instrumentName,
  onChange,
  bank,
  floating = false,
  phone = false,
}) => {
  const currentPresetName = bank?.current ?? instrumentName;
  const [isOpen, setIsOpen] = useState(false);
  const [placement, setPlacement] = useState<'above' | 'below'>('below');
  const [selectedName, setSelectedName] = useState<string | undefined>(currentPresetName);
  // Expanded group paths ("Factory", "Factory/Bass"); the selected preset's groups open with the list.
  const [openGroups, setOpenGroups] = useState<ReadonlySet<string>>(() => new Set());
  const dropdownRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // Sync external preset name changes
  useEffect(() => { setSelectedName(currentPresetName); }, [currentPresetName]);

  // Presets auto-harvested from loaded songs (synth voices only), merged with
  // hand-written factory presets below.
  const rippedPresets = usePresetStore(s => s.rippedPresets);

  // The synth's own patch files shipped with the page (lib/presets/patchLibrary): listed from their index, each
  // fetched when picked. Asked here, so every preset list of the synth has them.
  const libraryFormat = useMemo(() => (bank || instrumentId === undefined ? undefined : patchLibraryFormat(synthType)), [bank, instrumentId, synthType]);
  const onChangeRef = useRef(onChange);
  const shownIdRef = useRef(instrumentId);
  useEffect(() => { onChangeRef.current = onChange; shownIdRef.current = instrumentId; }, [onChange, instrumentId]);
  const [library, setLibrary] = useState<readonly LibraryPatch[]>([]);
  useEffect(() => {
    setLibrary([]);
    if (!libraryFormat?.library) return;
    let alive = true;
    listPatchLibrary(libraryFormat.library).then((list) => { if (alive) setLibrary(list); }, (err) => {
      console.error('[PresetDropdown] patch library failed:', err);
    });
    return () => { alive = false; };
  }, [libraryFormat]);
  /** The library patch behind a row of the list. */
  const libraryRows = useMemo(() => new Map(library.map((patch) =>
    [{ type: 'synth', synthType, name: patch.name, effects: [], volume: 0, pan: 0 } as InstrumentPreset['config'], patch] as const)), [library, synthType]);
  const pick = useRef(lastPickWins()).current;
  const [query, setQuery] = useState('');

  // Filter factory + ripped presets by the current synth type. Ripped presets
  // store their playable data under `config` in the same flattened shape the
  // factory presets use, so they slot straight into the list.
  const presets = useMemo(() => {
    if (bank) return bank.presets.map((p): InstrumentPreset['config'] => ({ type: 'synth', synthType, name: p.name, effects: [], volume: 0, pan: 0 }));
    const factory = FACTORY_PRESETS.filter(p => p.synthType === synthType
      && (!machineType || !p.buzzmachine || p.buzzmachine.machineType === machineType));
    // The Aggressor 3o3 shares the 303 panel and its config, so it takes the TB-303 presets too, at its own volume.
    if (synthType === 'Buzz3o3' || synthType === 'Buzz3o3DF') {
      for (const { volume: _volume, pan: _pan, ...sound } of FACTORY_PRESETS.filter(p => p.synthType === 'TB303')) {
        factory.push(sound);
      }
    }
    // Ripped presets are auto-harvested snapshots of song instruments, so the
    // same instrument re-harvested across sessions piles up near-identical
    // entries ("Speak & Spell", "Speak & Spell (song)", ...). Collapse by
    // display name: factory names win outright, and among ripped entries with
    // the same base name only the NEWEST survives.
    const factoryNames = new Set(factory.map(p => (p.name ?? '').toUpperCase()));
    const newestByName = new Map<string, (typeof rippedPresets)[number]>();
    for (const p of rippedPresets) {
      if (p.synthType !== synthType) continue;
      const base = (p.name ?? '').replace(/ \([^)]*\)$/, '').toUpperCase();
      if (factoryNames.has(base)) continue;
      const prev = newestByName.get(base);
      if (!prev || p.createdAt > prev.createdAt) newestByName.set(base, p);
    }
    const ripped = [...newestByName.values()]
      .map(p => p.config as InstrumentPreset['config']);
    return [...factory, ...ripped, ...libraryRows.keys()];
  }, [synthType, machineType, rippedPresets, bank, libraryRows]);

  const tree = useMemo(() => groupPresets(presets, bank
    ? (p) => ({ category: bank.presets.find(b => b.name === p.name)?.group })
    : (p) => {
      const patch = libraryRows.get(p);
      return patch ? { category: patch.group, subcategory: patch.subgroup } : getFactoryPresetGroupKey(p);
    }), [presets, bank, libraryRows]);

  const close = useCallback(() => setIsOpen(false), []);
  // Close dropdown when clicking outside (the floating list closes itself)
  // The phone's list is a sheet outside this element, with its own way out.
  useClickOutside(dropdownRef, () => { if (!floating && !phone) close(); });

  const toggleOpen = () => {
    if (!isOpen) {
      const button = dropdownRef.current?.getBoundingClientRect();
      setPlacement(button && button.top > window.innerHeight / 2 ? 'above' : 'below');
      const path = presetGroupPath(tree, p => p.name === selectedName) ?? [];
      setOpenGroups(new Set(path.map((_, i) => path.slice(0, i + 1).join('/'))));
    }
    setQuery('');
    setIsOpen(!isOpen);
  };

  const toggleGroup = (key: string) => setOpenGroups(prev => {
    const next = new Set(prev);
    if (!next.delete(key)) next.add(key);
    return next;
  });

  // Scroll to selected preset when dropdown opens
  useEffect(() => {
    if (isOpen && listRef.current && selectedName) {
      const el = listRef.current.querySelector('[data-selected="true"]');
      if (el) el.scrollIntoView({ block: 'center' });
    }
  }, [isOpen, selectedName]);

  // Apply preset
  const applyPreset = (preset: InstrumentPreset['config']) => {
    if (bank) {
      if (bank.onSelect(preset.name ?? '')) setSelectedName(preset.name);
      setIsOpen(false);
      return;
    }
    const patch = libraryRows.get(preset);
    if (patch && libraryFormat && instrumentId !== undefined) {
      setIsOpen(false);
      // The file goes the way of an imported one: read by the synth's format, loaded into the running synth, stored
      // in the instrument in place of the patch before and its knob turns.
      pick(
        async () => parseLibraryPatch(libraryFormat, await libraryPatchBytes(patch, libraryFormat.extensions[0]), patch.name),
        async (parsed) => {
          // The editor may show another instrument by now: the patch stays with the one it was picked for
          const shown = () => shownIdRef.current === instrumentId;
          await applyLibraryPatch(libraryFormat, parsed, { instrumentId, update: (updates) => asPresetStep(instrumentId, () => (shown() ? onChangeRef.current : onChange)(updates)) });
          if (shown()) setSelectedName(patch.name);
        },
      ).catch((err: unknown) => {
        notify.error(`${patch.name} could not be loaded: ${err instanceof Error ? err.message : String(err)}`);
      });
      return;
    }
    // A shipped patch still on its way must not come after this one
    void pick(async () => undefined, () => undefined);
    const { type: _type, synthType: _synthType, ...config } = fromPresetConfig(preset);
    void _type; void _synthType;
    setSelectedName(preset.name);
    // A Furnace preset is a whole patch: nothing of the patch before it may stay.
    if (config.furnace) config.furnace = presetFurnace(synthType, config.furnace as Partial<FurnaceConfig>);
    // A synth with shipped patches keeps the loaded one in its parameters: "Init" must not leave it there.
    if (libraryFormat && instrumentId !== undefined) config.parameters = wholePatchParameters(instrumentId, config.parameters) as typeof config.parameters;
    asPresetStep(instrumentId, () => onChange(config as Partial<InstrumentConfig>));
    setIsOpen(false);
  };

  const renderPreset = (preset: InstrumentPreset['config'], idx: number, depth: number) => {
    const isSelected = preset.name === selectedName;
    return (
      <Button variant="default" size="sm"
        key={`${preset.name}-${idx}`}
        style={{ paddingLeft: 12 + depth * 12 }}
        data-selected={isSelected}
        onClick={() => applyPreset(preset)}
        className={`w-full px-3 py-2 text-left transition-colors flex flex-col gap-0.5 ${phone ? '!items-start justify-center font-normal ' : ''}${
          isSelected
            ? 'bg-accent-primary/15 border-l-2 border-accent-primary'
            : 'hover:bg-dark-bgTertiary border-l-2 border-transparent'
        }`}
      >
        <div className="flex items-center gap-2">
          <span className={`${phone ? 'text-[13px]' : 'text-sm font-bold'} truncate ${isSelected ? 'text-accent-primary' : 'text-text-primary'}`}>
            {preset.name}
          </span>
          {preset.effects && preset.effects.length > 0 && (
            <Tag size={10} className="text-accent-success" />
          )}
        </div>
        <div className="flex items-center justify-between text-[10px]">
          {/* The phone's sheet has the synth in its title */}
          {!phone && <span className="text-text-muted uppercase font-mono">
            {preset.synthType}
          </span>}
          {/* A search result stands outside its group: it says which one it is from */}
          {phone && found !== null && libraryRows.get(preset) && <span className="text-text-muted">{libraryRows.get(preset)!.group}</span>}
          {preset.effects && preset.effects.length > 0 && (
            <span className="text-accent-success/70">+{preset.effects.length} FX</span>
          )}
        </div>
      </Button>
    );
  };

  // One collapsible header per group, its presets and subgroups indented below it.
  const renderGroup = (group: PresetGroup<InstrumentPreset['config']>, path: string, depth: number): React.ReactNode => (
    <>
      {group.items.map((preset, idx) => renderPreset(preset, idx, depth))}
      {group.groups.map(sub => {
        const key = path ? `${path}/${sub.label}` : sub.label;
        const open = openGroups.has(key);
        return (
          <React.Fragment key={key}>
            <Button variant="default" size="sm"
              onClick={() => toggleGroup(key)}
              aria-expanded={open}
              style={{ paddingLeft: 8 + depth * 12 }}
              className="w-full pr-3 py-1.5 text-left flex items-center gap-1 border-b border-dark-border bg-dark-bgTertiary hover:bg-dark-bgHover text-[10px] font-mono text-text-secondary"
            >
              {open ? <ChevronDown size={12} className="text-text-muted flex-shrink-0" /> : <ChevronRight size={12} className="text-text-muted flex-shrink-0" />}
              <span className="truncate leading-normal">{sub.label}</span>
              <span className="ml-auto text-text-muted">{countPresets(sub)}</span>
            </Button>
            {open && renderGroup(sub, key, depth + 1)}
          </React.Fragment>
        );
      })}
    </>
  );

  if (presets.length === 0) {
    if (phone) {
      return (
        <div data-phone-preset="" className="flex flex-1 min-w-0 items-center gap-1.5 h-11 px-2.5 rounded border border-dark-border text-[11px] text-text-muted">
          <span className="shrink-0">Preset</span>
          <span className="truncate">None for this synth</span>
        </div>
      );
    }
    return (
      <div data-preset-dropdown="" className="flex items-center gap-2 h-6 px-3 rounded-lg bg-dark-bgSecondary border border-dark-border opacity-50 cursor-not-allowed text-[10px]" title="No presets available for this synth type">
        <Music size={14} className="text-text-muted" />
        <span className="text-text-secondary">No Presets</span>
      </div>
    );
  }

  // Phone search: the presets with the words in their name, in one list
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const found = words.length === 0 ? null
    : presets.filter((p) => words.every((word) => (p.name ?? '').toLowerCase().includes(word))).sort(byName);

  const displayName = selectedName || `Presets (${presets.length})`;

  const list = (
    <>
      <div className="p-2 border-b border-dark-border bg-dark-bgTertiary flex items-center justify-between">
        <span className="text-[10px] font-bold text-text-muted uppercase tracking-wider">
          {getSynthInfo(synthType).name} Presets ({presets.length})
        </span>
      </div>

      <div className="max-h-80 overflow-y-auto scroll-list scrollbar-ft2" ref={listRef}>
        {renderGroup(tree, '', 0)}
      </div>
    </>
  );

  if (phone) {
    return (
      <div className="flex flex-1 min-w-0" ref={dropdownRef}>
        <Button variant="default" size="sm" data-phone-preset="" aria-haspopup="dialog" aria-expanded={isOpen}
          onClick={toggleOpen} title="Presets of this synth"
          className="h-11 flex-1 min-w-0 !justify-start gap-1.5 !px-2.5 text-[11px] font-normal"
        >
          <span className="text-text-muted shrink-0">Preset</span>
          <span className="flex-1 min-w-0 truncate text-left text-[13px] text-text-primary">{selectedName || `Choose from ${presets.length}`}</span>
          <ChevronDown size={14} className="shrink-0 text-text-muted" />
        </Button>
        <BottomSheet isOpen={isOpen} onClose={close} title={`${getSynthInfo(synthType).name} presets (${presets.length})`} snapPoints={[0.85]}>
          {presets.length > SEARCH_FROM && (
            <div className="sticky top-0 z-10 p-1 border-b border-dark-border bg-dark-bgSecondary" data-phone-preset-search="">
              <Search size={14} className="absolute left-4 top-1/2 -translate-y-1/2 text-text-muted" />
              {/* No focus on opening: the keyboard of the phone would cover the list */}
              <input type="text" placeholder="Search presets" aria-label="Search presets" value={query} onChange={(e) => setQuery(e.target.value)}
                className="w-full h-11 pl-9 pr-11 bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary text-[13px] placeholder:text-text-muted focus:outline-none focus:ring-1 focus:ring-accent-primary"
              />
              {query && (
                <Button variant="ghost" size="sm" onClick={() => setQuery('')} aria-label="Clear the search" className="absolute right-1 top-1 h-11 w-11 !p-0 justify-center">
                  <X size={14} />
                </Button>
              )}
            </div>
          )}
          <div ref={listRef} data-phone-preset-list="" className="[&_button]:min-h-[44px]">
            {found === null ? renderGroup(tree, '', 0)
              : found.length === 0 ? <p className="p-4 text-[11px] text-text-muted">No preset has "{query.trim()}" in its name.</p>
              : found.map((preset, idx) => renderPreset(preset, idx, 0))}
          </div>
        </BottomSheet>
      </div>
    );
  }

  return (
    <div data-preset-dropdown="" className="relative" ref={dropdownRef}>
      <Button variant="default" size="sm" data-ui="button"
        onClick={toggleOpen}
        className="flex items-center gap-2 h-6 py-0 px-3 rounded-lg bg-dark-bgSecondary border border-dark-border hover:border-text-muted transition-colors text-[10px] max-w-[200px]"
      >
        <Music size={14} className="text-text-muted flex-shrink-0" />
        <span className={`truncate ${selectedName ? 'text-text-primary' : 'text-text-secondary'}`}>
          {displayName}
        </span>
        <ChevronDown
          size={14}
          className={`text-text-muted transition-transform flex-shrink-0 ${isOpen ? 'rotate-180' : ''}`}
        />
      </Button>

      {floating ? (
        <AnchoredPopover open={isOpen} onClose={close} anchorRef={dropdownRef} placement={placement}
          className="w-64 bg-dark-bgSecondary border border-dark-border rounded-lg shadow-xl overflow-hidden">
          {list}
        </AnchoredPopover>
      ) : isOpen && (
        <div className="absolute top-full right-0 mt-1 w-64 bg-dark-bgSecondary border border-dark-border rounded-lg shadow-xl z-[99990] overflow-hidden">
          {list}
        </div>
      )}
    </div>
  );
};