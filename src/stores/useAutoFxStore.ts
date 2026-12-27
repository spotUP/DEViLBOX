/**
 * Auto FX switch. While on, the master chain follows the loaded song (plan:
 * src/lib/autoFx/autoFxPlan.ts): each role's chain (bass, drums, lead...) is a
 * set of master effects aimed at that role's channels (selectedChannels), so a
 * role shares one isolation slot, then the whole-mix EQ + ceiling. A song whose
 * engine cannot isolate channels gets the whole-mix part only. Set again
 * when another song loads. Turning it off puts back the chain that was there
 * before, exactly. Channel inserts stay the user's.
 *
 * A song that brings its own master effects keeps them: the auto chain follows
 * them, they leave with the song, and turning Auto off leaves them alone.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { EffectConfig } from '@typedefs/instrument';
import { useAudioStore } from '@stores/useAudioStore';
import { useFormatStore } from '@stores/useFormatStore';
import { useTransportStore } from '@stores/useTransportStore';
import { useAutomationStore } from '@stores/useAutomationStore';
import { parseMasterFxParam } from '@/engine/automation/MasterFxAutomationParams';
import { classifyLoadedSong, onSongChange } from '@/engine/tone/sidechainKey';
import { refreshChannelIsolation, subscribeChannelIsolation } from '@/engine/tone/ChannelRoutedEffects';
import { planAutoFx, type AutoFxEffect } from '@/lib/autoFx/autoFxPlan';
import { loadedSongFamily } from '@/lib/autoFx/loadedSongFamily';

interface AutoFxSnapshot {
  masterEffects: EffectConfig[];
  presetGainCompensationDb: number;
  masterLimiterEnabled: boolean;
  /** Global lane curve id -> its master effect parameter before Auto (absent in snapshots saved before 2026-12-17). */
  laneBindings?: Record<string, string>;
}

interface AutoFxStore {
  enabled: boolean;
  /** The user's chains from before Auto was turned on; null while Auto is off. */
  saved: AutoFxSnapshot | null;
  /** Make-up gain (dB) of the master effects the loaded song brought while Auto was on; null when it brought none. */
  songGainDb: number | null;
  /** Ids of the master effects the loaded song brought: they leave with it, also while Auto is off. */
  songFxIds: string[];
  setEnabled: (on: boolean) => void;
}

let stopWatch: (() => void) | null = null;
// What the last apply was based on. A pattern edit re-runs the analysis; only
// a changed role, or another song, sets the chain again, so the user's tweaks
// to an auto chain survive edits.
let appliedKey: string | null = null;
// Turning Auto on replaces the chain that is there; it is in `saved`.
let replaceChain = false;

const AUTO_ID = 'auto-fx-';
let idCounter = 0;
const withIds = (chain: AutoFxEffect[]): EffectConfig[] =>
  chain.map((e) => ({ ...e, id: `${AUTO_ID}${Date.now()}-${idCounter++}` }));

const ownEffects = (chain: ReadonlyArray<EffectConfig>): EffectConfig[] =>
  chain.filter((e) => !e.id?.startsWith(AUTO_ID));

const copyChain = (chain: ReadonlyArray<EffectConfig>): EffectConfig[] =>
  chain.map((e) => ({ ...e, parameters: { ...e.parameters } }));

const masterFxLaneBindings = (): Record<string, string> =>
  Object.fromEntries(useAutomationStore.getState().curves
    .filter((c) => c.channelIndex === -1 && parseMasterFxParam(c.parameter))
    .map((c) => [c.id, c.parameter]));

