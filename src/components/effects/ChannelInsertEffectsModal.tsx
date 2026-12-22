/**
 * ChannelInsertEffectsModal — Add/edit/remove the effects of a mixer channel, group or send bus.
 *
 * Left column: effect chain list + add button.
 * Right column: effect parameter editor or effect browser.
 */

import { AutoFxToggle } from './AutoFxToggle';
import React, { useState, useRef, useEffect, useCallback } from 'react';
import { useMixerStore } from '@stores/useMixerStore';
import { Modal } from '@components/ui/Modal';
import { ModalHeader } from '@components/ui/ModalHeader';
import { EffectParameterEditor } from './EffectParameterEditor';
import { AVAILABLE_EFFECTS, effectDisplayName, getEffectsByGroup, type AvailableEffect } from '@constants/unifiedEffects';
import { getDefaultEffectParameters } from '@engine/InstrumentFactory';
import { CHANNEL_FX_PRESETS, getPresetsByTag, type ChannelFxPreset, type FxPreset, type FxTag } from '@constants/fxPresets';
import type { EffectConfig, AudioEffectType as EffectType } from '@typedefs/instrument';
import { MAX_INSERT_EFFECTS, type MixerChainTarget } from '@/lib/mixer/mixerRouting';
import { ChevronDown, ChevronUp, Power, X } from 'lucide-react';
import { Button } from '../ui/Button';

const NO_EFFECTS: EffectConfig[] = [];

// Preset filter tags surfaced in the channel-insert picker. The `Dub`
// family is first-class here since per-channel dub sends are one of the
// common use-cases (bass channel → no reverb; lead channel → plate).
const PRESET_FILTER_TAGS: FxTag[] = [
  'Dub', 'Dub Echo', 'Dub Reverb', 'Dub Filter', 'Dub Mod',
  'Reverb', 'Delay', 'Modulation', 'Creative', 'Space', 'Lo-Fi',
];

interface ChannelInsertEffectsModalProps {
  isOpen: boolean;
  onClose: () => void;
  target: MixerChainTarget;
}

