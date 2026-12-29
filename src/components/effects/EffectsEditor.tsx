/**
 * EffectsEditor - the one effects view. "Applies to" at the top picks the
 * chain: the master bus, a mixer channel, a group, a send bus or an
 * instrument. Below it on a desktop three columns, all always there: the
 * chain, the chosen effect's editor, and the effect browser at the right.
 * A tablet has no room for the third: "Add effect" puts the browser in the
 * editor's place. A phone is a full page with one effect at a time.
 *
 * Every edit is written to the owning store at once (fxChainTarget.ts), so
 * switching the target loses nothing and rebuilds nothing in the engine.
 */

import { effectDisplayName } from '@constants/unifiedEffects';
import { Modal } from '@components/ui/Modal';
import { ModalHeader } from '@components/ui/ModalHeader';
import React, { useState, useCallback, useMemo, useEffect, useRef, useLayoutEffect } from 'react';
import { ArrowDown, ArrowLeft, ArrowUp, ChevronDown, ChevronLeft, ChevronRight, Copy, ExternalLink, MoreHorizontal, Plus, Save, Sliders, AlertTriangle, Trash2, X } from 'lucide-react';
import { isPanelPoppedOut, setPanelPoppedOut } from '@stores/useDockLayoutStore';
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
import { SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy } from '@dnd-kit/sortable';
import type { EffectConfig } from '@typedefs/instrument';
import { useAudioStore } from '@stores/useAudioStore';
import { useMixerStore } from '@stores/useMixerStore';
import { useShallow } from 'zustand/react/shallow';
import { useTrackerStore } from '@stores/useTrackerStore';
import { notify } from '@stores/useNotificationStore';
import { useChannelButtonLabels } from '@/hooks/dub/useChannelButtonLabels';
import { useChannelIsolation } from '@hooks/useChannelIsolation';
import { useBreakpoint } from '@hooks/useBreakpoint';
import { requestChannelRouting, usePendingChannelRouting } from '@/lib/masterFx/quantizedChannelRouting';
import { AutoFxToggle } from './AutoFxToggle';
import { MasterFxQuantizeSwitch } from './MasterFxQuantizeSwitch';
import { MasterFxSwitch } from './MasterFxSwitch';
import { MASTER_FX_PRESETS, type MasterFxPreset } from '@constants/fxPresets';
import { useClickOutside } from '@hooks/useClickOutside';
import { EffectParameterEditor } from './EffectParameterEditor';
import { MasterPresetMenu } from './MasterPresetMenu';
import { useMasterFxUserPresetStore, type UserMasterFxPreset } from '@stores/useMasterFxUserPresetStore';
import { matchMasterPresetName, masterPresetButtonLabel } from './masterPresetSearch';
import type { AvailableEffect } from '@constants/unifiedEffects';
import { EffectBrowser } from './EffectBrowser';
import { buildEffectConfigFromAvailable } from '@/lib/effects/buildEffectConfigFromAvailable';
import {
  MASTER_FX_TARGET, copyEffectsToTarget, fxChainActions, fxChainLimit, fxTargetExists, fxTargetKey, fxTargetLabel,
  useFxChainEffects, useFxTargetMemory, useFxTargetSections,
  type FxChainTarget, type FxTargetEntry,
} from './fxChainTarget';
import { FxTargetList } from './FxTargetList';
import { SortableEffectItem } from './EffectChainCard';
import { Button } from '../ui/Button';
import { AddSweepButton } from '@components/automation/AddSweepButton';
import { BottomSheet } from '@components/ui/BottomSheet';
import { Toggle } from '@components/controls/Toggle';
import { Knob } from '@components/controls/Knob';
import { EffectPresetSelector } from './editors/EffectPresetSelector';
import { EffectPageBareContext } from './effectPageChrome';
import { PhoneEffectRouting } from './PhoneEffectRouting';
import { effectRouteLine } from './effectRouteText';

export interface EffectsEditorProps {
  isOpen: boolean;
  onClose: () => void;
  /** The chain the editor opens on. Default: the master bus. A new value moves the editor there. */
  target?: FxChainTarget;
}

/** What the list in the overlay is for: the chain to show, or the chain to copy to. */
type ListUse = { use: 'target' } | { use: 'copy'; effects: readonly EffectConfig[]; what: string };

const SEND_LETTER = (bus: number): string => String.fromCharCode(65 + bus);

/** "1, 2 and 5" */
function channelList(channels: readonly number[]): string {
  const n = channels.map((c) => String(c + 1));
  return n.length <= 1 ? n.join('') : `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}`;
}

/** One plain sentence on what the chain processes, for the kind of target shown. */
function useTargetSentence(target: FxChainTarget, numChannels: number): string {
  const feeders = useMixerStore(useShallow((s) => {
    if (target.kind !== 'group' && target.kind !== 'send') return [] as number[];
    const out: number[] = [];
    s.channels.slice(0, numChannels).forEach((c, ch) => {
      if (target.kind === 'group' ? c.outputGroup === target.id : (c.sendLevels[target.bus] ?? 0) > 0) out.push(ch);
    });
    return out;
  }));
  switch (target.kind) {
    case 'master': return 'The whole mix passes through these, top to bottom.';
    case 'channel': return `Only channel ${target.channel + 1} passes through these, before its fader and sends.`;
    case 'instrument': return 'Every note of this instrument passes through these, on any channel.';
    case 'group':
      return feeders.length > 0
        ? `${feeders.length === 1 ? 'Channel' : 'Channels'} ${channelList(feeders)} play into this group.`
        : 'No channel plays into this group yet. Pick it as a channel\'s output in the mixer.';
    case 'send':
      return feeders.length > 0
        ? `Fed by send ${SEND_LETTER(target.bus)} of ${feeders.length === 1 ? 'channel' : 'channels'} ${channelList(feeders)}. The return level is in the mixer.`
        : `Nothing is sent here yet. Raise send ${SEND_LETTER(target.bus)} on a channel in the mixer to hear this chain.`;
  }
}