/** Analyse the loaded song and set the chains that changed. */
export async function applyAutoFx(): Promise<void> {
  const analyses = await classifyLoadedSong();
  if (!useAutoFxStore.getState().enabled) return; // turned off during the analysis
  const file = useFormatStore.getState().sourceFileName ?? '';
  const family = loadedSongFamily();
  const roles = (analyses ?? []).map((a) => a.role);
  const subroles = (analyses ?? []).map((a) => a.subrole);
  const plan = planAutoFx({ family, bpm: useTransportStore.getState().bpm, roles, subroles });

  // Without isolation the master chain keeps an effect aimed at channels on the
  // whole mix: every role's chain ran in series over the song, 18 effects on an
  // Amiga Hybrid song. The song's engine answers from its first Play on.
  const isolation = await refreshChannelIsolation();
  if (!useAutoFxStore.getState().enabled) return;
  const canAim = isolation.engine !== null || isolation.switches === true;

  const key = `${file}|${family}|${roles.join(',')}|${subroles.join(',')}|${canAim}`;
  if (key === appliedKey) return;
  appliedKey = key;

  // Channels with the same chain (one role) share one set of effects.
  const roleGroups = new Map<string, { chain: AutoFxEffect[]; channels: number[] }>();
  plan.channels.forEach((chain, ch) => {
    if (!canAim || chain.length === 0) return;
    const k = JSON.stringify(chain);
    const group = roleGroups.get(k);
    if (group) group.channels.push(ch); else roleGroups.set(k, { chain, channels: [ch] });
  });
  const roleEffects = [...roleGroups.values()].flatMap(({ chain, channels }) => {
    const role = roles[channels[0]] ?? '';
    const label = role.charAt(0).toUpperCase() + role.slice(1);
    return withIds(chain).map((e) => ({ ...e, selectedChannels: channels, label }));
  });

  const audio = useAudioStore.getState();
  const own = replaceChain ? [] : ownEffects(audio.masterEffects);
  replaceChain = false;
  audio.setMasterEffects(
    [...own, ...roleEffects, ...withIds(plan.master)],
    plan.gainCompensationDb + (useAutoFxStore.getState().songGainDb ?? 0),
  );
  // Headroom: the safety limiter stays on under an auto chain.
  if (!audio.masterLimiterEnabled) audio.setMasterLimiterEnabled(true);
}

let applyTimer: ReturnType<typeof setTimeout> | null = null;
/** One apply per burst: a load sets the format store and the patterns close together. */
function scheduleApply(): void {
  if (applyTimer) clearTimeout(applyTimer);
  applyTimer = setTimeout(() => { applyTimer = null; void applyAutoFx(); }, 500);
}

/**
 * Re-apply when the patterns change and when the song's file or family does.
 * The family can arrive after the patterns (page reload with Auto on: the
 * session restore fills the format store later), and watching the patterns
 * alone left the chain planned for the wrong family (AUTO-FX-RELOAD-ORDER).
 * And when the song's engine says whether it can isolate channels.
 */
function arm(): void {
  stopWatch?.();
  const stopSong = onSongChange(scheduleApply, 0);
  const songKey = (): string => `${useFormatStore.getState().sourceFileName ?? ''}|${loadedSongFamily()}`;
  let lastSong = songKey();
  const stopFormat = useFormatStore.subscribe(() => {
    const k = songKey();
    if (k === lastSong) return;
    lastSong = k;
    scheduleApply();
  });
  const stopIsolation = subscribeChannelIsolation(() => { void applyAutoFx(); });
  stopWatch = () => {
    stopSong();
    stopIsolation();
    stopFormat();
    if (applyTimer) clearTimeout(applyTimer);
    applyTimer = null;
  };
}

/** Set the user's chain, limiter and lane bindings from before Auto. */
function putBack(saved: AutoFxSnapshot): void {
  // Lanes the plan D6 rebind moved into the auto chain go back to the
  // exact effect they drove, not the first one of its type.
  const userIds = new Set(saved.masterEffects.map((e) => e.id));
  const automation = useAutomationStore.getState();
  const moved = automation.curves.flatMap((c) => {
    const was = saved.laneBindings?.[c.id];
    const now = parseMasterFxParam(c.parameter);
    return was !== undefined && was !== c.parameter && now !== null && !userIds.has(now.effectId)
      ? [{ id: c.id, parameter: was }] : [];
  });
  const audio = useAudioStore.getState();
  audio.setMasterEffects(copyChain(saved.masterEffects), saved.presetGainCompensationDb);
  audio.setMasterLimiterEnabled(saved.masterLimiterEnabled);
  for (const c of moved) automation.updateCurve(c.id, { parameter: c.parameter });
}

