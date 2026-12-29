/**
 * Which effect chain the effects editor (EffectsEditor) edits: the master bus,
 * a mixer channel, a mixer group, a send bus, or one instrument. The editor is
 * one component; only the store it reads and writes differs per target. The
 * stores stay the only owners of the chains.
 */
import { useMemo } from 'react';
import { create } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import { useAudioStore } from '@stores/useAudioStore';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useMixerStore } from '@stores/useMixerStore';
import { useTrackerStore } from '@stores/useTrackerStore';
import { MAX_INSERT_EFFECTS, type MixerChainTarget } from '@/lib/mixer/mixerRouting';
import { formatInstrumentNumber, instrumentDisplayName } from '@/lib/instruments/instrumentDisplayName';
import type { EffectConfig } from '@typedefs/instrument';

export type FxChainTarget = { kind: 'master' } | { kind: 'instrument'; instrumentId: number } | MixerChainTarget;
export type FxTargetKind = FxChainTarget['kind'];

export interface FxChainActions {
  add: (effect: Omit<EffectConfig, 'id'>) => void;
  remove: (effectId: string) => void;
  update: (effectId: string, updates: Partial<EffectConfig>) => void;
  reorder: (fromIndex: number, toIndex: number) => void;
  /** Replace the whole chain. Gain compensation applies to the master bus only. */
  setAll: (effects: EffectConfig[], gainCompensationDb?: number) => void;
  /** The chain as the store holds it right now (after a write). */
  read: () => EffectConfig[];
}

export const MASTER_FX_TARGET: FxChainTarget = { kind: 'master' };
const EMPTY: EffectConfig[] = [];

/** A stable text for a target: equal targets give equal keys. */
export function fxTargetKey(t: FxChainTarget): string {
  switch (t.kind) {
    case 'master': return 'master';
    case 'channel': return `channel:${t.channel}`;
    case 'group': return `group:${t.id}`;
    case 'send': return `send:${t.bus}`;
    case 'instrument': return `instrument:${t.instrumentId}`;
  }
}

/** The most effects a chain takes by hand; null where there is no limit. Mixer chains only. */
export function fxChainLimit(t: FxChainTarget): number | null {
  return t.kind === 'channel' || t.kind === 'group' || t.kind === 'send' ? MAX_INSERT_EFFECTS : null;
}

const isMixer = (t: FxChainTarget): t is MixerChainTarget => t.kind === 'channel' || t.kind === 'group' || t.kind === 'send';

function mixerChain(t: MixerChainTarget, s = useMixerStore.getState()): EffectConfig[] | undefined {
  if (t.kind === 'channel') return s.channels[t.channel]?.insertEffects;
  if (t.kind === 'group') return s.groups.find((g) => g.id === t.id)?.insertEffects;
  return s.sendBuses[t.bus]?.effects;
}

/** The chain of any target, read now. */
export function readFxChain(t: FxChainTarget): EffectConfig[] {
  if (t.kind === 'master') return useAudioStore.getState().masterEffects;
  if (t.kind === 'instrument') return useInstrumentStore.getState().instruments.find((i) => i.id === t.instrumentId)?.effects ?? EMPTY;
  return mixerChain(t) ?? EMPTY;
}

/** False when the channel, group, bus or instrument is gone (another song, a removed group). */
export function fxTargetExists(t: FxChainTarget): boolean {
  if (t.kind === 'master') return true;
  if (t.kind === 'instrument') return useInstrumentStore.getState().instruments.some((i) => i.id === t.instrumentId);
  return mixerChain(t) !== undefined;
}

/** The target's chain, subscribed. */
export function useFxChainEffects(target: FxChainTarget): EffectConfig[] {
  const master = useAudioStore((s) => s.masterEffects);
  const instrumentFx = useInstrumentStore((s) =>
    target.kind === 'instrument' ? s.instruments.find((i) => i.id === target.instrumentId)?.effects : undefined);
  const mixerFx = useMixerStore((s) => (isMixer(target) ? mixerChain(target, s) : undefined));
  if (target.kind === 'master') return master;
  return (target.kind === 'instrument' ? instrumentFx : mixerFx) ?? EMPTY;
}