export const EffectsEditor: React.FC<EffectsEditorProps> = ({ isOpen, onClose, target: openedOn = MASTER_FX_TARGET }) => {
  const [showPresetMenu, setShowPresetMenu] = useState(false);
  const [showSaveDialog, setShowSaveDialog] = useState(false);
  const [presetName, setPresetName] = useState('');
  const [editingEffectId, setEditingEffectId] = useState<string | null>(null);
  /** Tablet and phone: the effect browser takes the editor's place while an effect is being added. */
  const [addingPressed, setAdding] = useState(false);
  const [list, setList] = useState<ListUse | null>(null);
  /** Phone: the chain, or one effect. */
  const [phoneShowsEffect, setPhoneShowsEffect] = useState(false);
  /** Phone: the rows show move and remove in place of the switch. */
  const [reorder, setReorder] = useState(false);
  /** Phone: the sheet that is open over the page. */
  const [phoneSheet, setPhoneSheet] = useState<'presets' | 'more' | 'effect' | null>(null);

  // The chain shown. It starts where the editor was opened and follows the choice at the top.
  const [chosen, setChosen] = useState<FxChainTarget>(openedOn);
  const openedKey = fxTargetKey(openedOn);
  useEffect(() => { setChosen(openedOn); }, [openedKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const sections = useFxTargetSections();
  // A group that was removed or an instrument of another song: fall back to the master, never to a dead chain.
  const target = useMemo(
    () => (fxTargetExists(chosen) ? chosen : MASTER_FX_TARGET),
    // sections changes whenever a chain comes or goes
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [chosen, sections],
  );
  const targetKey = fxTargetKey(target);
  const entries = useMemo(() => sections.flatMap((s) => s.entries), [sections]);
  const entry: FxTargetEntry = entries.find((e) => e.key === targetKey)
    ?? { target, key: targetKey, tag: '', name: '', count: 0 };
  const label = fxTargetLabel(entry);
  const siblings = useMemo(() => entries.filter((e) => e.target.kind === target.kind), [entries, target.kind]);
  const siblingIndex = siblings.findIndex((e) => e.key === targetKey);

  const recent = useFxTargetMemory((s) => s.recent);
  useEffect(() => { if (isOpen) useFxTargetMemory.getState().note(target); }, [isOpen, targetKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const effects = useFxChainEffects(target);
  const chain = useMemo(() => fxChainActions(target), [targetKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const isMaster = target.kind === 'master';
  // The Master FX quick switch empties the built chain (MasterEffectsChain): say so
  // here, or the dialog shows a chain that reads as on while nothing of it is heard.
  const masterOff = useAudioStore((s) => s.masterEffectsBypassed) && isMaster;
  const limit = fxChainLimit(target);
  const full = limit !== null && effects.length >= limit;

  const { isPhone, isCoarsePointer, isDesktop } = useBreakpoint();
  /** Desktop: the browser is a column of its own, always there; a phone is never a three-column layout. */
  const browserColumn = isDesktop && !isPhone;
  const adding = addingPressed && !browserColumn;
  const fullText = full ? `${label} is full. Remove an effect to add another.` : undefined;
  const touch = isCoarsePointer;

  const numChannels = useTrackerStore(s => s.patterns[s.currentPatternIndex]?.channels?.length ?? 16);
  const channelNames = useTrackerStore(useShallow(s =>
    s.patterns[s.currentPatternIndex]?.channels?.map((ch) => ch.name ?? '') ?? []));
  const channelLabels = useChannelButtonLabels(numChannels);
  const { usable: isolationSupported, reason: isolationReason } = useChannelIsolation();
  // A channel pick waiting for its beat is shown at once; the routing follows.
  const pendingRouting = usePendingChannelRouting((s) => s.pending);
  const sentence = useTargetSentence(target, numChannels);

  // Picking channels by hand ends a preset's role-based targeting.
  const handleChannelSelect = useCallback((effectId: string, channels: number[] | undefined) => {
    requestChannelRouting(effectId, { selectedChannels: channels, channelRole: undefined },
      (id, routing) => chain.update(id, routing));
  }, [chain]);
  const handleChannelRole = useCallback((effectId: string, role: EffectConfig['channelRole']) => {
    requestChannelRouting(effectId, { selectedChannels: undefined, channelRole: role },
      (id, routing) => chain.update(id, routing));
  }, [chain]);

  // Derive editingEffect from store (never stale)
  const editingEffect = useMemo(
    () => effects.find(e => e.id === editingEffectId) ?? null,
    [effects, editingEffectId]
  );

  // Ref to track current editing effect — prevents stale closures in rapid knob callbacks
  const editingEffectRef = useRef(editingEffect);
  useLayoutEffect(() => {
    editingEffectRef.current = editingEffect;
  }, [editingEffect]);

  // The first effect of the chain is chosen when the editor opens and when the target changes.
  useEffect(() => {
    if (!isOpen) return;
    setEditingEffectId(chain.read()[0]?.id ?? null);
    setAdding(false);
    setPhoneShowsEffect(false);
    setReorder(false);
    setPhoneSheet(null);
  }, [isOpen, chain]);

  const pickTarget = useCallback((t: FxChainTarget) => {
    setChosen(t);
    setList(null);
    setShowPresetMenu(false);
  }, []);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  const userPresets = useMasterFxUserPresetStore((s) => s.presets);
  const savePreset = useMasterFxUserPresetStore((s) => s.savePreset);
  const handleDeleteUserPreset = useMasterFxUserPresetStore((s) => s.deletePreset);

  // Save current settings as user preset. The gain compensation belongs to the master bus.
  const handleSavePreset = useCallback(() => {
    if (!presetName.trim()) return;
    savePreset(presetName, effects, isMaster ? useAudioStore.getState().presetGainCompensationDb : 0);
    setPresetName('');
    setShowSaveDialog(false);
  }, [presetName, effects, savePreset, isMaster]);

  // Load a preset — the menu stays open so the owner can audition presets.
  const loadPreset = useCallback((preset: MasterFxPreset | UserMasterFxPreset) => {
    const next: EffectConfig[] = preset.effects.map((fx, index) => ({
      ...fx,
      id: `master-fx-${Date.now()}-${index}`,
    }));
    chain.setAll(next, preset.gainCompensationDb);
    if (limit !== null && next.length > limit) {
      notify.warning(`${label} takes ${limit} effects: the first ${limit} of ${next.length} in "${preset.name}" were loaded`);
    }
    setEditingEffectId(chain.read()[0]?.id ?? null);
    setAdding(false);
  }, [chain, limit, label]);

  // Clear the whole chain — the menu stays open so the owner can audition presets.
  const handleClearEffects = useCallback(() => {
    chain.setAll([], 0);
  }, [chain]);

  // Count neural effects for performance warning
  const neuralEffectCount = effects.filter(fx => fx.category === 'neural').length;

  // Picking an effect in the browser adds it to the chain and opens its
  // editor; the chain card's remove button takes it out again. The desktop
  // browser column stays as it is: search text and category are its own state.
  const handleAddEffect = useCallback((availableEffect: AvailableEffect) => {
    if (limit !== null && chain.read().length >= limit) return;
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
    setAdding(false);
    setPhoneShowsEffect(true);
  }, [neuralEffectCount, chain, limit]);

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;

    if (over && active.id !== over.id) {
      const oldIndex = effects.findIndex((fx) => fx.id === active.id);
      const newIndex = effects.findIndex((fx) => fx.id === over.id);

      if (oldIndex !== -1 && newIndex !== -1) {
        chain.reorder(oldIndex, newIndex);
      }
    }
  };

  const handleToggle = (effectId: string) => {
    const effect = effects.find((fx) => fx.id === effectId);
    if (effect) {
      chain.update(effectId, { enabled: !effect.enabled });
    }
  };

  const handleCopy = (to: FxChainTarget) => {
    if (list?.use !== 'copy') return;
    const toLabel = fxTargetLabel(entries.find((e) => e.key === fxTargetKey(to)) ?? { target: to, tag: '', name: '' });
    const arrived = copyEffectsToTarget(list.effects, to);
    const wanted = list.effects.length;
    if (arrived === wanted) notify.success(`Copied ${list.what} to ${toLabel}`);
    else notify.warning(`${toLabel} is full: ${arrived} of ${wanted} ${wanted === 1 ? 'effect' : 'effects'} copied`);
    setList(null);
  };

  // Derive activePresetName from the current effects chain via fingerprinting
  // (shared with MasterEffectsPanel — see masterPresetSearch.ts).
  const presetMenuRef = useRef<HTMLDivElement>(null);
  const activePresetName = useMemo(
    () => matchMasterPresetName(effects, MASTER_FX_PRESETS, userPresets),
    [effects, userPresets]
  );
  const presetButtonLabel = masterPresetButtonLabel(effects.length > 0, activePresetName);

  useClickOutside(presetMenuRef, () => setShowPresetMenu(false), {
    enabled: showPresetMenu,
    portalSelector: '[data-master-preset-toggle]',
  });
  const listRef = useRef<HTMLDivElement>(null);
  useClickOutside(listRef, () => setList(null), { enabled: list !== null, portalSelector: '[data-fx-target-toggle]' });

  if (!isOpen) return null;

  const hit = touch ? 'min-w-[44px] min-h-[44px]' : '';
  const countText = limit === null ? `${effects.length}` : `${effects.length}/${limit}`;

  const step = (by: number) => {
    const next = siblings[siblingIndex + by];
    if (next) pickTarget(next.target);
  };

  // ── Pieces ────────────────────────────────────────────────────────────────

  const appliesTo = (
    <div className="flex items-center gap-1 min-w-0">
      <span className="text-[11px] text-text-secondary whitespace-nowrap mr-1">Applies to</span>
      {siblings.length > 1 && (
        <Button variant="ghost" size="sm" className={`!px-1 ${hit}`} disabled={siblingIndex <= 0} onClick={() => step(-1)}
          title={siblings[siblingIndex - 1] ? fxTargetLabel(siblings[siblingIndex - 1]) : undefined} aria-label="The chain before">
          <ChevronLeft size={14} />
        </Button>
      )}
      <Button variant="default" size="sm"
        data-fx-target-toggle
        aria-haspopup="listbox"
        aria-expanded={list?.use === 'target'}
        onClick={() => setList(list?.use === 'target' ? null : { use: 'target' })}
        title="Choose the chain to edit: master, a channel, a group, a send or an instrument"
        className={`min-w-0 max-w-[280px] ${touch ? 'min-h-[44px] flex-1 justify-between' : ''}`}
      >
        <span className="truncate font-medium text-text-primary">{label}</span>
        <ChevronDown size={12} className="shrink-0" />
      </Button>
      {siblings.length > 1 && (
        <Button variant="ghost" size="sm" className={`!px-1 ${hit}`} disabled={siblingIndex < 0 || siblingIndex >= siblings.length - 1} onClick={() => step(1)}
          title={siblings[siblingIndex + 1] ? fxTargetLabel(siblings[siblingIndex + 1]) : undefined} aria-label="The chain after">
          <ChevronRight size={14} />
        </Button>
      )}
    </div>
  );

  const tools = (
    <>
      {isMaster && <MasterFxQuantizeSwitch />}
      {(isMaster || target.kind === 'channel') && <AutoFxToggle />}

      {/* Presets Dropdown */}
      <div className="relative min-w-0">
        <Button variant="default" size="sm"
          data-master-preset-toggle
          onClick={() => setShowPresetMenu(!showPresetMenu)}
          className={`flex items-center gap-2 max-w-[240px] ${touch ? 'min-h-[44px]' : ''}`}
        >
          <span className="truncate">{`Presets: ${presetButtonLabel}`}</span> <ChevronDown size={12} className="shrink-0" />
        </Button>

        {showPresetMenu && (
          <MasterPresetMenu
            containerRef={presetMenuRef}
            userPresets={userPresets}
            onLoadPreset={loadPreset}
            onLoadUserPreset={loadPreset}
            onDeleteUserPreset={handleDeleteUserPreset}
            onClear={handleClearEffects}
            currentPresetName={activePresetName}
            noFxActive={effects.length === 0}
            onRequestClose={() => setShowPresetMenu(false)}
            className="absolute left-0 top-full mt-2 w-72 max-w-[calc(100vw-24px)] bg-dark-bgSecondary border border-dark-border rounded-lg shadow-xl z-[99990] max-h-[60vh]"
          />
        )}
      </div>

      {/* Save Preset Button */}
      <Button variant="ghost" size="sm"
        onClick={() => setShowSaveDialog(true)}
        className={hit}
        title="Save these effects as a preset"
        aria-label="Save these effects as a preset"
      >
        <Save size={14} />
      </Button>
    </>
  );

  const popOut = isMaster && !isPhone && (
    <Button variant="ghost" size="sm" className={hit}
      onClick={() => {
        if (isPanelPoppedOut('master-effects')) {
          focusPopout('DEViLBOX — Master Effects');
        } else {
          onClose();
          setPanelPoppedOut('master-effects', true, { w: 1000, h: 800 });
        }
      }}
      title="Open the master effects in a window of their own"
      aria-label="Open in a window of its own"
    >
      <ExternalLink size={14} />
    </Button>
  );

  const masterOffNotice = masterOff && (
    <div role="status" data-testid="fx-master-off-notice"
      className="shrink-0 flex items-center gap-2 px-3 py-2 bg-dark-bgTertiary border-b border-dark-border">
      <AlertTriangle size={14} className="shrink-0 text-accent-warning" />
      <span className="flex-1 min-w-0 text-[11px] text-text-primary">
        Master effects are switched off. Nothing in this chain is heard, and no lamp or visualizer runs, until they are switched on.
      </span>
      <MasterFxSwitch onEmptyChain={() => {}} />
    </div>
  );

  const targetNotes = (
    <>
      <p className="text-[11px] text-text-muted" data-testid="fx-target-sentence">{sentence}</p>
      {target.kind === 'channel' && !isolationSupported && (
        <p className="text-[11px] text-accent-warning">
          {isolationReason ?? 'The engine playing this song cannot take one channel out of the mix, so channel effects are not heard.'}
        </p>
      )}
      {limit !== null && effects.length > limit && (
        <p className="text-[11px] text-text-muted">This chain came with more than {limit} effects and keeps them all. Nothing can be added until it holds fewer than {limit}.</p>
      )}
    </>
  );

  const chainList = effects.length === 0 ? (
    <div className="p-6 text-center text-text-muted text-[11px] border border-dashed border-dark-border rounded-lg">
      No effects on {label} yet. {browserColumn ? 'Add in the effect browser at the right puts the first one here.' : 'Add effect puts the first one here.'}
    </div>
  ) : (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
      <SortableContext items={effects.map((fx) => fx.id)} strategy={verticalListSortingStrategy}>
        {effects.map((effect) => (
          <SortableEffectItem
            key={effect.id}
            effect={pendingRouting[effect.id] ? { ...effect, ...pendingRouting[effect.id] } : effect}
            isSelected={!adding && editingEffectId === effect.id && !isPhone}
            onSelect={() => { setEditingEffectId(effect.id); setAdding(false); setPhoneShowsEffect(true); }}
            onToggle={() => handleToggle(effect.id)}
            onRemove={() => chain.remove(effect.id)}
            onWetChange={(wet) => chain.update(effect.id, { wet })}
            onChannelSelect={(channels) => handleChannelSelect(effect.id, channels)}
            onChannelRole={(role) => handleChannelRole(effect.id, role)}
            onKeyChange={(source) => chain.update(effect.id, { parameters: { ...effect.parameters, sidechainSource: source } })}
            numChannels={numChannels}
            channelNames={channelNames}
            channelLabels={channelLabels}
            isolationSupported={isolationSupported}
            isolationReason={isolationReason}
            showChannelRouting={isMaster}
            chainOff={masterOff}
            touch={touch}
            routingCollapsible
          />
        ))}
      </SortableContext>
    </DndContext>
  );

  const chainHead = (
    <div className="shrink-0 px-3 py-2 border-b border-dark-border bg-dark-bgSecondary flex items-center gap-2">
      <h3 className="text-[11px] font-medium text-text-primary">Chain</h3>
      <span className="text-[11px] font-mono text-text-muted" title={limit === null ? 'Effects in this chain' : `Effects in this chain, of ${limit} at most`} data-testid="fx-chain-count">{countText}</span>
      <span className="flex-1" />
      <Button variant="ghost" size="sm" className={hit}
        disabled={effects.length === 0}
        data-fx-target-toggle
        onClick={() => setList({ use: 'copy', effects, what: effects.length === 1 ? effectDisplayName(effects[0]) : `${effects.length} effects` })}
        title="Copy every effect of this chain to the end of another chain"
      >
        <Copy size={12} /> Copy chain
      </Button>
    </div>
  );

  const fullNote = full && limit !== null && effects.length === limit && (
    <p className="text-[10px] text-text-muted text-center">Full: a mixer chain holds {limit} effects. Remove one to add another.</p>
  );
  // Desktop adds from the browser column alone (one entry point per action); only the note for a full chain stays.
  // Elsewhere "Add effect" sits above the chain, outside its scroller: at the bottom it was off screen
  // in a short window (owner 2026-12-29: "i didnt see it").
  const addButton = browserColumn ? fullNote && (
    <div className="shrink-0 p-2 border-b border-dark-border bg-dark-bgSecondary">{fullNote}</div>
  ) : (
    <div className="shrink-0 p-2 border-b border-dark-border bg-dark-bgSecondary space-y-1">
      <Button variant={adding ? 'default' : 'primary'} size="sm" fullWidth
        className={touch ? 'min-h-[44px]' : ''}
        disabled={full}
        aria-pressed={adding}
        onClick={() => setAdding(!adding)}
      >
        <Plus size={12} /> Add effect
      </Button>
      {fullNote}
    </div>
  );

  const updateEditing = (updates: (current: EffectConfig) => Partial<EffectConfig>) => {
    const current = editingEffectRef.current;
    if (!editingEffectId || !current) return;
    chain.update(editingEffectId, updates(current));
  };

  const editor = editingEffect && (
    <EffectParameterEditor
      effect={editingEffect}
      onUpdateParameter={(key, value) => updateEditing((c) => ({ parameters: { ...c.parameters, [key]: value } }))}
      onUpdateParameters={(params) => updateEditing((c) => ({ parameters: { ...c.parameters, ...params } }))}
      onUpdateWet={(wet) => updateEditing(() => ({ wet }))}
      chainOff={masterOff}
    />
  );

  const copyEffectButton = editingEffect && (
    <Button variant="ghost" size="sm" className={hit}
      data-fx-target-toggle
      onClick={() => setList({ use: 'copy', effects: [editingEffect], what: effectDisplayName(editingEffect) })}
      title="Copy this effect, with its settings, to the end of another chain"
    >
      <Copy size={12} /> Copy to
    </Button>
  );

  const saveDialog = showSaveDialog && (
    <div className="shrink-0 px-3 py-2 bg-dark-bgTertiary border-b border-dark-border">
      <div className="flex items-center gap-2">
        <input
          type="text"
          placeholder="Preset name"
          aria-label="Preset name"
          value={presetName}
          onChange={(e) => setPresetName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') handleSavePreset();
            if (e.key === 'Escape') setShowSaveDialog(false);
          }}
          className={`flex-1 min-w-0 px-2 ${touch ? 'h-11' : 'h-7'} bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary text-[11px] placeholder:text-text-muted focus:outline-none focus:ring-1 focus:ring-accent-primary`}
          autoFocus
        />
        <Button variant="primary" size="sm" className={hit} onClick={handleSavePreset}>Save</Button>
        <Button variant="default" size="sm" className={hit} onClick={() => setShowSaveDialog(false)}>Cancel</Button>
      </div>
    </div>
  );

  const neuralWarning = neuralEffectCount >= 3 && (
    <div className="flex items-center gap-2 px-2 py-1 bg-accent-warning/10 border border-accent-warning/30 rounded">
      <AlertTriangle size={12} className="text-accent-warning" />
      <span className="text-[11px] text-accent-warning">
        <span className="font-mono">{neuralEffectCount}</span> neural effects: high processor load
      </span>
    </div>
  );

  // The list of chains, over the page: a full page on a phone, a panel under the bar elsewhere.
  const listOverlay = list && (
    <div
      ref={listRef}
      className={isPhone
        ? 'absolute inset-0 z-30 bg-dark-bg flex flex-col'
        : 'absolute left-3 top-full mt-1 z-30 w-[400px] h-[min(64vh,560px)] bg-dark-bg border border-dark-borderLight rounded-lg shadow-xl overflow-hidden flex flex-col'}
    >
      <FxTargetList
        sections={sections}
        current={target}
        recent={recent}
        touch={touch}
        heading={list.use === 'copy' ? `Copy ${list.what} to` : undefined}
        hideCurrent={list.use === 'copy'}
        onPick={list.use === 'copy' ? handleCopy : pickTarget}
        onClose={() => setList(null)}
      />
    </div>
  );

  // ── Phone: a full page; the chain as a list, then one effect at a time ────
  // Owner 2026-12-29: "master effects page is not useable on phone fable needs to design a phone view", then of the
  // two drawn: "A:list is my pick". Target and main switch on top, a row per effect, Add and Reorder at the thumb.
  if (isPhone) {
    const showEffect = phoneShowsEffect && !!editingEffect && !adding;
    const index = editingEffect ? effects.findIndex((fx) => fx.id === editingEffect.id) : -1;
    const icon = 'h-11 w-11 !p-0 justify-center shrink-0';
    const bar = 'shrink-0 flex items-center gap-1 p-1 border-b border-dark-border bg-dark-bgSecondary';
    const sheetRow = 'w-full min-h-[44px] !justify-start gap-3 px-3 text-[13px] font-normal';
    const routing = (fx: EffectConfig) => (pendingRouting[fx.id] ? { ...fx, ...pendingRouting[fx.id] } : fx);
    const closeSheet = () => setPhoneSheet(null);

    const chainPage = (
      <>
        <div className={bar}>
          <Button variant="default" size="sm"
            data-fx-target-toggle
            aria-haspopup="listbox"
            aria-expanded={list?.use === 'target'}
            onClick={() => setList(list?.use === 'target' ? null : { use: 'target' })}
            title="Choose the chain to edit: master, a channel, a group, a send or an instrument"
            className="h-11 flex-1 min-w-0 !justify-start gap-1.5 !px-2.5"
          >
            <span className="text-[11px] text-text-muted shrink-0">Applies to</span>
            <span className="flex-1 min-w-0 truncate text-left text-[13px] text-text-primary" data-testid="fx-phone-target">{label}</span>
            <span className="font-mono text-[11px] text-text-muted shrink-0" data-testid="fx-chain-count"
              title={limit === null ? 'Effects in this chain' : `Effects in this chain, of ${limit} at most`}>{countText}</span>
            <ChevronDown size={14} className="shrink-0 text-text-muted" />
          </Button>
          <Button variant="ghost" size="sm" onClick={onClose} aria-label="Close" title="Close" className={icon}><X size={20} /></Button>
        </div>

        {masterOff && (
          <div role="status" data-testid="fx-master-off-notice" className="shrink-0 flex items-center gap-2 pl-3 pr-1 py-1 bg-accent-warning/10 border-b border-accent-warning/40">
            <span className="flex-1 min-w-0 text-[11px] text-text-primary">Master effects are off. Nothing below is heard.</span>
            <Button variant="primary" size="sm" className="h-11 px-3 shrink-0" onClick={() => useAudioStore.getState().setMasterEffectsBypassed(false)}>Switch on</Button>
          </div>
        )}

        <div className={bar}>
          {isMaster && (
            <span className="flex items-center gap-1 pl-1 shrink-0 text-[11px] text-text-secondary">
              <MasterFxSwitch onEmptyChain={() => setAdding(true)} />
              <span className="w-5">{masterOff ? 'Off' : 'On'}</span>
            </span>
          )}
          <Button variant="default" size="sm"
            data-master-preset-toggle
            aria-haspopup="dialog"
            aria-expanded={phoneSheet === 'presets'}
            onClick={() => setPhoneSheet('presets')}
            title="Presets for the whole chain"
            className="h-11 flex-1 min-w-0 !justify-start gap-1.5 !px-2.5 text-[11px] font-normal"
          >
            <span className="text-text-muted shrink-0">Preset</span>
            <span className="flex-1 min-w-0 truncate text-left">{presetButtonLabel}</span>
            <ChevronDown size={14} className="shrink-0 text-text-muted" />
          </Button>
          <Button variant="ghost" size="sm" aria-haspopup="dialog" aria-expanded={phoneSheet === 'more'} onClick={() => setPhoneSheet('more')}
            aria-label="More: Quantize, Auto, Copy chain, Save" title="More" className={icon}><MoreHorizontal size={20} /></Button>
        </div>

        {saveDialog}
        {(neuralEffectCount >= 3 || (target.kind === 'channel' && !isolationSupported) || (limit !== null && effects.length > limit)) && (
          <div className="shrink-0 px-3 py-2 space-y-1 border-b border-dark-border bg-dark-bgSecondary">
            {neuralWarning}
            {target.kind === 'channel' && !isolationSupported && (
              <p className="text-[11px] text-accent-warning">{isolationReason ?? 'The engine playing this song cannot take one channel out of the mix, so channel effects are not heard.'}</p>
            )}
            {limit !== null && effects.length > limit && (
              <p className="text-[11px] text-text-muted">This chain came with more than {limit} effects and keeps them all. Nothing can be added until it holds fewer than {limit}.</p>
            )}
          </div>
        )}

        <div role="list" aria-label={`Effects of ${label}`} className="flex-1 min-h-0 overflow-y-auto overscroll-contain scrollbar-modern" data-testid="fx-chain-scroll">
          {effects.length === 0 && (
            <p className="p-6 text-center text-[11px] text-text-muted">No effects on {label} yet. Add effect puts the first one here.</p>
          )}
          {effects.map((stored, i) => {
            const fx = routing(stored);
            const name = effectDisplayName(fx);
            const heard = fx.enabled && !masterOff;
            return (
              <div key={fx.id} role="listitem" data-fx-row={fx.id} data-heard={heard ? '' : undefined}
                className="relative flex items-center min-h-[56px] border-b border-dark-border">
                {reorder ? (
                  <>
                    <span className="w-9 shrink-0 text-center font-mono text-[11px] text-text-muted">{i + 1}</span>
                    <span className="flex-1 min-w-0 truncate text-[13px] text-text-primary">{name}</span>
                    <Button variant="ghost" size="sm" className={icon} disabled={i === 0} onClick={() => chain.reorder(i, i - 1)} aria-label={`Move ${name} up`}><ArrowUp size={18} /></Button>
                    <Button variant="ghost" size="sm" className={icon} disabled={i === effects.length - 1} onClick={() => chain.reorder(i, i + 1)} aria-label={`Move ${name} down`}><ArrowDown size={18} /></Button>
                    <Button variant="ghost" size="sm" className={`${icon} text-accent-error`} onClick={() => chain.remove(fx.id)} aria-label={`Remove ${name}`}><Trash2 size={18} /></Button>
                  </>
                ) : (
                  <>
                    <button type="button"
                      onClick={() => { setEditingEffectId(fx.id); setAdding(false); setPhoneShowsEffect(true); }}
                      aria-label={`Open ${name}`}
                      className="flex-1 min-w-0 min-h-[56px] flex items-center gap-1 pl-0 pr-1 text-left active:bg-dark-bgActive focus:outline-none focus-visible:bg-dark-bgHover"
                    >
                      <span className="w-9 shrink-0 text-center font-mono text-[11px] text-text-muted">{i + 1}</span>
                      <span className="flex-1 min-w-0 pb-1.5">
                        <span className={`block truncate text-[13px] ${heard ? 'text-text-primary' : 'text-text-muted'}`}>{name}</span>
                        <span className="block truncate text-[11px] text-text-muted">
                          Mix <span className="font-mono">{Math.round(fx.wet)}%</span>
                          {isMaster && effectRouteLine(fx) !== 'All channels' ? `, ${effectRouteLine(fx)}` : ''}
                        </span>
                      </span>
                      <ChevronRight size={16} className="shrink-0 text-text-muted" aria-hidden />
                    </button>
                    {/* How much of the effect is mixed in, at a glance */}
                    <span aria-hidden className="pointer-events-none absolute left-9 right-[108px] bottom-1.5 h-0.5 rounded bg-dark-border">
                      <span className={`block h-full rounded ${heard ? 'bg-accent-primary' : 'bg-text-muted'}`} style={{ width: `${Math.max(0, Math.min(100, fx.wet))}%` }} />
                    </span>
                    <span className="shrink-0 px-2">
                      <Toggle label={`${name} on`} hideLabel size="sm" value={fx.enabled} onChange={() => handleToggle(fx.id)}
                        title={fx.enabled ? `${name} is on` : `${name} is off`} />
                    </span>
                  </>
                )}
              </div>
            );
          })}
        </div>

        <div className="shrink-0 p-1 border-t border-dark-border bg-dark-bgSecondary pb-[calc(0.25rem+env(safe-area-inset-bottom))]">
          {fullNote}
          <div className="flex items-center gap-1">
            <Button variant="primary" size="sm" className="h-11 flex-1 justify-center" disabled={full} title={fullText} onClick={() => setAdding(true)}>
              <Plus size={14} /> Add effect
            </Button>
            <Button variant="default" size="sm" aria-pressed={reorder} disabled={effects.length === 0}
              className={`h-11 min-w-[96px] justify-center ${reorder ? 'btn-selected' : ''}`} onClick={() => setReorder(!reorder)}
              title={reorder ? 'Back to the list' : 'Move or remove effects'}>
              {reorder ? 'Done' : 'Reorder'}
            </Button>
          </div>
        </div>
      </>
    );

    const effectPage = showEffect && editingEffect && (
      <>
        <div className={bar}>
          <Button variant="ghost" size="sm" className={icon} onClick={() => setPhoneShowsEffect(false)} aria-label="Back to the chain"><ArrowLeft size={18} /></Button>
          <div className="flex-1 min-w-0">
            <div className="text-[13px] text-text-primary truncate" data-testid="fx-phone-effect-name">{effectDisplayName(editingEffect)}</div>
            <div className="text-[10px] text-text-muted truncate">{label}, <span className="font-mono">{index + 1}</span> of <span className="font-mono">{effects.length}</span></div>
          </div>
          <Button variant="ghost" size="sm" className={icon} disabled={index <= 0} onClick={() => setEditingEffectId(effects[index - 1].id)} aria-label="The effect before"><ChevronLeft size={18} /></Button>
          <Button variant="ghost" size="sm" className={icon} disabled={index >= effects.length - 1} onClick={() => setEditingEffectId(effects[index + 1].id)} aria-label="The effect after"><ChevronRight size={18} /></Button>
        </div>
        {/* Switch, mix, preset and the rest in one row: the editor below draws none of them again */}
        <div className={`${bar} !gap-2`} data-testid="fx-phone-effect-strip">
          <span className="shrink-0 pl-1">
            <Toggle label="Effect on" hideLabel size="sm" value={editingEffect.enabled} onChange={() => handleToggle(editingEffect.id)}
              title={editingEffect.enabled ? 'On' : 'Off'} />
          </span>
          <span className="shrink-0" data-testid="fx-phone-mix">
            <Knob value={editingEffect.wet} min={0} max={100} onChange={(wet) => updateEditing(() => ({ wet }))} label="Mix" size="sm"
              formatValue={(v) => `${Math.round(v)}%`} />
          </span>
          <EffectPageBareContext.Provider value>
            <span className="flex flex-1 min-w-0">
              <EffectPresetSelector
                effect={editingEffect}
                onApply={(params) => updateEditing((c) => ({ parameters: { ...c.parameters, ...params } }))}
              />
            </span>
          </EffectPageBareContext.Provider>
          <Button variant="ghost" size="sm" aria-haspopup="dialog" aria-expanded={phoneSheet === 'effect'} onClick={() => setPhoneSheet('effect')}
            aria-label="More: remove, copy, channels" title="More" className={icon}><MoreHorizontal size={20} /></Button>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain scrollbar-modern" data-testid="fx-phone-effect-body">
          <EffectPageBareContext.Provider value>{editor}</EffectPageBareContext.Provider>
        </div>
      </>
    );

    const addPage = (
      <>
        <div className={bar}>
          <Button variant="ghost" size="sm" className={icon} onClick={() => setAdding(false)} aria-label="Back to the chain"><ArrowLeft size={18} /></Button>
          <span className="flex-1 min-w-0 text-[13px] text-text-primary truncate">Add to {label}</span>
        </div>
        <div className="flex-1 min-h-0"><EffectBrowser onSelect={handleAddEffect} blocked={fullText} phone /></div>
      </>
    );

    const sheets = (
      <>
        <BottomSheet isOpen={phoneSheet === 'presets'} onClose={closeSheet} title="Chain presets" snapPoints={[0.85]}>
          {/* A choice loads the preset and closes the list: left open it covered the chain it had just changed */}
          <MasterPresetMenu
            userPresets={userPresets}
            onLoadPreset={(preset) => { loadPreset(preset); closeSheet(); }}
            onLoadUserPreset={(preset) => { loadPreset(preset); closeSheet(); }}
            onDeleteUserPreset={handleDeleteUserPreset}
            onClear={() => { handleClearEffects(); closeSheet(); }}
            currentPresetName={activePresetName}
            noFxActive={effects.length === 0}
            onRequestClose={closeSheet}
            className="h-full min-w-0 [&_button]:min-h-[44px] [&_input]:h-11"
          />
        </BottomSheet>

        <BottomSheet isOpen={phoneSheet === 'more'} onClose={closeSheet} title={label} snapPoints={[0.6]}>
          <div className="p-2 space-y-1" data-testid="fx-phone-more">
            <p className="px-2 pb-1 text-[11px] text-text-muted" data-testid="fx-target-sentence">{sentence}</p>
            {isMaster && <div className="px-3 py-1"><MasterFxQuantizeSwitch row /></div>}
            {(isMaster || target.kind === 'channel') && <div className="px-3 py-1"><AutoFxToggle row /></div>}
            <Button variant="ghost" size="sm" className={sheetRow} disabled={effects.length === 0}
              data-fx-target-toggle
              onClick={() => { closeSheet(); setList({ use: 'copy', effects, what: effects.length === 1 ? effectDisplayName(effects[0]) : `${effects.length} effects` }); }}>
              <Copy size={16} className="text-accent-primary" /> Copy chain to another chain
            </Button>
            <Button variant="ghost" size="sm" className={sheetRow} disabled={effects.length === 0} onClick={() => { closeSheet(); setShowSaveDialog(true); }}>
              <Save size={16} className="text-accent-primary" /> Save these effects as a preset
            </Button>
            {siblings.length > 1 && (
              <div className="flex gap-1 pt-1">
                <Button variant="default" size="sm" className="h-11 flex-1 min-w-0 justify-center" disabled={siblingIndex <= 0} onClick={() => step(-1)}>
                  <ChevronLeft size={14} /> <span className="truncate">{siblings[siblingIndex - 1] ? fxTargetLabel(siblings[siblingIndex - 1]) : 'The chain before'}</span>
                </Button>
                <Button variant="default" size="sm" className="h-11 flex-1 min-w-0 justify-center" disabled={siblingIndex < 0 || siblingIndex >= siblings.length - 1} onClick={() => step(1)}>
                  <span className="truncate">{siblings[siblingIndex + 1] ? fxTargetLabel(siblings[siblingIndex + 1]) : 'The chain after'}</span> <ChevronRight size={14} />
                </Button>
              </div>
            )}
          </div>
        </BottomSheet>

        <BottomSheet isOpen={phoneSheet === 'effect' && !!editingEffect} onClose={closeSheet} title={editingEffect ? effectDisplayName(editingEffect) : ''} snapPoints={[0.7]}>
          {editingEffect && (
            <div className="p-2 space-y-1" data-testid="fx-phone-effect-more">
              <Button variant="ghost" size="sm" className={sheetRow}
                data-fx-target-toggle
                onClick={() => { closeSheet(); setList({ use: 'copy', effects: [editingEffect], what: effectDisplayName(editingEffect) }); }}>
                <Copy size={16} className="text-accent-primary" /> Copy to another chain
              </Button>
              {isMaster && <AddSweepButton effect={editingEffect} row />}
              <Button variant="ghost" size="sm" className={`${sheetRow} text-accent-error`}
                onClick={() => { closeSheet(); setPhoneShowsEffect(false); chain.remove(editingEffect.id); }}>
                <Trash2 size={16} /> Remove from the chain
              </Button>
              {isMaster && (
                <div className="pt-2 mt-1 border-t border-dark-border px-1">
                  <PhoneEffectRouting
                    effect={routing(editingEffect)}
                    onChannelSelect={(channels) => handleChannelSelect(editingEffect.id, channels)}
                    onChannelRole={(role) => handleChannelRole(editingEffect.id, role)}
                    onKeyChange={(source) => chain.update(editingEffect.id, { parameters: { ...editingEffect.parameters, sidechainSource: source } })}
                    numChannels={numChannels}
                    channelNames={channelNames}
                    channelLabels={channelLabels}
                    isolationSupported={isolationSupported}
                    isolationReason={isolationReason}
                  />
                </div>
              )}
            </div>
          )}
        </BottomSheet>
      </>
    );

    return (
      <Modal isOpen={isOpen} onClose={onClose} size="fullscreen" backdropOpacity="dark" closeOnEnter={false}
        closeOnEscape={!showSaveDialog && !list && !phoneSheet} rounded={false}
        className="fixed inset-0 border-0 overflow-hidden">
        <div className="relative flex-1 min-h-0 flex flex-col" data-testid="fx-editor-phone">
          {adding ? addPage : effectPage || chainPage}
          {listOverlay}
        </div>
        {sheets}
      </Modal>
    );
  }

  // ── Desktop: chain, chosen effect, effect browser. Tablet: chain and chosen effect ─
  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      size="fullscreen"
      backdropOpacity="dark"
      animation="scale"
      closeOnEnter={false}
      closeOnEscape={!showSaveDialog && !list}
      className="max-w-[1640px] max-h-[90vh] rounded-xl overflow-hidden"
    >
        <ModalHeader
          title="Effects"
          icon={<Sliders size={16} />}
          onClose={onClose}
        >
          <div className="flex flex-wrap min-w-0 items-center gap-x-4 gap-y-1">
            {tools}
          </div>
          {neuralWarning}
          {popOut}
        </ModalHeader>

        {masterOffNotice}
        {saveDialog}

        {/* Applies to: the chain this editor shows */}
        <div className="relative shrink-0 px-3 py-2 bg-dark-bgSecondary border-b border-dark-border flex flex-wrap items-center gap-x-4 gap-y-1">
          {appliesTo}
          <div className="flex-1 min-w-[200px] space-y-0.5">{targetNotes}</div>
          {listOverlay}
        </div>

        {/* Desktop under 2xl: the browser sits under the chain in one side column, so the chosen effect keeps the
            width a drawn rack front needs (about 960 px for print that reads); from 2xl on it has a column of its own. */}
        <div className={`flex-1 min-h-0 overflow-hidden grid ${browserColumn
          ? 'grid-cols-[300px_minmax(0,1fr)] grid-rows-[minmax(0,2fr)_minmax(0,3fr)] 2xl:grid-cols-[300px_minmax(0,1fr)_260px] 2xl:grid-rows-[minmax(0,1fr)]'
          : 'grid-cols-[300px_minmax(0,1fr)] grid-rows-[minmax(0,1fr)]'}`}>
          {/* The chain */}
          <div className="col-start-1 row-start-1 border-r border-dark-border flex flex-col min-h-0" data-testid="fx-chain-column">
            {chainHead}
            {addButton}
            <div className="flex-1 min-h-0 overflow-y-auto scrollbar-modern p-2" data-testid="fx-chain-scroll">{chainList}</div>
          </div>

          {/* The chosen effect; on a tablet the browser while one is added */}
          <div className={`col-start-2 row-start-1 min-w-0 flex flex-col min-h-0 ${browserColumn ? 'row-span-2 2xl:row-span-1' : ''}`} data-testid="fx-effect-column">
            {adding ? (
              <EffectBrowser onSelect={handleAddEffect} />
            ) : editingEffect ? (
              <>
                <div className="shrink-0 px-3 py-2 border-b border-dark-border bg-dark-bgSecondary flex items-center gap-2">
                  <h3 className="flex-1 min-w-0 truncate text-[11px] font-medium text-text-primary">{effectDisplayName(editingEffect)}</h3>
                  {isMaster && <AddSweepButton effect={editingEffect} />}
                  {copyEffectButton}
                </div>
                {/* Both ways scroll: a drawn front panel keeps its own width */}
                <div className="flex-1 min-h-0 overflow-auto scrollbar-modern p-3">{editor}</div>
              </>
            ) : (
              <div className="flex-1 flex items-center justify-center text-text-muted">
                <div className="text-center space-y-2">
                  <Sliders size={28} className="mx-auto opacity-30" />
                  <p className="text-[11px]">{effects.length > 0 ? 'Pick an effect in the chain to edit it.' : browserColumn ? `Add in the effect browser at the right starts the chain of ${label}.` : `Add effect starts the chain of ${label}.`}</p>
                </div>
              </div>
            )}
          </div>

          {/* Desktop: the effect browser, always mounted, so its search and category outlive every add */}
          {browserColumn && (
            <div className="col-start-1 row-start-2 2xl:col-start-3 2xl:row-start-1 border-t border-r 2xl:border-t-0 2xl:border-r-0 2xl:border-l border-dark-border flex flex-col min-h-0" data-testid="fx-browser-column">
              <EffectBrowser onSelect={handleAddEffect} blocked={fullText} />
            </div>
          )}
        </div>
    </Modal>
  );
};