export const useAutoFxStore = create<AutoFxStore>()(
  persist(
    (set, get) => ({
      enabled: false,
      saved: null,
      songGainDb: null,
      songFxIds: [],
      setEnabled: (on) => {
        if (on === get().enabled) return;
        if (on) {
          const audio = useAudioStore.getState();
          set({
            enabled: true,
            songGainDb: null,
            saved: {
              masterEffects: copyChain(audio.masterEffects),
              presetGainCompensationDb: audio.presetGainCompensationDb,
              masterLimiterEnabled: audio.masterLimiterEnabled,
              laneBindings: masterFxLaneBindings(),
            },
          });
          appliedKey = null;
          replaceChain = true;
          arm();
          void applyAutoFx();
          return;
        }
        stopWatch?.();
        stopWatch = null;
        const { saved, songGainDb } = get();
        set({ enabled: false, saved: null, songGainDb: null });
        if (songGainDb !== null) {
          const audio = useAudioStore.getState();
          audio.setMasterEffects(ownEffects(audio.masterEffects), songGainDb);
          if (saved) audio.setMasterLimiterEnabled(saved.masterLimiterEnabled);
        } else if (saved) {
          putBack(saved);
        }
      },
    }),
    {
      name: 'devilbox-auto-fx',
      version: 2,
      // Version 2 (owner, 2026-12-20): Auto is off by default, also where an
      // earlier visit left it on. `saved` stays until restoreSongChain has put
      // the user's chain back in place of the auto chain the session was saved with.
      migrate: (old) => ({ ...(old as AutoFxStore), enabled: false }),
    },
  ),
);

/**
 * Set the master chain a project was saved with. One saved while Auto was on
 * holds the auto chain; with Auto off that chain must not come back as if it
 * were the user's. With Auto on, the auto chain is set again behind the
 * project's own effects. `sameSession`: a page reload, not another song.
 */
export function restoreSongChain(effects: EffectConfig[], gainCompensationDb?: number, sameSession = false): void {
  const { enabled, saved } = useAutoFxStore.getState();
  const own = ownEffects(effects);
  const hasAuto = own.length < effects.length;
  if (!sameSession) useAutoFxStore.setState({ songFxIds: own.map((e) => e.id) });
  if (enabled) {
    if (!sameSession) {
      // A gain saved with an auto chain was measured for that chain, not for the song's own effects.
      useAutoFxStore.setState({ songGainDb: own.length > 0 ? (hasAuto ? 0 : gainCompensationDb ?? 0) : null });
    }
    useAudioStore.getState().setMasterEffects(effects, gainCompensationDb);
    replaceChain = false;
    appliedKey = null; // the same song opened again needs its auto chain again
    scheduleApply();
    return;
  }
  if (saved) useAutoFxStore.setState({ saved: null });
  if (!hasAuto) {
    useAudioStore.getState().setMasterEffects(effects, gainCompensationDb);
  } else if (saved) {
    putBack(saved);
  } else {
    useAudioStore.getState().setMasterEffects(own);
  }
}

/** A song without a master chain of its own was loaded: the effects the previous song brought leave. With Auto on every effect but the automatic ones does; with Auto off the user's own stay. */
export function dropPreviousSongChain(): void {
  const { enabled, songGainDb, songFxIds } = useAutoFxStore.getState();
  const audio = useAudioStore.getState();
  useAutoFxStore.setState({ songFxIds: [] });
  if (!enabled) {
    const kept = audio.masterEffects.filter((e) => !songFxIds.includes(e.id));
    if (kept.length < audio.masterEffects.length) audio.setMasterEffects(kept);
    return;
  }
  const auto = audio.masterEffects.filter((e) => e.id?.startsWith(AUTO_ID));
  if (auto.length < audio.masterEffects.length) {
    audio.setMasterEffects(auto, audio.presetGainCompensationDb - (songGainDb ?? 0));
  }
  useAutoFxStore.setState({ songGainDb: null });
}

// Auto left on in an earlier visit: watch for the first song of this one.
if (useAutoFxStore.getState().enabled) arm();

// Every tab holds the switch in memory and writes all of it back when a song
// loads. A tab that still had Auto on turned it on again for the next visit
// after the user turned it off in another tab: follow the switch off.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key !== 'devilbox-auto-fx' || !e.newValue) return;
    const stored = JSON.parse(e.newValue) as { state?: { enabled?: boolean } };
    if (stored.state?.enabled === false) useAutoFxStore.getState().setEnabled(false);
  });
}