/** Store writes for the target's chain. Reads state at call time, so it is safe to call per render. */
export function fxChainActions(target: FxChainTarget): FxChainActions {
  if (target.kind === 'master') {
    const audio = () => useAudioStore.getState();
    return {
      add: (fx) => audio().addMasterEffectConfig(fx),
      remove: (id) => audio().removeMasterEffect(id),
      update: (id, u) => audio().updateMasterEffect(id, u),
      reorder: (a, b) => audio().reorderMasterEffects(a, b),
      setAll: (fx, gain) => {
        audio().setMasterEffects(fx, gain);
        // A preset chosen by hand is meant to be heard.
        if (fx.some((e) => e.enabled)) audio().setMasterEffectsBypassed(false);
      },
      read: () => audio().masterEffects,
    };
  }
  if (target.kind === 'instrument') {
    const id = target.instrumentId;
    const inst = () => useInstrumentStore.getState();
    return {
      add: (fx) => inst().addEffectConfig(id, fx),
      remove: (fxId) => inst().removeEffect(id, fxId),
      update: (fxId, u) => inst().updateEffect(id, fxId, u),
      reorder: (a, b) => inst().reorderEffects(id, a, b),
      // updateInstrument rebuilds the instrument's effect chain in the engine.
      setAll: (fx) => inst().updateInstrument(id, { effects: fx }),
      read: () => inst().instruments.find((i) => i.id === id)?.effects ?? EMPTY,
    };
  }
  // Mixer chains are addressed by position in useMixerStore; the editor addresses effects by id.
  const mixer = () => useMixerStore.getState();
  const read = (): EffectConfig[] => mixerChain(target) ?? EMPTY;
  const indexOf = (fxId: string): number => read().findIndex((fx) => fx.id === fxId);
  // The store gives every added effect an id of its own.
  const add = (fx: Omit<EffectConfig, 'id'>): void => mixer().addChainEffect(target, { ...fx, id: '' } as EffectConfig);
  return {
    add,
    remove: (fxId) => { const i = indexOf(fxId); if (i >= 0) mixer().removeChainEffect(target, i); },
    update: (fxId, u) => { const i = indexOf(fxId); if (i >= 0) mixer().updateChainEffect(target, i, u); },
    reorder: (a, b) => mixer().moveChainEffect(target, a, b),
    setAll: (effects) => {
      for (let i = read().length - 1; i >= 0; i--) mixer().removeChainEffect(target, i);
      for (const fx of effects.slice(0, MAX_INSERT_EFFECTS)) add(fx);
    },
    read,
  };
}

/** Settings that mean something on the master bus only: which channels the effect processes, and its sidechain key. */
function withoutMasterRouting(fx: EffectConfig): Omit<EffectConfig, 'id'> {
  const { id: _id, selectedChannels: _channels, channelRole: _role, ...rest } = fx;
  const parameters = { ...rest.parameters };
  delete parameters.sidechainSource;
  return { ...structuredClone(rest), parameters };
}

/**
 * Copy effects to the end of another target's chain. Returns how many arrived:
 * fewer than given when the destination's limit was reached.
 */
export function copyEffectsToTarget(effects: readonly EffectConfig[], to: FxChainTarget): number {
  const dest = fxChainActions(to);
  const before = dest.read().length;
  for (const fx of effects) {
    if (to.kind === 'master') {
      const { id: _id, ...rest } = fx;
      dest.add(structuredClone(rest));
    } else {
      dest.add(withoutMasterRouting(fx));
    }
  }
  return dest.read().length - before;
}

// ── The list the target choice shows ────────────────────────────────────────

export interface FxTargetEntry {
  target: FxChainTarget;
  key: string;
  /** Short number or letter in front of the name ("3", "0A", "B"); '' for the master. */
  tag: string;
  /** The name, '' when the song gives none. */
  name: string;
  /** Effects in the chain now. */
  count: number;
}

export interface FxTargetSection { kind: FxTargetKind; title: string; entries: FxTargetEntry[] }

export const FX_KIND_TITLE: Record<FxTargetKind, string> = {
  master: 'Master', channel: 'Channels', group: 'Groups', send: 'Sends', instrument: 'Instruments',
};
const FX_KIND_SINGULAR: Record<FxTargetKind, string> = {
  master: 'Master', channel: 'Channel', group: 'Group', send: 'Send', instrument: 'Instrument',
};

