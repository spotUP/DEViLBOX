/**
 * The bank of eight knobs: which knobs the open view and the current instrument have, what each stands at, and its pages.
 * One source for the row above the status line (KnobRow) and the column beside the pads (KnobColumn).
 */
import React, { useCallback, useEffect, useState } from 'react';
import type { KnobAssignment } from '@/midi/knobBanks';
import { getKnobBankForSynth, getKnobPageName } from '@/midi/knobBanks';
import { DJ_KNOB_BANKS, DJ_KNOB_PAGE_NAMES } from '@/midi/djKnobBanks';
import { knobValue } from '@/midi/performance/parameterRouter';
import { getChannelFilterManager } from '@/engine/ChannelFilterManager';
import { effectDisplayName } from '@/constants/unifiedEffects';
import { useAudioStore, useCursorStore, useMIDIStore, useUIStore } from '@stores';
import { useDJStore } from '@/stores/useDJStore';
import { useDrumPadStore } from '@/stores/useDrumPadStore';
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import { useMixerStore } from '@/stores/useMixerStore';

/** Master effects with no wet control: they always pass the whole signal. */
const EFFECTS_WITHOUT_WET = new Set<string>(['Compressor', 'EQ3', 'Filter', 'StereoWidener', 'Fil4EQ']);

