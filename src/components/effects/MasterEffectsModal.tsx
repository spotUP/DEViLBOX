/**
 * MasterEffectsModal - Full-screen modal for master effects editing
 * Now supports both Tone.js and Neural effects in a single unified list
 */

import { CustomSelect } from '@components/common/CustomSelect';
import { EffectRegistry } from '@engine/registry/EffectRegistry';
import React, { useState, useCallback, useMemo, useEffect, useRef, useLayoutEffect } from 'react';
import { X, Settings, Volume2, ChevronDown, Save, Sliders, Cpu, Globe, AlertTriangle, ExternalLink } from 'lucide-react';
import { useUIStore } from '@stores/useUIStore';
import { focusPopout } from '@components/ui/PopOutWindow';
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import type { DragEndEvent } from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { EffectConfig } from '@typedefs/instrument';
import { useAudioStore } from '@stores/useAudioStore';
import { useShallow } from 'zustand/react/shallow';
import { useTrackerStore } from '@stores/useTrackerStore';
import { useChannelIsolation } from '@hooks/useChannelIsolation';
import { requestChannelRouting, usePendingChannelRouting } from '@/lib/masterFx/quantizedChannelRouting';
import { MasterFxQuantizeSwitch } from './MasterFxQuantizeSwitch';
import { MASTER_FX_PRESETS, type MasterFxPreset } from '@constants/fxPresets';
import { useClickOutside } from '@hooks/useClickOutside';
import { EffectParameterEditor } from './EffectParameterEditor';
import { sidechainKeyOptions } from './sidechainKeyOptions';
import { MasterPresetMenu } from './MasterPresetMenu';
import { matchMasterPresetName, masterPresetButtonLabel } from './masterPresetSearch';
import { EFFECT_ENCLOSURE } from './VisualEffectEditors';
import type { AvailableEffect } from '@constants/unifiedEffects';
import { EffectBrowser } from './EffectBrowser';
import { buildEffectConfigFromAvailable } from '@/lib/effects/buildEffectConfigFromAvailable';
import { MASTER_FX_TARGET, fxChainActions, useFxChainEffects, type FxChainTarget } from './fxChainTarget';

// User preset storage key
const USER_MASTER_FX_PRESETS_KEY = 'master-fx-user-presets';

interface UserMasterFxPreset {
  name: string;
  effects: EffectConfig[];
  /** The make-up gain the chain was saved with, dB (absent in presets saved before 2026-10-08: none). */
  gainCompensationDb?: number;
}

// AVAILABLE_EFFECTS now imported from unifiedEffects.ts (60 total: 23 Tone.js + 37 Neural)

export interface MasterEffectsModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** The chain this editor edits. Default: the master bus. Pass a stable object. */
  target?: FxChainTarget;
  /** Header title. Default: "Master Effects". */
  title?: string;
}

