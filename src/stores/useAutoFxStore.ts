/**
 * Auto FX switch. While on, the master chain follows the loaded song (plan:
 * src/lib/autoFx/autoFxPlan.ts): each role's chain (bass, drums, lead...) is a
 * set of master effects aimed at that role's channels (selectedChannels), so a
 * role shares one isolation slot, then the whole-mix EQ + ceiling. Set again
 * when another song loads. Turning it off puts back the chain that was there
 * before, exactly. Channel inserts stay the user's.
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
  setEnabled: (on: boolean) => void;
}

let stopWatch: (() => void) | null = null;
// What the last apply was based on. A pattern edit re-runs the analysis; only
// a changed role, or another song, sets the chain again, so the user's tweaks
// to an auto chain survive edits.
let appliedKey: string | null = null;

let idCounter = 0;
const withIds = (chain: AutoFxEffect[]): EffectConfig[] =>
  chain.map((e) => ({ ...e, id: `auto-fx-${Date.now()}-${idCounter++}` }));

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

  const key = `${file}|${family}|${roles.join(',')}|${subroles.join(',')}`;
  if (key === appliedKey) return;
  appliedKey = key;

  // Channels with the same chain (one role) share one set of effects.
  const roleGroups = new Map<string, { chain: AutoFxEffect[]; channels: number[] }>();
  plan.channels.forEach((chain, ch) => {
    if (chain.length === 0) return;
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
  audio.setMasterEffects([...roleEffects, ...withIds(plan.master)], plan.gainCompensationDb);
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
  stopWatch = () => {
    stopSong();
    stopFormat();
    if (applyTimer) clearTimeout(applyTimer);
    applyTimer = null;
  };
}

export const useAutoFxStore = create<AutoFxStore>()(
  persist(
    (set, get) => ({
      enabled: false,
      saved: null,
      setEnabled: (on) => {
        if (on === get().enabled) return;
        if (on) {
          const audio = useAudioStore.getState();
          set({
            enabled: true,
            // A snapshot already held (page reload with Auto on) is the user's
            // real chain; never replace it with an auto chain.
            saved: get().saved ?? {
              masterEffects: copyChain(audio.masterEffects),
              presetGainCompensationDb: audio.presetGainCompensationDb,
              masterLimiterEnabled: audio.masterLimiterEnabled,
              laneBindings: masterFxLaneBindings(),
            },
          });
          appliedKey = null;
          arm();
          void applyAutoFx();
          return;
        }
        stopWatch?.();
        stopWatch = null;
        const saved = get().saved;
        set({ enabled: false, saved: null });
        if (!saved) return;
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
      },
    }),
    { name: 'devilbox-auto-fx', version: 1 },
  ),
);

// Auto left on in an earlier visit: watch for the first song of this one.
if (useAutoFxStore.getState().enabled) arm();
