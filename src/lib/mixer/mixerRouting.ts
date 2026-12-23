/**
 * Mixer routing rules, without audio: which channels are heard when groups are
 * muted or soloed, and how long each path must wait so parallel paths line up.
 *
 * Groups feed the master only, so a routing loop cannot be expressed.
 */
import type { MixUse } from '@/lib/tracker/mixColumns';
import type { EffectConfig } from '@typedefs/instrument';
import { isChannelSilenced } from '@/lib/tracker/channelDim';
import { chainLatency } from './effectLatency';

export const MAX_INSERT_EFFECTS = 8;
export const NUM_SEND_BUSES = 6;
export const MAX_MIXER_GROUPS = 8;
/** Longest delay any one path can be given. */
export const MAX_ALIGN_DELAY_SEC = 1;

/** Which insert chain: a channel's, a group's or a send bus's. */
export type MixerChainTarget = { kind: 'channel'; channel: number } | { kind: 'group'; id: number } | { kind: 'send'; bus: number };

/** The chain's number in ChannelEffectsManager; channels keep their own index. */
export function chainKey(t: MixerChainTarget): number {
  if (t.kind === 'channel') return t.channel;
  return t.kind === 'group' ? 1000 + t.id : 2000 + t.bus;
}

export interface MixerGroupState {
  /** Stable while the group exists; channels name it in `outputGroup`. */
  id: number;
  name: string;
  volume: number; // 0..1
  pan: number;    // -1..1
  muted: boolean;
  soloed: boolean;
  insertEffects: EffectConfig[];
}

interface MutableStrip { muted: boolean; soloed: boolean; outputGroup?: number | null }
type GroupFlags = Pick<MixerGroupState, 'id' | 'muted' | 'soloed'>;

/**
 * The channels with their group's mute and solo folded in, so every mute path
 * (engine masks, gains, strips) needs no knowledge of groups. The same array
 * when there are no groups.
 */
export function withGroupMutes<T extends MutableStrip>(channels: readonly T[], groups: readonly GroupFlags[] = []): readonly T[] {
  if (groups.length === 0) return channels;
  const byId = new Map(groups.map((g) => [g.id, g]));
  return channels.map((c) => {
    const g = c.outputGroup == null ? undefined : byId.get(c.outputGroup);
    if (!g || (!g.muted && !g.soloed)) return c;
    return { ...c, muted: c.muted || g.muted, soloed: c.soloed || g.soloed };
  });
}

export function anythingSoloed(channels: readonly MutableStrip[], groups: readonly GroupFlags[]): boolean {
  return channels.some((c) => c.soloed) || groups.some((g) => g.soloed);
}

/** A group is heard when it, or any channel in it, is soloed; its own mute wins. */
export function isGroupSilenced(group: GroupFlags, channels: readonly MutableStrip[], anySolo: boolean): boolean {
  const memberSoloed = channels.some((c) => c.soloed && c.outputGroup === group.id);
  return isChannelSilenced(group.muted, group.soloed || memberSoloed, anySolo);
}

/** Seconds of delay to add on each path. All zero: no delay node exists. */
export interface MixerAlignment {
  /** Per channel, in front of its inserts. */
  channels: number[];
  /** Song audio that the engine mixes itself, which passes no strip. */
  mix: number;
  /** Channel paths that go straight to the master. */
  direct: number;
  groups: Map<number, number>;
  sends: number[];
}

export interface AlignableMixer {
  channels: readonly { insertEffects: EffectConfig[]; sendLevels: readonly number[]; outputGroup?: number | null }[];
  groups: readonly Pick<MixerGroupState, 'id' | 'insertEffects'>[];
  sendBuses: readonly { effects: EffectConfig[] }[];
  delayCompensation: boolean;
}

export function computeAlignment(m: AlignableMixer, sampleRate: number): MixerAlignment {
  const latency = (fx: readonly EffectConfig[]): number => (m.delayCompensation ? chainLatency(fx, sampleRate).seconds : 0);
  const channelLatency = m.channels.map((c) => latency(c.insertEffects));
  const slowestChannel = Math.max(0, ...channelLatency);
  // A bus nothing feeds is not a path: it must not hold the song back.
  const groupLatency = m.groups.map((g) => (m.channels.some((c) => c.outputGroup === g.id) ? latency(g.insertEffects) : 0));
  const sendLatency = m.sendBuses.map((b, i) => (m.channels.some((c) => (c.sendLevels[i] ?? 0) > 0) ? latency(b.effects) : 0));
  const slowestBus = Math.max(0, ...groupLatency, ...sendLatency);
  return {
    channels: channelLatency.map((l) => slowestChannel - l),
    mix: slowestChannel + slowestBus,
    direct: slowestBus,
    groups: new Map(m.groups.map((g, i) => [g.id, slowestBus - groupLatency[i]])),
    sends: sendLatency.map((l) => slowestBus - l),
  };
}

/** What a channel's isolation slot must do besides its effects. */
export interface SlotRoute {
  group: number | null;
  sends: boolean;
  /** Delay in front of the inserts, and behind them, seconds. */
  preDelay: number;
  postDelay: number;
  /** The slot has a panner, for the mixer's pan or the pattern's pan column. Absent without one. */
  pan?: true;
}

/** Routes for the channels that need one. Empty for a mixer that uses no groups, sends or compensation. */
export function slotRoutes(m: AlignableMixer, sampleRate: number, cells: ReadonlyMap<number, MixUse> = new Map(), panned: ReadonlySet<number> = new Set()): Map<number, SlotRoute> {
  const a = computeAlignment(m, sampleRate);
  const routes = new Map<number, SlotRoute>();
  m.channels.forEach((c, ch) => {
    const group = c.outputGroup ?? null;
    const cell = cells.get(ch);
    const route: SlotRoute = {
      group, sends: c.sendLevels.some((l) => l > 0) || !!(cell?.sendA || cell?.sendB), preDelay: a.channels[ch], postDelay: group === null ? a.direct : 0,
      ...((cell?.mixPan || panned.has(ch)) && { pan: true as const }),
    };
    if (group !== null || route.sends || route.pan || route.preDelay > 0 || route.postDelay > 0) routes.set(ch, route);
  });
  return routes;
}