export const MasterEffectsModal: React.FC<MasterEffectsModalProps> = ({ isOpen, onClose, target = MASTER_FX_TARGET, title = 'Master Effects' }) => {
  const [showPresetMenu, setShowPresetMenu] = useState(false);
  const [showSaveDialog, setShowSaveDialog] = useState(false);
  const [presetName, setPresetName] = useState('');
  const [editingEffectId, setEditingEffectId] = useState<string | null>(null);

  const masterEffects = useFxChainEffects(target);
  const chain = useMemo(() => fxChainActions(target), [target]);
  // Channel routing, sidechain keys, beat quantize and pop-out are master-bus features.
  const isMaster = target.kind === 'master';

  const numChannels = useTrackerStore(s => s.patterns[s.currentPatternIndex]?.channels?.length ?? 16);
  const channelNames = useTrackerStore(useShallow(s =>
    s.patterns[s.currentPatternIndex]?.channels?.map((ch) => ch.name ?? '') ?? []));
  const { usable: isolationSupported, reason: isolationReason } = useChannelIsolation();
  // A channel pick waiting for its beat is shown at once; the routing follows.
  const pendingRouting = usePendingChannelRouting((s) => s.pending);

  // Picking channels by hand ends a preset's role-based targeting.
  const handleChannelSelect = useCallback((effectId: string, channels: number[] | undefined) => {
    requestChannelRouting(effectId, { selectedChannels: channels, channelRole: undefined },
      (id, routing) => chain.update(id, routing));
  }, [chain.update]);
  const handleChannelRole = useCallback((effectId: string, role: EffectConfig['channelRole']) => {
    requestChannelRouting(effectId, { selectedChannels: undefined, channelRole: role },
      (id, routing) => chain.update(id, routing));
  }, [chain.update]);

  // Derive editingEffect from store (never stale)
  const editingEffect = useMemo(
    () => masterEffects.find(e => e.id === editingEffectId) ?? null,
    [masterEffects, editingEffectId]
  );

  // Ref to track current editing effect — prevents stale closures in rapid knob callbacks
  const editingEffectRef = useRef(editingEffect);
  useLayoutEffect(() => {
    editingEffectRef.current = editingEffect;
  }, [editingEffect]);

  // Auto-select first effect when modal opens
  useEffect(() => {
    if (isOpen) {
      setEditingEffectId(masterEffects[0]?.id ?? null);
    }
  }, [isOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  // Get user presets from localStorage with validation
  const getUserPresets = useCallback((): UserMasterFxPreset[] => {
    try {
      const stored = localStorage.getItem(USER_MASTER_FX_PRESETS_KEY);
      if (!stored) return [];

      const parsed = JSON.parse(stored);
      // Validate structure: must be array of objects with name and effects
      if (!Array.isArray(parsed)) return [];

      return parsed.filter(
        (p): p is UserMasterFxPreset =>
          p !== null &&
          typeof p === 'object' &&
          typeof p.name === 'string' &&
          Array.isArray(p.effects)
      );
    } catch {
      return [];
    }
  }, []);

  // Save current settings as user preset
  const handleSavePreset = useCallback(() => {
    if (!presetName.trim()) return;

    const userPresets = getUserPresets();
    userPresets.push({
      name: presetName.trim(),
      gainCompensationDb: useAudioStore.getState().presetGainCompensationDb,
      effects: masterEffects.map(fx => ({ ...fx })),
    });
    localStorage.setItem(USER_MASTER_FX_PRESETS_KEY, JSON.stringify(userPresets));

    setPresetName('');
    setShowSaveDialog(false);
  }, [presetName, masterEffects, getUserPresets]);

  // Load a factory preset — the menu stays open so the owner can audition presets.
  const handleLoadPreset = useCallback((preset: MasterFxPreset) => {
    const effects: EffectConfig[] = preset.effects.map((fx, index) => ({
      ...fx,
      id: `master-fx-${Date.now()}-${index}`,
    }));
    chain.setAll(effects, preset.gainCompensationDb);
  }, [chain.setAll]);

  // Load user preset — the menu stays open so the owner can audition presets.
  const handleLoadUserPreset = useCallback((preset: UserMasterFxPreset) => {
    const effects: EffectConfig[] = preset.effects.map((fx, index) => ({
      ...fx,
      id: `master-fx-${Date.now()}-${index}`,
    }));
    chain.setAll(effects, preset.gainCompensationDb);
  }, [chain.setAll]);

  // Clear the whole master chain — the menu stays open so the owner can audition presets.
  const handleClearEffects = useCallback(() => {
    chain.setAll([], 0);
  }, [chain.setAll]);

  // Delete user preset
  const handleDeleteUserPreset = useCallback((name: string) => {
    const userPresets = getUserPresets().filter(p => p.name !== name);
    localStorage.setItem(USER_MASTER_FX_PRESETS_KEY, JSON.stringify(userPresets));
  }, [getUserPresets]);

  // Count neural effects for performance warning
  const neuralEffectCount = masterEffects.filter(fx => fx.category === 'neural').length;

  // Clicking an effect in the browser adds it to the chain and opens its
  // editor; the chain card's remove button takes it out again.
  const handleAddEffect = useCallback((availableEffect: AvailableEffect) => {
    // Warn before adding 4th neural effect
    if (availableEffect.category === 'neural' && neuralEffectCount >= 3) {
      const proceed = confirm(
        'Performance Warning\n\n' +
        'Adding a 4th neural effect. Multiple neural effects can cause high CPU usage and audio glitches.\n\n' +
        'Continue anyway?'
      );
      if (!proceed) return;
    }

    chain.add(buildEffectConfigFromAvailable(availableEffect));

    // Store generates its own ID — read it back
    const added = chain.read();
    setEditingEffectId(added[added.length - 1]?.id ?? null);
  }, [neuralEffectCount, chain.add]);

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;

    if (over && active.id !== over.id) {
      const oldIndex = masterEffects.findIndex((fx) => fx.id === active.id);
      const newIndex = masterEffects.findIndex((fx) => fx.id === over.id);

      if (oldIndex !== -1 && newIndex !== -1) {
        chain.reorder(oldIndex, newIndex);
      }
    }
  };

  const handleToggle = (effectId: string) => {
    const effect = masterEffects.find((fx) => fx.id === effectId);
    if (effect) {
      chain.update(effectId, { enabled: !effect.enabled });
    }
  };

  const handleWetChange = (effectId: string, wet: number) => {
    chain.update(effectId, { wet });
  };

  const handleBackdropClick = (e: React.MouseEvent) => {
    if (e.target === e.currentTarget) {
      onClose();
    }
  };

  const userPresets = getUserPresets();

  // Derive activePresetName from the current effects chain via fingerprinting
  // (shared with MasterEffectsPanel — see masterPresetSearch.ts).
  const presetMenuRef = useRef<HTMLDivElement>(null);
  const activePresetName = useMemo(
    () => matchMasterPresetName(masterEffects, MASTER_FX_PRESETS, userPresets),
    [masterEffects, userPresets]
  );
  const presetButtonLabel = masterPresetButtonLabel(masterEffects.length > 0, activePresetName);

  useClickOutside(presetMenuRef, () => setShowPresetMenu(false), {
    enabled: showPresetMenu,
    portalSelector: '[data-master-preset-toggle]',
  });


  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[99990] flex items-center justify-center bg-black/80"
      onClick={handleBackdropClick}
    >
      <div className="bg-dark-bg border border-dark-border rounded-xl shadow-2xl w-[95vw] h-[90vh] max-w-[1400px] flex flex-col overflow-hidden animate-scale-in">
        {/* Modal Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-dark-border bg-dark-bgSecondary">
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-3">
              <Settings size={20} className="text-accent-primary" />
              <h2 className="text-lg font-bold text-text-primary">{title}</h2>
              <span className="text-xs text-text-muted px-2 py-1 bg-dark-bg rounded">
                {masterEffects.length} FX
              </span>
            </div>

            {isMaster && <MasterFxQuantizeSwitch />}

            {/* Presets Dropdown */}
            <div className="relative">
              <button data-ui="button"
                data-master-preset-toggle
                onClick={() => setShowPresetMenu(!showPresetMenu)}
                className="px-4 py-2 text-sm font-medium rounded-lg bg-dark-bgTertiary text-text-primary
                         hover:bg-dark-bgHover transition-colors flex items-center gap-2 max-w-[240px]"
              >
                <span className="truncate">{`Presets: ${presetButtonLabel}`}</span> <ChevronDown size={14} className="shrink-0" />
              </button>

              {showPresetMenu && (
                <MasterPresetMenu
                  containerRef={presetMenuRef}
                  userPresets={userPresets}
                  onLoadPreset={handleLoadPreset}
                  onLoadUserPreset={handleLoadUserPreset}
                  onDeleteUserPreset={handleDeleteUserPreset}
                  onClear={handleClearEffects}
                  currentPresetName={activePresetName}
                  noFxActive={masterEffects.length === 0}
                  onRequestClose={() => setShowPresetMenu(false)}
                  className="absolute left-0 top-full mt-2 w-72 bg-dark-bgSecondary border border-dark-border rounded-lg shadow-xl z-[99990] max-h-[60vh]"
                />
              )}
            </div>

            {/* Save Preset Button */}
            <button data-ui="button"
              onClick={() => setShowSaveDialog(true)}
              className="p-2 rounded-lg text-text-muted hover:text-accent-primary hover:bg-dark-bgHover transition-colors"
              title="Save current effects as preset"
            >
              <Save size={18} />
            </button>
          </div>

          {/* Performance Warning Indicator */}
          {neuralEffectCount >= 3 && (
            <div className="flex items-center gap-2 px-3 py-1.5 bg-accent-warning/10 border border-accent-warning/30 rounded-lg">
              <AlertTriangle size={14} className="text-accent-warning" />
              <span className="text-xs text-accent-warning font-medium">
                {neuralEffectCount} neural effects - High CPU usage
              </span>
            </div>
          )}

          {/* Pop Out Button */}
          {isMaster && <button data-ui="button"
            onClick={() => {
              const already = useUIStore.getState().masterEffectsPoppedOut;
              if (already) {
                focusPopout('DEViLBOX — Master Effects');
              } else {
                onClose();
                useUIStore.getState().setMasterEffectsPoppedOut(true);
              }
            }}
            className="p-2 rounded-lg hover:bg-dark-bgHover transition-colors text-text-muted hover:text-accent-highlight"
            title="Pop out to separate window"
          >
            <ExternalLink size={20} />
          </button>}

          {/* Close Button */}
          <button data-ui="button"
            onClick={onClose}
            className="p-2 rounded-lg hover:bg-dark-bgHover transition-colors text-text-muted hover:text-text-primary"
          >
            <X size={24} />
          </button>
        </div>

        {/* Save Preset Dialog */}
        {showSaveDialog && (
          <div className="px-6 py-4 bg-dark-bgTertiary border-b border-dark-border">
            <div className="flex items-center gap-3">
              <input
                type="text"
                placeholder="Preset name..."
                value={presetName}
                onChange={(e) => setPresetName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSavePreset();
                  if (e.key === 'Escape') setShowSaveDialog(false);
                }}
                className="flex-1 px-4 py-2 text-sm bg-dark-bg border border-dark-border rounded-lg text-text-primary
                         placeholder-text-muted focus:outline-none focus:border-accent-primary"
                autoFocus
              />
              <button data-ui="button"
                onClick={handleSavePreset}
                className="px-4 py-2 text-sm font-medium rounded-lg bg-accent-primary text-text-primary hover:bg-accent-primary/80 transition-colors"
              >
                Save
              </button>
              <button data-ui="button"
                onClick={() => setShowSaveDialog(false)}
                className="px-4 py-2 text-sm font-medium rounded-lg bg-dark-bg text-text-muted hover:text-text-primary border border-dark-border hover:border-dark-borderLight transition-colors"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* Signal Flow */}
        <div className="px-6 py-3 bg-dark-bgSecondary border-b border-dark-border">
          <div className="flex items-center gap-3 text-sm font-mono text-text-muted overflow-x-auto">
            <span className="text-accent-primary font-bold whitespace-nowrap">INPUT</span>
            <span>→</span>
            {masterEffects.length > 0 ? (
              masterEffects.map((fx, idx) => (
                <React.Fragment key={fx.id}>
                  <span className={`whitespace-nowrap ${fx.enabled ? 'text-accent-success' : 'text-accent-error'}`}>
                    {fx.type}
                  </span>
                  {idx < masterEffects.length - 1 && <span>→</span>}
                </React.Fragment>
              ))
            ) : (
              <span className="italic text-text-muted">direct</span>
            )}
            <span>→</span>
            <span className="text-accent-primary font-bold whitespace-nowrap flex items-center gap-1">
              <Volume2 size={14} /> OUTPUT
            </span>
          </div>
        </div>

        {/* Main Content — 3-column layout: Chain | Editor | Browser */}
        <div className="flex-1 overflow-hidden flex">
          {/* Left: Effect Chain (30%) */}
          <div className="w-[30%] border-r border-dark-border flex flex-col">
            <div className="p-4 border-b border-dark-border bg-dark-bgSecondary">
              <h3 className="text-sm font-bold text-text-primary mb-1">Effect Chain</h3>
              <p className="text-xs text-text-muted">Drag to reorder. Click to edit.</p>
            </div>

            <div className="flex-1 overflow-y-auto scrollbar-modern p-3">
              {masterEffects.length === 0 ? (
                <div className="p-6 text-center text-text-muted text-xs border border-dashed border-dark-border rounded-lg">
                  No effects yet. Add from the browser panel.
                </div>
              ) : (
                <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
                  <SortableContext items={masterEffects.map((fx) => fx.id)} strategy={verticalListSortingStrategy}>
                    {masterEffects.map((effect) => (
                      <SortableEffectItem
                        key={effect.id}
                        effect={pendingRouting[effect.id] ? { ...effect, ...pendingRouting[effect.id] } : effect}
                        isSelected={editingEffectId === effect.id}
                        onSelect={() => setEditingEffectId(effect.id)}
                        onToggle={() => handleToggle(effect.id)}
                        onRemove={() => chain.remove(effect.id)}
                        onWetChange={(wet) => handleWetChange(effect.id, wet)}
                        onChannelSelect={(channels) => handleChannelSelect(effect.id, channels)}
                        onChannelRole={(role) => handleChannelRole(effect.id, role)}
                        onKeyChange={(source) => chain.update(effect.id, { parameters: { ...effect.parameters, sidechainSource: source } })}
                        numChannels={numChannels}
                        channelNames={channelNames}
                        isolationSupported={isolationSupported}
                        isolationReason={isolationReason}
                        showChannelRouting={isMaster}
                      />
                    ))}
                  </SortableContext>
                </DndContext>
              )}
            </div>
          </div>

          {/* Center: Effect Editor (1/2) */}
          <div className="w-1/2 border-r border-dark-border flex flex-col">
            {editingEffect ? (
              <>
                <div className="p-4 border-b border-dark-border bg-dark-bgSecondary">
                  <h3 className="text-sm font-bold text-text-primary">{editingEffect.neuralModelName || editingEffect.type} Parameters</h3>
                  <p className="text-xs text-text-muted">Adjust effect settings</p>
                </div>
                <div className="flex-1 overflow-y-auto scrollbar-modern p-4">
                  <EffectParameterEditor
                    effect={editingEffect}
                    onUpdateParameter={(key, value) => {
                      if (!editingEffectId) return;
                      const current = editingEffectRef.current;
                      if (!current) return;
                      chain.update(editingEffectId, {
                        parameters: { ...current.parameters, [key]: value }
                      });
                    }}
                    onUpdateParameters={(params) => {
                      if (!editingEffectId) return;
                      const current = editingEffectRef.current;
                      if (!current) return;
                      chain.update(editingEffectId, {
                        parameters: { ...current.parameters, ...params }
                      });
                    }}
                    onUpdateWet={(wet) => {
                      if (editingEffectId) chain.update(editingEffectId, { wet });
                    }}
                  />
                </div>
              </>
            ) : (
              <div className="flex-1 flex items-center justify-center text-text-muted">
                <div className="text-center space-y-2">
                  <Sliders size={32} className="mx-auto opacity-30" />
                  <p className="text-sm">Select an effect from the chain<br/>or click one in the browser to preview</p>
                </div>
              </div>
            )}
          </div>

          {/* Right: Effect Browser (20%) */}
          <div className="w-[20%] flex flex-col">
            <EffectBrowser onSelect={handleAddEffect} />
          </div>
        </div>
      </div>
    </div>
  );
};