/** "Channel 3 Bass", "Send B", "Instrument 0A Acid bass", "Master". */
export function fxTargetLabel(e: Pick<FxTargetEntry, 'target' | 'tag' | 'name'>): string {
  if (e.target.kind === 'master') return 'Master';
  // A group or a send bus is known by its name alone ("Drums", "Send A").
  if ((e.target.kind === 'group' || e.target.kind === 'send') && e.name) return e.name;
  return [FX_KIND_SINGULAR[e.target.kind], e.tag, e.name].filter(Boolean).join(' ');
}

const SEP = '\u0001';

/**
 * Every chain a song has, by kind, with how many effects each holds.
 * Subscribes to names and counts only, so a fader move re-renders nothing.
 */
export function useFxTargetSections(): FxTargetSection[] {
  const masterCount = useAudioStore((s) => s.masterEffects.length);
  // The names the mixer strips carry.
  const channelNames = useTrackerStore(useShallow((s) => (s.patterns[s.currentPatternIndex]?.channels ?? []).map((c) => c.name ?? '')));
  const channelCounts = useMixerStore(useShallow((s) => s.channels.map((c) => c.insertEffects.length)));
  const groups = useMixerStore(useShallow((s) => s.groups.map((g) => `${g.id}${SEP}${g.name}${SEP}${g.insertEffects.length}`)));
  const sends = useMixerStore(useShallow((s) => s.sendBuses.map((b) => `${b.name}${SEP}${b.effects.length}`)));
  const instruments = useInstrumentStore(useShallow((s) =>
    s.instruments.map((i) => `${i.id}${SEP}${instrumentDisplayName(i)}${SEP}${i.effects?.length ?? 0}`)));

  return useMemo(() => {
    const entry = (target: FxChainTarget, tag: string, name: string, count: number): FxTargetEntry =>
      ({ target, key: fxTargetKey(target), tag, name, count });
    const sections: FxTargetSection[] = [
      { kind: 'master', title: FX_KIND_TITLE.master, entries: [entry(MASTER_FX_TARGET, '', 'Master', masterCount)] },
      {
        kind: 'channel', title: FX_KIND_TITLE.channel,
        // A channel that was never named carries "Channel 3": the number says that already.
        entries: channelNames.map((name, ch) =>
          entry({ kind: 'channel', channel: ch }, String(ch + 1), /^(channel|ch)\s*\d+$/i.test(name.trim()) ? '' : name, channelCounts[ch] ?? 0)),
      },
      {
        kind: 'group', title: FX_KIND_TITLE.group,
        entries: groups.map((g) => { const [id, name, n] = g.split(SEP); return entry({ kind: 'group', id: Number(id) }, '', name, Number(n)); }),
      },
      {
        kind: 'send', title: FX_KIND_TITLE.send,
        entries: sends.map((b, bus) => { const [name, n] = b.split(SEP); return entry({ kind: 'send', bus }, '', name, Number(n)); }),
      },
      {
        kind: 'instrument', title: FX_KIND_TITLE.instrument,
        entries: instruments.map((i) => {
          const [id, name, n] = i.split(SEP);
          return entry({ kind: 'instrument', instrumentId: Number(id) }, formatInstrumentNumber(Number(id)), name, Number(n));
        }),
      },
    ];
    return sections;
  }, [masterCount, channelNames, channelCounts, groups, sends, instruments]);
}

// ── The last choices ────────────────────────────────────────────────────────

const MAX_RECENT_TARGETS = 4;

interface FxTargetMemory {
  /** The chains edited last, newest first. Kept while the page is open. */
  recent: FxChainTarget[];
  note: (t: FxChainTarget) => void;
}

/** The targets the editor showed last; the choice lists them first. */
export const useFxTargetMemory = create<FxTargetMemory>((set) => ({
  recent: [],
  note: (t) => set((s) => {
    const key = fxTargetKey(t);
    if (s.recent[0] && fxTargetKey(s.recent[0]) === key) return s;
    return { recent: [t, ...s.recent.filter((r) => fxTargetKey(r) !== key)].slice(0, MAX_RECENT_TARGETS) };
  }),
}));
