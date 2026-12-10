/**
 * Auto FX switch. While on, the master chain (EQ + ceiling only) and every
 * channel's insert chain (by the channel's role) follow the loaded song (plan: src/lib/autoFx/autoFxPlan.ts) and are set
 * again when another song loads. Turning it off puts back the chains that
 * were there before, exactly.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { EffectConfig } from '@typedefs/instrument';
import { useAudioStore } from '@stores/useAudioStore';
import { useMixerStore } from '@stores/useMixerStore';
import { useFormatStore } from '@stores/useFormatStore';
import { useTransportStore } from '@stores/useTransportStore';
import { classifyLoadedSong, onSongChange } from '@/engine/tone/sidechainKey';
import { detectFormat } from '@/lib/import/formatFilenameMatcher';
import { planAutoFx, autoFxFamilyOf, type AutoFxEffect } from '@/lib/autoFx/autoFxPlan';

interface AutoFxSnapshot {
  masterEffects: EffectConfig[];
  presetGainCompensationDb: number;
  masterLimiterEnabled: boolean;
  channelInserts: EffectConfig[][];
}

interface AutoFxStore {
  enabled: boolean;
  /** The user's chains from before Auto was turned on; null while Auto is off. */
  saved: AutoFxSnapshot | null;
  setEnabled: (on: boolean) => void;
}

let stopWatch: (() => void) | null = null;
// What the last apply was based on. A pattern edit re-runs the analysis; only a
// channel whose role changed, or another song, sets chains again, so the
// user's tweaks to an auto chain survive edits.
let appliedMasterKey: string | null = null;
let appliedChannelKeys: string[] = [];

let idCounter = 0;
const withIds = (chain: AutoFxEffect[]): EffectConfig[] =>
  chain.map((e) => ({ ...e, id: `auto-fx-${Date.now()}-${idCounter++}` }));

const copyChain = (chain: ReadonlyArray<EffectConfig>): EffectConfig[] =>
  chain.map((e) => ({ ...e, parameters: { ...e.parameters } }));

/** Analyse the loaded song and set the chains that changed. */
export async function applyAutoFx(): Promise<void> {
  const analyses = await classifyLoadedSong();
  if (!useAutoFxStore.getState().enabled) return; // turned off during the analysis
  const format = useFormatStore.getState();
  const file = format.sourceFileName ?? '';
  const family = autoFxFamilyOf({
    registryFamily: file ? detectFormat(file)?.family : null,
    songFormat: format.songFormat,
    editorMode: format.editorMode,
  });
  const roles = (analyses ?? []).map((a) => a.role);
  const subroles = (analyses ?? []).map((a) => a.subrole);
  const plan = planAutoFx({ family, bpm: useTransportStore.getState().bpm, roles, subroles });

  const masterKey = `${file}|${family}`;
  if (masterKey !== appliedMasterKey) {
    appliedMasterKey = masterKey;
    const audio = useAudioStore.getState();
    audio.setMasterEffects(withIds(plan.master), plan.gainCompensationDb);
    // Headroom: the safety limiter stays on under an auto chain.
    if (!audio.masterLimiterEnabled) audio.setMasterLimiterEnabled(true);
  }

  const mixer = useMixerStore.getState();
  mixer.channels.forEach((channel, ch) => {
    const key = `${file}|${roles[ch] ?? 'empty'}|${subroles[ch] ?? ''}`;
    if (appliedChannelKeys[ch] === key) return;
    appliedChannelKeys[ch] = key;
    const chain = plan.channels[ch] ?? [];
    if (chain.length === 0 && channel.insertEffects.length === 0) return;
    mixer.loadChannelInsertPreset(ch, withIds(chain));
  });
}

function arm(): void {
  stopWatch?.();
  stopWatch = onSongChange(() => { void applyAutoFx(); });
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
              channelInserts: useMixerStore.getState().channels.map((c) => copyChain(c.insertEffects)),
            },
          });
          appliedMasterKey = null;
          appliedChannelKeys = [];
          arm();
          void applyAutoFx();
          return;
        }
        stopWatch?.();
        stopWatch = null;
        const saved = get().saved;
        set({ enabled: false, saved: null });
        if (!saved) return;
        const audio = useAudioStore.getState();
        audio.setMasterEffects(copyChain(saved.masterEffects), saved.presetGainCompensationDb);
        audio.setMasterLimiterEnabled(saved.masterLimiterEnabled);
        const mixer = useMixerStore.getState();
        mixer.channels.forEach((channel, ch) => {
          const before = saved.channelInserts[ch] ?? [];
          if (before.length === 0 && channel.insertEffects.length === 0) return;
          mixer.loadChannelInsertPreset(ch, copyChain(before));
        });
      },
    }),
    { name: 'devilbox-auto-fx', version: 1 },
  ),
);

// Auto left on in an earlier visit: watch for the first song of this one.
if (useAutoFxStore.getState().enabled) arm();