// Sortable Effect Item Component
export interface SortableEffectItemProps {
  effect: EffectConfig;
  isSelected: boolean;
  onSelect: () => void;
  onToggle: () => void;
  onRemove: () => void;
  onWetChange: (wet: number) => void;
  onChannelSelect: (channels: number[] | undefined) => void;
  /** Aim the effect at a channel role ('nonDrums'), or clear it with undefined. */
  onChannelRole: (role: EffectConfig['channelRole']) => void;
  /** Sidechain-keyed effects only: the channel that triggers it, or -1 for its own input. */
  onKeyChange: (source: number) => void;
  numChannels: number;
  channelNames: string[];
  /** Whether the playing engine can take a channel out of the mix. */
  isolationSupported: boolean;
  /** Why not, shown beside the disabled channel buttons. */
  isolationReason?: string | null;
  /** Channel scope ("Apply to") and sidechain key. Master bus only; default true. */
  showChannelRouting?: boolean;
}

export function SortableEffectItem({ effect, isSelected, onSelect, onToggle, onRemove, onWetChange, onChannelSelect, onChannelRole, onKeyChange, numChannels, channelNames, isolationSupported, isolationReason = null, showChannelRouting = true }: SortableEffectItemProps) {
  const sidechainKeyed = EffectRegistry.get(effect.type)?.sidechainKeyed === true;
  const nonDrums = effect.channelRole === 'nonDrums';
  const allChannels = !nonDrums && !Array.isArray(effect.selectedChannels);
  const keySource = Math.round(Number(effect.parameters?.sidechainSource ?? -1));
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: effect.id,
  });

  // Neural effects take the look's secondary accent; the rest take its primary accent
  const enc = effect.category === 'neural'
    ? { ...EFFECT_ENCLOSURE, accent: 'var(--color-accent-secondary)' }
    : EFFECT_ENCLOSURE;

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : effect.enabled ? 1 : 0.55,
    background: enc.bg,
    border: isSelected ? `2px solid ${enc.accent}` : `2px solid ${enc.border}`,
    boxShadow: isDragging
      ? `0 8px 24px rgba(0,0,0,0.5), 0 0 0 2px ${enc.accent}`
      : isSelected
        ? `0 4px 12px rgba(0,0,0,0.4), 0 0 12px color-mix(in srgb, ${enc.accent} 13%, transparent)`
        : '0 2px 6px rgba(0,0,0,0.3), inset 0 1px 0 rgba(255,255,255,0.04)',
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className="rounded-xl p-4 mb-3 cursor-pointer transition-all select-none"
      onClick={onSelect}
    >
      <div className="flex items-center gap-3">
        {/* Drag Handle */}
        <button data-ui="button"
          {...attributes}
          {...listeners}
          className="cursor-grab active:cursor-grabbing p-1 opacity-30 hover:opacity-60 transition-opacity"
          style={{ color: enc.accent }}
          title="Drag to reorder"
          onClick={(e) => e.stopPropagation()}
        >
          <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
            <circle cx="4" cy="4" r="1.5" />
            <circle cx="4" cy="8" r="1.5" />
            <circle cx="4" cy="12" r="1.5" />
            <circle cx="10" cy="4" r="1.5" />
            <circle cx="10" cy="8" r="1.5" />
            <circle cx="10" cy="12" r="1.5" />
          </svg>
        </button>

        {/* LED indicator */}
        <div
          style={{
            width: 7,
            height: 7,
            borderRadius: '50%',
            backgroundColor: effect.enabled ? 'var(--color-success)' : `${enc.bg}`,
            boxShadow: effect.enabled
              ? '0 0 4px 1px color-mix(in srgb, var(--color-success) 50%, transparent)'
              : 'inset 0 1px 2px rgba(0,0,0,0.5)',
            transition: 'all 0.3s ease',
            flexShrink: 0,
          }}
        />

        {/* Effect Info */}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className="font-black text-sm text-text-primary tracking-wide truncate">
              {effect.neuralModelName || effect.type}
            </span>
            {effect.category === 'neural' && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider"
                style={{
                  background: `color-mix(in srgb, ${enc.accent} 8%, transparent)`,
                  border: `1px solid color-mix(in srgb, ${enc.accent} 19%, transparent)`,
                  color: `color-mix(in srgb, ${enc.accent} 80%, transparent)`,
                }}
              >
                <Cpu size={8} />
                Neural
              </span>
            )}
            {effect.category === 'wam' && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider"
                style={{
                  background: `color-mix(in srgb, ${enc.accent} 8%, transparent)`,
                  border: `1px solid color-mix(in srgb, ${enc.accent} 19%, transparent)`,
                  color: `color-mix(in srgb, ${enc.accent} 80%, transparent)`,
                }}
              >
                <Globe size={8} />
                WAM
              </span>
            )}
          </div>
          <div className="text-[11px] mt-0.5" style={{ color: `color-mix(in srgb, ${enc.accent} 50%, transparent)` }}>
            {effect.enabled ? 'Active' : 'Bypassed'} | Mix: {effect.wet}%
          </div>
        </div>

        {/* Controls */}
        <div className="flex items-center gap-1.5">
          {/* Wet/Dry slider */}
          <input
            type="range"
            min="0"
            max="100"
            value={effect.wet}
            onChange={(e) => onWetChange(Number(e.target.value))}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className="w-16 h-1 rounded-lg appearance-none cursor-pointer
                     [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-2.5 [&::-webkit-slider-thumb]:h-2.5
                     [&::-webkit-slider-thumb]:rounded-full"
            style={{
              background: `linear-gradient(90deg, color-mix(in srgb, ${enc.accent} 38%, transparent) ${effect.wet}%, rgba(255,255,255,0.08) ${effect.wet}%)`,
              // @ts-expect-error -- webkit slider thumb color via CSS variable
              '--thumb-color': enc.accent,
            }}
          />

          {/* On/Off Toggle */}
          <button data-ui="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggle();
            }}
            className="p-1.5 rounded-lg transition-colors hover:bg-dark-bgHover"
            style={{ color: effect.enabled ? 'var(--color-success)' : 'var(--color-text-muted)' }}
            title={effect.enabled ? 'Disable' : 'Enable'}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <path d="M18.36 6.64a9 9 0 1 1-12.73 0" />
              <line x1="12" y1="2" x2="12" y2="12" />
            </svg>
          </button>

          {/* Remove Button */}
          <button data-ui="button"
            onClick={(e) => {
              e.stopPropagation();
              onRemove();
            }}
            className="p-1.5 rounded-lg transition-colors hover:bg-dark-bgHover"
            style={{ color: 'color-mix(in srgb, var(--color-error) 40%, transparent)' }}
            title="Remove effect"
          >
            <X size={14} />
          </button>
        </div>
      </div>

      {/* Sidechain key: the channel that triggers the effect. It is the defining
          setting of a sidechain effect, so it sits on the card, apart from
          "Apply to" (which channels the effect processes). Both used to be
          channel pickers with nothing to tell them apart, and the one on the
          card was the wrong one (2026-09-29). */}
      {showChannelRouting && sidechainKeyed && (
        <div className="mt-2 pt-2 border-t flex items-center gap-2" style={{ borderColor: `${enc.border}` }}>
          <span
            className="text-[10px] font-semibold uppercase tracking-wider"
            style={{ color: `color-mix(in srgb, ${enc.accent} 50%, transparent)` }}
            title="The channel that triggers this effect: every hit on it ducks the channels below"
          >
            Key
          </span>
          <span className="flex-1" onClick={(e) => e.stopPropagation()}>
          <CustomSelect
            value={String(keySource)}
            onChange={(v) => onKeyChange(Number(v))}
            options={sidechainKeyOptions(numChannels, channelNames)}
            className="w-full bg-dark-bgTertiary border border-dark-borderLight rounded px-2 py-0.5 text-[10px] font-mono text-text-primary"
          />
          </span>
        </div>
      )}

      {/* Channel routing selector — only for formats with multi-output isolation */}
      {/* Only the controls stop the click: the row's empty space selects the
          card like the rest of it. The whole row used to swallow clicks, so
          the lower half of every card did nothing (2026-09-29). */}
      {showChannelRouting && (
      <div className="mt-2 pt-2 border-t" style={{ borderColor: `${enc.border}` }}>
        <div className="flex items-center gap-1.5 mb-1.5">
          <span
            className="text-[10px] font-semibold uppercase tracking-wider"
            style={{ color: `color-mix(in srgb, ${enc.accent} 50%, transparent)` }}
            title="The channels this effect processes"
          >
            Apply to
          </span>
          <button data-ui="button"
            onClick={(e) => { e.stopPropagation(); onChannelSelect(undefined); }}
            disabled={!isolationSupported}
            className={`px-1.5 py-0.5 text-[9px] font-bold rounded transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
              allChannels
                ? 'text-text-primary border'
                : 'text-text-muted hover:text-text-secondary border border-transparent'
            }`}
            style={allChannels ? { background: `color-mix(in srgb, ${enc.accent} 19%, transparent)`, borderColor: `color-mix(in srgb, ${enc.accent} 38%, transparent)` } : {}}
          >
            ALL
          </button>
          <button data-ui="button"
            onClick={(e) => { e.stopPropagation(); onChannelRole(nonDrums ? undefined : 'nonDrums'); }}
            disabled={!isolationSupported}
            className={`px-1.5 py-0.5 text-[9px] font-bold rounded transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
              nonDrums
                ? 'text-text-primary border'
                : 'text-text-muted hover:text-text-secondary border border-transparent'
            }`}
            style={nonDrums ? { background: `color-mix(in srgb, ${enc.accent} 19%, transparent)`, borderColor: `color-mix(in srgb, ${enc.accent} 38%, transparent)` } : {}}
            title="Every channel except the drums, found for each song"
          >
            NO DRUMS
          </button>
          <span className="text-[9px] ml-auto" style={{ color: `color-mix(in srgb, ${enc.accent} 38%, transparent)` }}>
            {nonDrums
              ? 'All but drums (auto)'
              : Array.isArray(effect.selectedChannels) && effect.selectedChannels.length === 0
                ? 'No channels'
                : Array.isArray(effect.selectedChannels)
                  ? `${effect.selectedChannels.length}/${numChannels} ch`
                  : 'All channels'}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          {Array.from({ length: numChannels }, (_, i) => {
            const sel = effect.selectedChannels;
            const isOn = !Array.isArray(sel) || sel.includes(i);
            return (
              <button data-ui="button"
                key={i}
                onClick={(e) => {
                  e.stopPropagation();
                  const current = new Set(sel ?? []);
                  if (current.has(i)) {
                    current.delete(i);
                    onChannelSelect(current.size > 0 ? Array.from(current).sort((a, b) => a - b) : undefined);
                  } else {
                    current.add(i);
                    onChannelSelect(Array.from(current).sort((a, b) => a - b));
                  }
                }}
                disabled={!isolationSupported}
                className="w-5 h-5 text-[9px] font-bold rounded transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                style={{
                  background: isOn && Array.isArray(sel) ? `color-mix(in srgb, ${enc.accent} 19%, transparent)` : 'rgba(255,255,255,0.04)',
                  border: isOn && Array.isArray(sel) ? `1px solid color-mix(in srgb, ${enc.accent} 38%, transparent)` : '1px solid rgba(255,255,255,0.08)',
                  color: isOn ? (Array.isArray(sel) ? `${enc.accent}` : 'rgba(255,255,255,0.5)') : 'rgba(255,255,255,0.15)',
                }}
                title={`Channel ${i + 1}`}
              >
                {i + 1}
              </button>
            );
          })}
        </div>
        {!isolationSupported && isolationReason && (
          <p className="mt-1.5 text-[9px] text-accent-warning">{isolationReason}</p>
        )}
      </div>
      )}
    </div>  );
}