export function useKnobBank() {
  const activeView = useUIStore((s) => s.activeView);
  // MIDI state
  const {
    djKnobPage, setDJKnobPage,
    isInitialized, inputDevices,
    knobValues, setKnobValue,
    nksKnobAssignments, nksKnobTotalPages, nksActiveSynthType,
    nksKnobPage, nextKnobPage, prevKnobPage,
  } = useMIDIStore();
  const hasMIDIDevice = isInitialized && inputDevices.length > 0;
  // Hide knob bar when MK2 hardware controls the knobs (displays show params instead)
  const hasMK2 = useDrumPadStore(s => s.controllerPadCount) >= 16;
  const masterEffects = useAudioStore(s => s.masterEffects);

  const isDJ = activeView === 'dj';

  const masterVolume = useAudioStore(s => s.masterVolume);
  const currentInstrument = useInstrumentStore(s => s.instruments.find(i => i.id === s.currentInstrumentId));
  const cursorChannel = useCursorStore(s => s.cursor.channelIndex);
  const cursorPan = useMixerStore(s => s.channels[cursorChannel]?.pan ?? 0);

  /** What a knob stands at (0-1): the value the sound uses, not the last turn of the knob. */
  const shownValue = (param: string): number => {
    const turned = knobValues[param] ?? 0.5;
    if (isDJ) return turned;
    if (param === 'mixer.filterPosition') return getChannelFilterManager().songFilter().position;
    if (param === 'mixer.filterResonance') return getChannelFilterManager().songFilter().resonance;
    if (param === 'mixer.pan') return (cursorPan + 1) / 2;
    if (param === 'masterFx.masterVolume') return (masterVolume + 60) / 60;
    const slot = /^masterFx\.slot(\d+)\.wet$/.exec(param);
    if (slot) return (masterEffects[Number(slot[1])]?.wet ?? 0) / 100;
    if (!currentInstrument) return turned;
    // A sample without fades of the user's own starts and stops at once.
    if ((param === 'sampler.attack' || param === 'sampler.release') && !currentInstrument.metadata?.keyEnvelope) return 0;
    return knobValue(param, currentInstrument) ?? turned;
  };

  /** The name playback announces this knob's value under. The Pan knob is the channel's, the wet knob the effect's. */
  const liveKey = (param: string): string | undefined => {
    if (isDJ || !param) return undefined;
    if (param === 'mixer.pan') return `mixer.pan.ch${cursorChannel}`;
    const slot = /^masterFx\.slot(\d+)\.wet$/.exec(param);
    return slot ? masterEffects[Number(slot[1])] && `masterFx.${masterEffects[Number(slot[1])].id}.wet` : param;
  };

  // Build context-aware knob assignments:
  // - Synth params from NKS2 (auto-mapped to current instrument)
  // - Always include mixer controls (filter, volume)
  // - Include master FX wet knobs for loaded effects
  const contextKnobs = React.useMemo((): KnobAssignment[] => {
    if (isDJ) return (DJ_KNOB_BANKS[djKnobPage] ?? []) as KnobAssignment[];

    const hasSynth = nksKnobAssignments.length > 0;
    const enabledFx = masterEffects.filter(fx => fx.enabled !== false);

    // Nothing loaded — no synth, no FX → empty (hides bar)
    if (!hasSynth && enabledFx.length === 0) return [];

    // Curated legacy banks (303, Synare, etc.) are self-contained — use as-is.
    // The page system handles additional knob pages.
    const hasCuratedBank = nksActiveSynthType
      ? getKnobBankForSynth(nksActiveSynthType as import('@/types/instrument').SynthType) !== null
      : false;

    if (hasSynth && hasCuratedBank) {
      return nksKnobAssignments;
    }

    // NKS2-generated or no-bank synths: append mixer + FX + master
    const all: KnobAssignment[] = [];

    if (hasSynth) all.push(...nksKnobAssignments);

    if (hasSynth) {
      all.push(
        { cc: 70, param: 'mixer.filterPosition', label: 'Filter' },
        { cc: 71, param: 'mixer.filterResonance', label: 'Resonance' },
        { cc: 72, param: 'mixer.volume', label: 'Volume' },
        { cc: 73, param: 'mixer.pan', label: 'Pan' },
      );
    }

    enabledFx.filter(fx => !EFFECTS_WITHOUT_WET.has(fx.type)).slice(0, 3).forEach((fx, i) => {
      all.push({
        cc: 74 + i,
        // The router counts every master effect, switched off or not.
        param: `masterFx.slot${masterEffects.indexOf(fx)}.wet` as KnobAssignment['param'],
        label: `${effectDisplayName(fx)} Wet`,
      });
    });

    all.push({ cc: 77, param: 'masterFx.masterVolume', label: 'Master' });

    const seen = new Set<string>();
    return all.filter(k => {
      if (seen.has(k.param)) return false;
      seen.add(k.param);
      return true;
    });
  }, [isDJ, djKnobPage, nksKnobAssignments, nksActiveSynthType, masterEffects]);

  // Curated banks use MIDI store pagination; NKS2/generic use local pagination
  const hasCuratedBank = !!(nksActiveSynthType
    && getKnobBankForSynth(nksActiveSynthType as import('@/types/instrument').SynthType));
  const useStorePaging = hasCuratedBank && nksKnobTotalPages > 1;

  // Local pagination for NKS2/generic banks that exceed 8 knobs
  const [knobPage, setKnobPage] = useState(0);
  const localTotalPages = Math.max(1, Math.ceil(contextKnobs.length / 8));

  // Effective page state — curated banks use MIDI store, others use local
  const effectivePage = useStorePaging ? nksKnobPage : knobPage;
  const effectiveTotalPages = useStorePaging ? nksKnobTotalPages : localTotalPages;
  const pageKnobs = useStorePaging ? contextKnobs : contextKnobs.slice(effectivePage * 8, effectivePage * 8 + 8);
  const showPageNav = effectiveTotalPages > 1;

  // Page label: curated banks show page name, others show synth type
  const pageLabel = isDJ
    ? DJ_KNOB_PAGE_NAMES[djKnobPage]
    : useStorePaging
      ? getKnobPageName(nksActiveSynthType as import('@/types/instrument').SynthType, nksKnobPage)
      : nksActiveSynthType || 'Master FX';

  const handlePrevPage = useCallback(() => {
    if (isDJ) setDJKnobPage(Math.max(0, djKnobPage - 1));
    else if (useStorePaging) prevKnobPage();
    else setKnobPage(Math.max(0, knobPage - 1));
  }, [isDJ, djKnobPage, setDJKnobPage, useStorePaging, prevKnobPage, knobPage]);

  const handleNextPage = useCallback(() => {
    if (isDJ) setDJKnobPage(Math.min(DJ_KNOB_PAGE_NAMES.length - 1, djKnobPage + 1));
    else if (useStorePaging) nextKnobPage();
    else setKnobPage(Math.min(localTotalPages - 1, knobPage + 1));
  }, [isDJ, djKnobPage, setDJKnobPage, useStorePaging, nextKnobPage, knobPage, localTotalPages]);

  // Another instrument or bank starts on its first page
  useEffect(() => {
    setKnobPage(0);
  }, [nksActiveSynthType, nksKnobAssignments, currentInstrument?.id, masterEffects.length]);

  // Auto-select DJ knob page when a deck starts playing
  useEffect(() => {
    if (!isDJ || !hasMIDIDevice) return;
    const unsub = useDJStore.subscribe(
      (s) => ({ a: s.decks.A.isPlaying, b: s.decks.B.isPlaying }),
      ({ a, b }, prev) => {
        // Any deck started → switch to EQ page (has both decks)
        if ((a && !prev.a) || (b && !prev.b)) setDJKnobPage(0);
        // Both playing → switch to Mixer page (crossfader/volumes)
        if (a && b && (!prev.a || !prev.b)) setDJKnobPage(1);
      },
      { equalityFn: (a, b) => a.a === b.a && a.b === b.b },
    );
    return unsub;
  }, [isDJ, hasMIDIDevice, setDJKnobPage]);

  return { contextKnobs, pageKnobs, pageLabel, showPageNav, effectivePage, effectiveTotalPages, handlePrevPage, handleNextPage,
    shownValue, liveKey, setKnobValue, currentInstrument, hasMK2 };
}

export type KnobBank = ReturnType<typeof useKnobBank>;