export const ChannelInsertEffectsModal: React.FC<ChannelInsertEffectsModalProps> = ({
  isOpen,
  onClose,
  target,
}) => {
  const insertEffects = useMixerStore(s => {
    if (target.kind === 'channel') return s.channels[target.channel]?.insertEffects;
    if (target.kind === 'group') return s.groups.find(g => g.id === target.id)?.insertEffects;
    return s.sendBuses[target.bus]?.effects;
  }) ?? NO_EFFECTS;
  const title = useMixerStore(s => {
    if (target.kind === 'channel') return `Channel ${target.channel + 1} inserts`;
    if (target.kind === 'group') return `${s.groups.find(g => g.id === target.id)?.name ?? 'Group'} inserts`;
    return `${s.sendBuses[target.bus]?.name ?? 'Send'} effects`;
  });
  const addChainEffect = useMixerStore(s => s.addChainEffect);
  const removeChainEffect = useMixerStore(s => s.removeChainEffect);
  const moveChainEffect = useMixerStore(s => s.moveChainEffect);
  const updateChainEffect = useMixerStore(s => s.updateChainEffect);

  const [selectedIndex, setSelectedIndex] = useState(0);
  const [showBrowser, setShowBrowser] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showPresetMenu, setShowPresetMenu] = useState(false);
  const [presetTagFilter, setPresetTagFilter] = useState<FxTag | null>(null);
  // Close preset menu on outside click.
  const presetMenuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!showPresetMenu) return;
    const onDown = (e: MouseEvent) => {
      if (presetMenuRef.current && !presetMenuRef.current.contains(e.target as Node)) {
        setShowPresetMenu(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [showPresetMenu]);

  const effectsRef = useRef(insertEffects);
  useEffect(() => { effectsRef.current = insertEffects; }, [insertEffects]);


  useEffect(() => {
    if (selectedIndex >= insertEffects.length && insertEffects.length > 0) {
      setSelectedIndex(insertEffects.length - 1);
    }
  }, [insertEffects.length, selectedIndex]);

  const selectedEffect: EffectConfig | undefined = insertEffects[selectedIndex];

  const handleUpdateParameter = useCallback((key: string, value: number | string) => {
    const effects = effectsRef.current;
    const fx = effects[selectedIndex];
    if (!fx) return;
    updateChainEffect(target, selectedIndex, {
      parameters: { ...fx.parameters, [key]: value },
    });
  }, [target, selectedIndex, updateChainEffect]);

  const handleWetChange = useCallback((wet: number) => {
    updateChainEffect(target, selectedIndex, { wet });
  }, [target, selectedIndex, updateChainEffect]);

  const handleToggle = useCallback((index: number) => {
    const effects = effectsRef.current;
    const fx = effects[index];
    if (!fx) return;
    updateChainEffect(target, index, { enabled: !fx.enabled });
  }, [target, updateChainEffect]);

  const handleRemove = useCallback((index: number) => {
    removeChainEffect(target, index);
    if (selectedIndex >= insertEffects.length - 1) {
      setSelectedIndex(Math.max(0, insertEffects.length - 2));
    }
  }, [target, selectedIndex, insertEffects.length, removeChainEffect]);

  const handleAddEffect = useCallback((available: AvailableEffect) => {
    if (insertEffects.length >= MAX_INSERT_EFFECTS) return;
    const type = (available.type as EffectType) || 'Distortion';
    const params: Record<string, number | string> = { ...getDefaultEffectParameters(type) };
    addChainEffect(target, {
      category: available.category,
      type,
      enabled: true,
      wet: 100,
      parameters: params,
    } as EffectConfig);
    setShowBrowser(false);
    setSelectedIndex(insertEffects.length); // select the newly added effect
  }, [target, insertEffects.length, addChainEffect]);

  const handleLoadPreset = useCallback((preset: FxPreset | ChannelFxPreset) => {
    // Clear existing inserts, then apply preset (capped at the per-channel limit).
    const current = effectsRef.current;
    for (let i = current.length - 1; i >= 0; i--) {
      removeChainEffect(target, i);
    }
    const slice = preset.effects.slice(0, MAX_INSERT_EFFECTS);
    for (const fx of slice) {
      addChainEffect(target, {
        ...fx,
        id: `channel-fx-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
      } as EffectConfig);
    }
    setShowPresetMenu(false);
    setShowBrowser(false);
    setSelectedIndex(0);
  }, [target, addChainEffect, removeChainEffect]);

  // Filter preset list by tag + by the effects being available (no neural
  // models sneaking into the channel insert bus).
  const presetsForMenu = presetTagFilter
    ? getPresetsByTag(presetTagFilter)
    : CHANNEL_FX_PRESETS;

  // Filter available effects by search
  const groupedEffects = getEffectsByGroup();
  const filteredGroups: Record<string, AvailableEffect[]> = {};
  const query = searchQuery.toLowerCase();
  for (const [group, effects] of Object.entries(groupedEffects)) {
    const filtered = query
      ? effects.filter(e => e.label.toLowerCase().includes(query) || (e.type ?? '').toLowerCase().includes(query))
      : effects;
    if (filtered.length > 0) filteredGroups[group] = filtered;
  }

  if (!isOpen) return null;

  return (
    <Modal isOpen={isOpen} onClose={onClose} size="xl" closeOnEnter={false} className="rounded-lg max-h-[80vh]">
        <ModalHeader title={title} onClose={onClose}>
          <div className="flex flex-1 items-center justify-end gap-2">
            <AutoFxToggle />
            {/* Preset selector — surfaces the same FX_PRESETS that Master /
                Instrument panels use, so a "Dub Chamber" chain or a new
                MadProfessor/Dattorro preset can land on any channel in one
                click. Capped at MAX_INSERT_EFFECTS effects. */}
            <div className="relative" ref={presetMenuRef}>
              <Button variant="default" size="sm"
                onClick={() => setShowPresetMenu(v => !v)}
                className="flex items-center gap-1 px-2 py-0.5 text-[11px] font-normal rounded border border-dark-border text-text-muted hover:text-text-primary transition-colors"
                title="Load a factory preset chain here"
              >
                Presets <ChevronDown size={12} />
              </Button>
              {showPresetMenu && (
                <div className="absolute right-0 top-[120%] z-20 w-72 max-h-[60vh] overflow-y-auto bg-dark-bg border border-dark-border rounded shadow-2xl">
                  <div className="flex flex-wrap gap-1 p-2 border-b border-dark-border">
                    <Button variant="default" size="sm"
                      onClick={() => setPresetTagFilter(null)}
                      aria-pressed={presetTagFilter === null}
                      className={`px-1.5 py-0.5 text-[10px] font-normal rounded border ${
                        presetTagFilter === null
                          ? 'bg-dark-bgActive text-text-primary border-dark-borderLight'
                          : 'text-text-muted border-dark-border hover:text-text-primary'
                      }`}
                    >
                      All
                    </Button>
                    {PRESET_FILTER_TAGS.map(tag => (
                      <Button variant="default" size="sm"
                        key={tag}
                        onClick={() => setPresetTagFilter(tag)}
                        aria-pressed={presetTagFilter === tag}
                        className={`px-1.5 py-0.5 text-[10px] font-normal rounded border ${
                          presetTagFilter === tag
                            ? 'bg-dark-bgActive text-text-primary border-dark-borderLight'
                            : 'text-text-muted border-dark-border hover:text-text-primary'
                        }`}
                      >
                        {tag}
                      </Button>
                    ))}
                  </div>
                  <div className="py-1">
                    {presetsForMenu.map(preset => (
                      <Button variant="default" size="sm"
                        key={preset.name}
                        onClick={() => handleLoadPreset(preset)}
                        className="w-full text-left px-3 py-1.5 text-xs hover:bg-dark-bgSecondary transition-colors"
                        title={preset.description}
                      >
                        <div className="font-medium text-text-primary">{preset.name}</div>
                        <div className="text-[10px] text-text-muted truncate">{preset.description}</div>
                      </Button>
                    ))}
                    {presetsForMenu.length === 0 && (
                      <div className="px-3 py-4 text-center text-text-muted text-[11px]">
                        No presets with this tag.
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
            <span className="text-[10px] text-text-muted">
              {insertEffects.length}/{MAX_INSERT_EFFECTS}
            </span>
          </div>
        </ModalHeader>

        {/* Body — two columns */}
        <div className="flex" style={{ height: '60vh' }}>
          {/* Left column: effect chain + add button */}
          <div className="w-[200px] max-sm:w-[150px] shrink-0 border-r border-dark-border flex flex-col">
            <div className="flex-1 overflow-y-auto">
              {insertEffects.map((fx, i) => (
                // div, not button: it holds the enable and remove buttons, and buttons cannot nest
                <div
                  role="button"
                  tabIndex={0}
                  key={fx.id ?? `fx-${i}`}
                  onClick={() => { setSelectedIndex(i); setShowBrowser(false); }}
                  onKeyDown={(e) => {
                    if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return;
                    e.preventDefault();
                    setSelectedIndex(i);
                    setShowBrowser(false);
                  }}
                  aria-pressed={i === selectedIndex && !showBrowser}
                  className={`w-full text-left cursor-pointer px-3 py-2 border-b border-dark-border transition-colors ${
                    i === selectedIndex && !showBrowser
                      ? 'bg-accent-primary/10 text-text-primary'
                      : 'text-text-muted hover:bg-dark-bgSecondary'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <Button variant="ghost" size="sm"
                      onClick={(e) => { e.stopPropagation(); handleToggle(i); }}
                      className={`!px-1 ${fx.enabled ? 'text-accent-success' : 'text-text-muted'}`}
                      title={fx.enabled ? 'Switch off' : 'Switch on'}
                      aria-label={`${effectDisplayName(fx)} on`}
                      aria-pressed={fx.enabled}
                    >
                      <Power size={12} aria-hidden="true" />
                    </Button>
                    <span className="text-xs truncate flex-1">{effectDisplayName(fx)}</span>
                    {([[-1, 'Move up', ChevronUp], [1, 'Move down', ChevronDown]] as const).map(([step, name, Icon]) => (
                      <Button key={name} variant="ghost" size="sm"
                        onClick={(e) => { e.stopPropagation(); moveChainEffect(target, i, i + step); setSelectedIndex(i + step); }}
                        disabled={i + step < 0 || i + step >= insertEffects.length}
                        className="!px-0.5 text-text-muted hover:text-text-primary"
                        title={name} aria-label={name}
                      >
                        <Icon size={12} aria-hidden="true" />
                      </Button>
                    ))}
                    <Button variant="ghost" size="sm"
                      onClick={(e) => { e.stopPropagation(); handleRemove(i); }}
                      className="text-text-muted hover:text-accent-error text-xs"
                      title="Remove" aria-label="Remove effect"
                      style={{ opacity: i === selectedIndex && !showBrowser ? 1 : undefined }}
                    >
                      <X size={12} aria-hidden="true" />
                    </Button>
                  </div>
                  <div className="text-[10px] text-text-muted mt-0.5">
                    Wet <span className="font-mono">{Math.round(fx.wet)}%</span>
                  </div>
                </div>
              ))}
              {insertEffects.length === 0 && !showBrowser && (
                <div className="px-3 py-4 text-text-muted text-xs text-center">
                  No effects here.
                  <br />Press Add Effect to add one.
                </div>
              )}
            </div>
            {/* Add button */}
            <Button variant="default" size="sm"
              onClick={() => setShowBrowser(true)}
              aria-pressed={showBrowser}
              disabled={insertEffects.length >= MAX_INSERT_EFFECTS}
              className={`px-3 py-2 border-t border-dark-border text-xs font-normal transition-colors ${
                insertEffects.length >= MAX_INSERT_EFFECTS
                  ? 'text-text-muted/30 cursor-not-allowed'
                  : showBrowser
                    ? 'bg-accent-primary/10 text-accent-primary'
                    : 'text-text-muted hover:text-text-primary hover:bg-dark-bgSecondary'
              }`}
            >
              Add Effect ({AVAILABLE_EFFECTS.length} available)
            </Button>
          </div>

          {/* Right column: parameter editor or effect browser */}
          <div className="flex-1 min-w-0 overflow-y-auto">
            {showBrowser ? (
              <div className="p-3">
                <input
                  type="text"
                  placeholder="Search effects..."
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  className="w-full px-2 py-1 mb-3 text-xs bg-dark-bgSecondary border border-dark-border rounded text-text-primary placeholder-text-muted focus:outline-none focus:border-accent-primary"
                  autoFocus
                />
                {Object.entries(filteredGroups).map(([group, effects]) => (
                  <div key={group} className="mb-3">
                    <div className="text-[10px] text-text-secondary mb-1">
                      {group}
                    </div>
                    <div className="grid grid-cols-2 gap-1">
                      {effects.map(fx => (
                        <Button variant="default" size="sm"
                          key={fx.type}
                          onClick={() => handleAddEffect(fx)}
                          className="text-left px-2 py-1.5 text-xs font-normal rounded border border-dark-border text-text-muted hover:text-text-primary hover:bg-dark-bgSecondary transition-colors"
                          title={fx.description}
                        >
                          {fx.label}
                        </Button>
                      ))}
                    </div>
                  </div>
                ))}
                {Object.keys(filteredGroups).length === 0 && (
                  <div className="text-text-muted text-xs text-center py-4">
                    No effects matching &quot;{searchQuery}&quot;
                  </div>
                )}
              </div>
            ) : selectedEffect ? (
              <EffectParameterEditor
                effect={selectedEffect}
                onUpdateParameter={handleUpdateParameter}
                onUpdateParameters={(params) => {
                  const effects = effectsRef.current;
                  const fx = effects[selectedIndex];
                  if (!fx) return;
                  updateChainEffect(target, selectedIndex, {
                    parameters: { ...fx.parameters, ...params },
                  });
                }}
                onUpdateWet={handleWetChange}
              />
            ) : (
              <div className="flex items-center justify-center h-full text-text-muted text-sm">
                Press Add Effect to get started
              </div>
            )}
          </div>
        </div>
    </Modal>
  );
};
