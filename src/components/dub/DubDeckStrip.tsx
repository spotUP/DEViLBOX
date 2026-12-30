/**
 * DubDeckStrip — the tracker's edit-mode bottom strip for dub performance.
 *
 * Scope:
 * - Header: Bus ON/OFF, REC arm, event count, KILL
 * - Globals row: 10 chip buttons for song-wide moves
 * - Per-channel rows: [M T E ✦] op buttons + sustained dub-hold toggle + dub-send knob
 * - Lane timeline: recorded events as clickable bars
 *
 * Everything routes through DubRouter.fire → audio, and DubRecorder captures
 * into the current pattern's dubLane when armed. Keyboard bindings live with
 * Full-Screen Dub Mode (spec task) since every letter in edit mode has a
 * note-entry meaning.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { notify } from '@stores/useNotificationStore';
import { useHoverTooltip } from '@/components/ui';
import { useDubStore } from '@/stores/useDubStore';
import { setAutoDubPower, setDubBusPower } from '@/lib/dub/dubPower';
import { anySendAudible } from '@/lib/dub/sendAudibility';
import { useDrumPadStore } from '@/stores/useDrumPadStore';
import { holdChannelSend } from '@/lib/dub/dubChannelTransient';
import { useMixerStore } from '@/stores/useMixerStore';
import { useTrackerStore } from '@/stores/useTrackerStore';
import { useChannelColorOf } from '@/hooks/useChannelColorOf';
import { resolveChannelNames } from '@/lib/tracker/channelNames';
import { useUIStore } from '@/stores/useUIStore';
import { Button } from '@components/ui/Button';
import { BOTTOM_PANEL_BAR, BOTTOM_PANEL_MAX_HEIGHT, BottomPanelClose, BottomPanelMoreBelow, BottomPanelTitle } from '@components/ui/BottomPanel';
import { ClaimPanelButtons, PanelBarButtons } from '@components/layout/dock/PanelHeader';
import { Play, Settings } from 'lucide-react';
import { useTransportStore } from '@/stores/useTransportStore';
import { getActiveBpm } from '@/engine/dub/DubActions';
import { subscribeDubRouter, subscribeDubRelease, fire as fireDub } from '@/engine/dub/DubRouter';
import { isLatchingMove } from '@/engine/dub/latchingMoves';
import { beginGesture, endGesture, cancelGesture } from '@/engine/dub/GestureEngine';
import { startDubRecorder, clearDubCurvesForCurrentPattern } from '@/engine/dub/DubRecorder';
import { dubLanePlayer } from '@/engine/dub/DubLanePlayer';
import { getSongTimeSec } from '@/engine/dub/songTime';
import { ensureDrumPadEngine } from '@hooks/drumpad/useMIDIPadRouting';
import { getChannelRoutedEffectsManager } from '@/engine/tone/ChannelRoutedEffects';
import { getToneEngine } from '@/engine/ToneEngine';
import { Fader } from '@components/controls/Fader';
import { moveButtonStyle, MOVE_COLOR, type MoveColor } from './moveButtonStyle';
import { resolveDubTarget, isDubTargetChannel, describeDubTarget, dubVisibleChannelCount } from './dubTarget';
import { CHANNEL_OPS, moveFullName } from './channelOps';
import { DUB_ROLE_OPTIONS, channelRoleLabel } from './channelRoleLabels';
import { useSongAutoRoles } from '@/hooks/dub/useSongAutoRoles';
import { setChannelRole } from '@/lib/dub/channelRole';
import { useControllerLamps } from '@/hooks/useControllerLamps';
import { CustomSelect } from '@components/common/CustomSelect';
import { HeightGlide } from '@components/ui/HeightGlide';
import { useResponsiveSafe } from '@/contexts/ResponsiveContext';
import { useMobilePanelStore } from '@stores/useMobilePanelStore';
import { VerticalResizeHandle } from '@components/ui/VerticalResizeHandle';
import { ChannelShapeSelect, ChannelShapeKnob } from './ChannelShapeSlot';
import { CONTROLLER_LAYOUTS } from '@/midi/controllerLayouts';
import { getDJControllerMapper } from '@/midi/DJControllerMapper';
import { DubBusPresetBar } from './DubBusPresetBar';
import { SIREN_VOICE_OPTIONS } from './sirenVoiceOptions';
import { AutoDubPanel } from './AutoDubPanel';
import { DubSchoolPanel } from './DubSchoolPanel';
import { ControllerShapedDeck, useDeckBindings, DECK_KNOB_TIGHT } from './ControllerShapedDeck';
import type { DubDeckControlApi } from './ControllerShapedDeck';
import { buildDeckMoveIndex, listDeckShapeOptions, resolveDeckShape, busParamsOnDeck } from './deckShape';
import { DUB_BUS_PARAMS } from '@/midi/performance/parameterRouter';
import { Fil4EqPanel } from '@components/effects/Fil4EqPanel';
import { getActiveDubBus } from '@engine/dub/DubBus';

import { DUB_CHARACTER_PRESETS } from '@/types/dub';
import { getPersona } from '@/engine/dub/AutoDubPersonas';
import type { AutoDubPersonaId } from '@/stores/useDubStore';
import { useLiveDubParam } from '@/hooks/useLiveDubParam';
import { denormalizeSweepRate } from '@engine/dub/DubBus';

// ── Unified Dub Style table ──────────────────────────────────────────────────
// Each style applies BOTH a bus character preset (engineer tone) AND an AutoDub
// persona (AI behavior). This eliminates the old VOICE/persona duplication.
const DUB_STYLES = [
  { id: 'custom',       label: 'Custom',              characterPreset: 'custom'       as const, personaId: 'custom'       as AutoDubPersonaId },
  { id: 'tubby',        label: 'King Tubby',          characterPreset: 'tubby'        as const, personaId: 'tubby'        as AutoDubPersonaId },
  { id: 'scientist',    label: 'Scientist',           characterPreset: 'scientist'    as const, personaId: 'scientist'    as AutoDubPersonaId },
  { id: 'perry',        label: 'Lee "Scratch" Perry', characterPreset: 'perry'        as const, personaId: 'perry'        as AutoDubPersonaId },
  { id: 'madProfessor', label: 'Mad Professor',       characterPreset: 'madProfessor' as const, personaId: 'madProfessor' as AutoDubPersonaId },
  { id: 'jammy',        label: 'Prince Jammy',        characterPreset: 'jammy'        as const, personaId: 'jammy'        as AutoDubPersonaId },
];

const CUSTOM_DUB_STYLE = DUB_STYLES.find((style) => style.id === 'custom') ?? DUB_STYLES[0];

export function resolveCurrentDubStyle(
  characterPreset: string | null | undefined,
  autoDubPersona: AutoDubPersonaId,
) {
  const effectivePreset = characterPreset || 'custom';
  const exact = DUB_STYLES.find((style) => (
    (style.characterPreset ?? 'custom') === effectivePreset
      && style.personaId === autoDubPersona
  ));
  if (exact) return exact;
  if (effectivePreset === 'custom' && autoDubPersona !== 'custom') {
    return DUB_STYLES.find((style) => style.personaId === autoDubPersona) ?? CUSTOM_DUB_STYLE;
  }
  if (effectivePreset !== 'custom') {
    return DUB_STYLES.find((style) => (style.characterPreset ?? 'custom') === effectivePreset) ?? CUSTOM_DUB_STYLE;
  }
  return CUSTOM_DUB_STYLE;
}

// ─── Role inference ────────────────────────────────────────────────────────
/**
 * Last-resort role guess from a channel name.
 *
 * Only reached when the classifier has no opinion. It used to be the ONLY
 * source `applyCharacterPresetSends` consulted, and it was handed
 * `useMixerStore.channels[i].name` — which stays at the placeholder `CH 1` …
 * `CH 16` unless a user renames a channel by hand. So it returned null for
 * every channel of every song, every channel took the preset's `default` send,
 * and a style meant to open percussion wide and hold pads back opened
 * everything to the same level. Reported 2026-09-22 as AutoDub sounding like
 * "one big reverb wash", with all four faders sitting at 40%.
 */
function inferRoleFromName(name: string): 'percussion' | 'bass' | 'lead' | 'chord' | 'arpeggio' | 'pad' | null {
  const n = name.toLowerCase();
  if (/kick|snare|hat|clap|drum|perc|cymbal|rim/.test(n)) return 'percussion';
  if (/bass|sub/.test(n)) return 'bass';
  if (/chord|harm/.test(n)) return 'chord';
  if (/arp/.test(n)) return 'arpeggio';
  if (/pad|atmos|ambien|string|synth/.test(n)) return 'pad';
  if (/lead|melody|melodic|vocal|voice|horn|brass|flute|sax/.test(n)) return 'lead';
  return null;
}

/** Roles the preset table has a send level for. */
const PRESET_SEND_ROLES = new Set(['percussion', 'bass', 'lead', 'chord', 'arpeggio', 'pad']);

// ─── Global moves ──────────────────────────────────────────────────────────
// Grouped by interaction type so performers can read the board at a glance:
//
//   CLICK  — tap once to fire (one-shot effect, no hold needed)
//   HOLD   — press + hold for exact duration, release to stop
//   TOGGLE — click once to activate, click again to deactivate (hands-free)
//
// `needsSend` marks moves that process bus audio; they're dimmed when no
// channel is sending into the bus (nothing to process).
interface GlobalMove {
  label: string;
  title: string;
  moveId: string;
  color: MoveColor;
  kind: 'trigger' | 'hold';
  group: 'click' | 'hold' | 'toggle' | 'rate';
  needsSend?: boolean;
}
const GLOBAL_MOVES: Array<GlobalMove> = [
  // ── CLICK — one-shot triggers ──
  { label: 'Slam',   title: 'Spring Slam — instant splash of spring reverb',     moveId: 'springSlam',        color: MOVE_COLOR.success,     kind: 'trigger', group: 'click' },
  { label: 'Kick',   title: 'Spring Kick — punchier shorter spring hit',         moveId: 'springKick',        color: MOVE_COLOR.success,  kind: 'trigger', group: 'click' },
  { label: 'Crack',  title: 'Snare Crack — bandpass noise burst',                moveId: 'snareCrack',        color: MOVE_COLOR.neutral,       kind: 'trigger', group: 'click' },
  { label: 'Ping',   title: 'Sonar Ping — 1 kHz sine through the echo',         moveId: 'sonarPing',         color: MOVE_COLOR.primary,  kind: 'trigger', group: 'click' },
  { label: 'Radio',  title: 'Radio Riser — pink noise sweep 200 Hz → 5 kHz',    moveId: 'radioRiser',        color: MOVE_COLOR.warning,  kind: 'trigger', group: 'click' },
  { label: 'Sub',    title: 'Sub Swell — 55 Hz sine pulse to return',            moveId: 'subSwell',          color: MOVE_COLOR.primary,     kind: 'trigger', group: 'click' },
  { label: 'STOP!',  title: 'Transport Tape Stop — hold to slow tempo+pitch to floor (LibOpenMPT), releases on let go', moveId: 'transportTapeStop', color: MOVE_COLOR.error, kind: 'hold', group: 'hold' },
  { label: 'Reverse',  title: 'Reverse Echo — last 0.4 s of bus audio reversed and echoed',  moveId: 'reverseEcho',   color: MOVE_COLOR.highlight, kind: 'trigger', group: 'click', needsSend: true },
  { label: 'Backward', title: 'Backward Reverb — last 0.8 s reversed through full bus chain', moveId: 'backwardReverb', color: MOVE_COLOR.highlight,   kind: 'trigger', group: 'click', needsSend: true },
  { label: 'Whoosh',   title: 'Echo Throw — sweep echo delay time (pitch whoosh)',  moveId: 'delayTimeThrow',  color: MOVE_COLOR.highlight, kind: 'trigger', group: 'click', needsSend: true },
  { label: '380ms',  title: 'Tubby 380 — snap echo rate to 380 ms (click again to restore)',              moveId: 'delayPreset380',    color: MOVE_COLOR.secondary, kind: 'hold', group: 'rate' },
  { label: 'Dotted', title: 'Dotted — snap echo rate to dotted-8th, BPM-synced (click again to restore)', moveId: 'delayPresetDotted', color: MOVE_COLOR.secondary, kind: 'hold', group: 'rate' },
  { label: '1/4',    title: '1/4 — snap echo rate to quarter note, BPM-synced (click again to restore)',  moveId: 'delayPresetQuarter', color: MOVE_COLOR.secondary, kind: 'hold', group: 'rate' },
  { label: '1/8',    title: '1/8 — snap echo rate to 8th note, BPM-synced (click again to restore)',      moveId: 'delayPreset8th',    color: MOVE_COLOR.secondary, kind: 'hold', group: 'rate' },
  { label: 'Triplet', title: 'Triplet — snap echo rate to triplet, BPM-synced (click again to restore)', moveId: 'delayPresetTriplet', color: MOVE_COLOR.secondary, kind: 'hold', group: 'rate' },
  { label: '1/16',   title: '1/16 — snap echo rate to 16th note, BPM-synced (click again to restore)',   moveId: 'delayPreset16th',   color: MOVE_COLOR.secondary, kind: 'hold', group: 'rate' },
  { label: 'x2',     title: 'Doubler — 25ms slapback echo (click again to restore)',                      moveId: 'delayPresetDoubler', color: MOVE_COLOR.secondary, kind: 'hold', group: 'rate' },

  // ── HOLD — press and hold for precise duration, release to stop ──
  { label: 'Rise',       title: 'HPF Rise — Altec Big Knob: steps HPF up through positions, sweeps back on release', moveId: 'hpfRise',    color: MOVE_COLOR.primary,     kind: 'hold', group: 'hold', needsSend: true },
  { label: 'Filter',    title: 'Filter Drop — LPF sweeps down while held, opens on release',  moveId: 'filterDrop',  color: MOVE_COLOR.secondary,   kind: 'hold', group: 'hold', needsSend: true },
  { label: 'Dub Mute',   title: 'Dub Mute — silences the whole dub return while held (echo and reverb alike), then restores it on release. The dry mix and the transport keep running. For a tempo+pitch collapse use STOP! instead.', moveId: 'tapeStop', color: MOVE_COLOR.secondary, kind: 'hold', group: 'hold', needsSend: true },
  { label: 'Drop',         title: 'Master Drop — mutes dry signal while held; echo+spring tail survives', moveId: 'masterDrop',  color: MOVE_COLOR.error, kind: 'hold', group: 'hold', needsSend: true },
  { label: 'Version',      title: 'Version Drop — mute all melodic channels (lead/chord/pad); leave bass + drums. Classic dub breakdown.', moveId: 'versionDrop', color: MOVE_COLOR.error,    kind: 'hold', group: 'hold' },
  { label: 'Riddim',       title: 'Riddim Section — drop to drums and bass, then the skank creeps back in soaked in echo on the next bar line. Keeps the lowest-register part even when role detection finds no bass.', moveId: 'riddimSection', color: MOVE_COLOR.error, kind: 'hold', group: 'hold' },
  { label: 'Toast',        title: 'Toast — route DJ mic into bus while held (auto-starts mic)', moveId: 'toast', color: MOVE_COLOR.success, kind: 'hold', group: 'hold' },
  { label: 'Siren',     title: 'Dub Siren — Rasta-box pitch-swept synth while held',           moveId: 'dubSiren',     color: MOVE_COLOR.warning,  kind: 'hold', group: 'hold' },
  { label: 'Scream',    title: 'Tubby Scream — reverb self-feedback, rising metallic cry',      moveId: 'tubbyScream',  color: MOVE_COLOR.error,    kind: 'hold', group: 'hold' },
  { label: 'Bass',      title: 'Osc Bass — self-oscillating LPF bass drone while held',         moveId: 'oscBass',      color: MOVE_COLOR.primary,  kind: 'hold', group: 'hold' },
  { label: 'Crush',      title: 'Crush Bass — 3-bit quantize saw drone while held',             moveId: 'crushBass',    color: MOVE_COLOR.error, kind: 'hold', group: 'hold' },
  // A hold, not a toggle: "ghost should no be a toggle it should be a hold"
  // (2026-09-22). The move was already `kind: 'hold'`; only the row it sat in
  // promised click-on / click-off.
  { label: 'Ghost',      title: 'Ghost Reverb — extra reverb decay on channels while held',     moveId: 'ghostReverb',  color: MOVE_COLOR.secondary,   kind: 'hold', group: 'hold', needsSend: true },

  // ── TOGGLE — click once to activate, click again to deactivate (hands-free) ──
  { label: 'Wide',       title: 'Stereo Doubler — 20ms cross-fed widening (toggle)',               moveId: 'stereoDoubler', color: MOVE_COLOR.highlight,   kind: 'hold', group: 'toggle', needsSend: true },
  { label: 'Wobble',     title: 'Tape Wobble — LFO on echo rate (toggle)',                         moveId: 'tapeWobble',   color: MOVE_COLOR.warning,  kind: 'hold', group: 'toggle', needsSend: true },
  { label: 'Harmonic',   title: 'Sub Harmonic — sub under the bass, as a pitched pulse or a continuous bed (toggle; pick the mode under the button)', moveId: 'subHarmonic', color: MOVE_COLOR.primary, kind: 'hold', group: 'toggle', needsSend: true },
  { label: 'Liquid',     title: 'Liquid Sweep — comb filter / phaser swirl on the bus return (toggle)', moveId: 'combSweep', color: MOVE_COLOR.secondary, kind: 'hold', group: 'toggle', needsSend: true },
  { label: 'Sweep',      title: 'EQ Sweep — resonant filter sweep (toggle)',                       moveId: 'eqSweep',      color: MOVE_COLOR.highlight, kind: 'hold', group: 'toggle', needsSend: true },
  { label: 'Ring',       title: 'Ring Mod — metallic ring modulation (toggle)',                    moveId: 'ringMod',      color: MOVE_COLOR.warning,     kind: 'hold', group: 'toggle', needsSend: true },
  { label: 'Starve',     title: 'Voltage Starve — bit-crush degradation (toggle)',                 moveId: 'voltageStarve', color: MOVE_COLOR.error,   kind: 'hold', group: 'toggle', needsSend: true },
  { label: 'Bounce',    title: 'Mad Professor Ping-Pong — Ariwa SDE-3000 L/R asymmetric stereo delay (toggle)', moveId: 'madProfPingPong', color: MOVE_COLOR.highlight, kind: 'hold', group: 'toggle', needsSend: true },
];

// Map color tokens to button class fragments. Keeps Tailwind's JIT happy —
// we can't build class names dynamically with string concatenation.
// text-text-inverse = #1a1a1a (near-black). Only works on bright/light accent
// backgrounds. For dark or semi-transparent accents use text-text-primary instead.
/**
 * The move rows.
 *
 * They used to be `flex-wrap`, so every button was as wide as its own label and
 * nothing lined up between rows: Slam/Kick/Crack sat over 380ms/Dotted/1/4 at
 * three different pitches. Asked for on 2026-09-21 as equal columns.
 *
 * `auto-fill` + `1fr` gives every button the same width and, because all four
 * rows share the same track definition and the same container width, the same
 * COLUMN BOUNDARIES across rows. The 7rem floor dates from the longest old
 * labels ("Crush Bass", "Version Drop"; eight characters at most now); below that the row drops a column rather
 * than shrinking a button under its text.
 */
const MOVE_ROW_GRID = 'grid grid-cols-[repeat(auto-fill,minmax(7rem,1fr))] gap-1.5 flex-1 min-w-0';

/**
 * The deck's moves, indexed for the controller-shaped deck.
 *
 * Built FROM the two tables above rather than beside them: the shape a deck
 * is drawn in must never change which move is a hold and which is a toggle.
 * A row moved between GLOBAL_MOVES groups changes both decks in one edit.
 */
const DECK_MOVE_INDEX = buildDeckMoveIndex(GLOBAL_MOVES, CHANNEL_OPS);

/** The shapes on offer: automatic, the generic deck, then every descriptor. */
const DECK_SHAPE_OPTIONS = listDeckShapeOptions(CONTROLLER_LAYOUTS)
  .map(({ id, label }) => ({ value: id, label }));

/**
 * Sub Harmonic plays two genuinely different things, not two settings of one:
 * a beat-synced pulse at the pitch the bass is playing, or the lowpassed bass
 * itself as a continuous bed. The deck cannot know which the performer wants
 * before they press, so it asks.
 *
 * This lives in the HEADER beside SHAPE, not on the Sub Harm pad. It was
 * stacked under the button first, which is dead code on a controller-shaped
 * deck — those pads are a hardware mimic and no such control exists on the
 * device, so a dropdown on one is a fabrication. SHAPE already sets the
 * precedent: a control the hardware does not have belongs in the header, and
 * the header is shared by both deck shapes.
 */
/** Latched moves that re-fire when their mode select changes (see the effect below). */
const MODE_LATCHED_MOVES = ['subHarmonic'] as const;


const SUB_HARMONIC_MODE_OPTIONS = [
  { value: 'pulse', label: 'Pulse' },
  { value: 'continuous', label: 'Bed' },
];

/** The captions of the deck's tabs. */
const DECK_TAB_LABELS = { perform: 'Perform', eq: 'EQ', bus: 'Bus settings', school: 'School' } as const;

export const DubDeckStrip: React.FC = () => {
  // Publish the strip's own height so the pattern editor can keep its edit row
  // where it sat with the deck closed (editRowTop). 0 when the strip unmounts.
  const deckRef = useRef<HTMLDivElement>(null);
  const setDubDeckHeight = useUIStore(s => s.setDubDeckHeight);
  useEffect(() => {
    const el = deckRef.current;
    if (!el) return;
    const publish = () => setDubDeckHeight(el.offsetHeight);
    const observer = new ResizeObserver(publish);
    observer.observe(el);
    publish();
    return () => { observer.disconnect(); setDubDeckHeight(0); };
  }, [setDubDeckHeight]);
  const armed = useDubStore(s => s.armed);
  const setArmed = useDubStore(s => s.setArmed);
  const lastCapturedAt = useDubStore(s => s.lastCapturedAt);
  // The deck is one of the tracker's bottom panels (useUIStore.bottomPanel, one open at a time). Closed, the
  // strip stays mounted and draws nothing: it owns the dub bus wiring, so the bus runs on with the panel shut.
  // Its button, with the bus light, is in EditorControlsBar beside Mixer. Not persisted: every load starts closed.
  const stripCollapsed = useUIStore(s => s.bottomPanel !== 'dub');
  const setStripCollapsed = useCallback((v: boolean) => useUIStore.getState().setBottomPanelOpen('dub', !v), []);
  const deckHidden = stripCollapsed;
  // Phone: the folded deck is a button in the panel bar, not a 45 px row of its own under the grid.
  const { isPhone } = useResponsiveSafe();
  const foldedIntoBar = isPhone && deckHidden;
  useEffect(() => {
    if (!foldedIntoBar) return;
    const { registerPanel, unregisterPanel } = useMobilePanelStore.getState();
    registerPanel({ id: 'dub-deck', title: 'Dub Deck', order: 70, onPress: () => setStripCollapsed(false) });
    return () => unregisterPanel('dub-deck');
  }, [foldedIntoBar, setStripCollapsed]);
  // Owner 2026-12-13 "Drag handle, keep glide": a dragged height wins over the content height
  // until the handle is double-clicked; open/close still glides, a drag tracks the pointer.
  const userHeight = useUIStore(s => s.dubDeckUserHeight);
  const publishedDeckHeight = useUIStore(s => s.dubDeckHeight);
  const glideRef = useRef<HTMLDivElement>(null);
  const [resizing, setResizing] = useState(false);
  const ghostBus = useDubStore(s => s.ghostBus);
  const setGhostBus = useDubStore(s => s.setGhostBus);
  const masterChorus = useDubStore(s => s.masterChorus);
  const setMasterChorus = useDubStore(s => s.setMasterChorus);
  const clubSim = useDubStore(s => s.clubSim);
  const setClubSim = useDubStore(s => s.setClubSim);
  const chainOrder = useDrumPadStore(s => s.dubBus.chainOrder ?? 'echoSpring');
  const vinylLevel = useDubStore(s => s.vinylLevel);
  const setVinylLevel = useDubStore(s => s.setVinylLevel);
  const quantize = useDubStore(s => s.quantize);
  /**
   * Which channel the per-channel ops aim at — the one your hand is on.
   *
   * `null` is every channel, which is what the shared panel has always done,
   * so nothing changes until you aim it.
   */
  const opTarget = useDubStore(s => s.opTarget);
  const touchOpTarget = useDubStore(s => s.touchOpTarget);
  const clearOpTarget = useDubStore(s => s.clearOpTarget);
  const setQuantize = useDubStore(s => s.setQuantize);

  const autoDubEnabled = useDubStore(s => s.autoDubEnabled);
  const autoDubPersona = useDubStore(s => s.autoDubPersona);
  const setAutoDubPersona = useDubStore(s => s.setAutoDubPersona);
  const setAutoDubIntensity = useDubStore(s => s.setAutoDubIntensity);
  const autoDubEqMode = useDubStore(s => s.autoDubEqMode ?? 'both');
  const autoDubIntensity = useDubStore(s => s.autoDubIntensity);
  const setAutoDubEqMode = useDubStore(s => s.setAutoDubEqMode);

  const busEnabled = useDrumPadStore(s => s.dubBus.enabled);
  const setDubBus = useDrumPadStore(s => s.setDubBus);
  const dubBusSettings = useDrumPadStore(s => s.dubBus);
  const dubBusStash = useDrumPadStore(s => s.dubBusStash);
  const swapDubBusStash = useDrumPadStore(s => s.swapDubBusStash);

  // Auto Dub settings panel (intensity + blacklist) — opened by ⚙ icon
  const [autoDubSettingsOpen, setAutoDubSettingsOpen] = useState(false);
  // Active tab — PERFORM is default; EQ / BUS / RECORD for deeper panels
  const [activeTab, setActiveTab] = useState<'perform' | 'eq' | 'bus' | 'school'>('perform');

  /**
   * Which SHAPE the PERFORM tab draws in — the deck's own rows and cards, or
   * the physical panel of the controller in front of the performer.
   *
   * "the dub deck in devilbox should match my hw controller layoutwize"
   * (2026-09-23). The preference is persisted with the other layout
   * preferences; 'automatic' follows whatever controller preset is live, and
   * falls back to the generic deck when there is none — which is the case for
   * everyone without hardware, so the generic deck stays the default.
   *
   * The active preset lives on the MIDI mapper singleton, which is not a
   * store and publishes no change event, so it is read on the poll that is
   * already running for the classifier's roles rather than on a second timer.
   * Plugging a controller in is not a per-frame event.
   */
  const dubDeckShape = useUIStore(s => s.dubDeckShape);
  const setDubDeckShape = useUIStore(s => s.setDubDeckShape);
  const [activePresetId, setActivePresetId] = useState<string | null>(null);
  const [deckLayer, setDeckLayer] = useState<'A' | 'B'>('A');
  const deckShape = useMemo(
    () => resolveDeckShape(dubDeckShape, activePresetId, CONTROLLER_LAYOUTS),
    [dubDeckShape, activePresetId],
  );
  // The bus settings the controller deck's encoders turn - while that deck
  // is on screen, the live row does not draw them a second time.
  const deckBindings = useDeckBindings(deckShape.kind === 'controller' ? deckShape.layout : null, deckLayer, DECK_MOVE_INDEX);
  const onDeck = useMemo(() => busParamsOnDeck(deckBindings), [deckBindings]);
  const deckOnScreen = !stripCollapsed && (activeTab === 'perform' || activeTab === 'school') && deckShape.kind === 'controller';
  const showLiveRowSlider = (param: string) => !(deckOnScreen && onDeck.has(param));

  /**
   * Deck faders that follow the PERFORMER, not only the user.
   *
   * Moves modulate the audio nodes directly and restore on release, so these
   * settings still hold what the user set — which is correct, and is also why
   * the faders sat still through a version drop. `DubBus.announceHeld`
   * publishes the performed value for as long as a move holds it; these read
   * that and fall back to the stored value once it lets go.
   *
   * Only the controls a move actually drives are wired. BASS, MID and WIDTH
   * are not modulated by any move — `startStereoDoubler` builds its own
   * parallel nodes rather than touching `stereoWidth` — so animating them
   * would be inventing motion the audio is not making.
   */
  // Which live-row control a hand is on right now. While held, that control
  // shows the store value and ignores what the bus announces — a controlled
  // input driven by the audio engine snapped back under the hand on the next
  // announce ("the intensity and feedback sliders are broken", 2026-09-22).
  const [heldLiveParam, setHeldLiveParam] = useState<'returnGain' | 'echoIntensity' | 'sweepAmount' | 'sweepRateHz' | null>(null);
  const liveReturnGain = useLiveDubParam('dub.returnGain', dubBusSettings.returnGain, undefined, heldLiveParam === 'returnGain');
  const liveSweepAmount = useLiveDubParam('dub.sweepAmount', dubBusSettings.sweepAmount, undefined, heldLiveParam === 'sweepAmount');
  // Moves modulate echo feedback constantly (every throw), so this follows the
  // performer the same way the Return Gain slider does.
  const liveEchoIntensity = useLiveDubParam('dub.echoIntensity', dubBusSettings.echoIntensity, undefined, heldLiveParam === 'echoIntensity');
  const liveSweepRateHz = useLiveDubParam(
    'dub.sweepRateHz', dubBusSettings.sweepRateHz, denormalizeSweepRate, heldLiveParam === 'sweepRateHz',
  );
  /** Pointer props that mark a live-row control as held for its drag. */
  const holdLiveParam = (key: NonNullable<typeof heldLiveParam>) => ({
    onPointerDown: () => setHeldLiveParam(key),
    onPointerUp: () => setHeldLiveParam((cur) => (cur === key ? null : cur)),
    onPointerCancel: () => setHeldLiveParam((cur) => (cur === key ? null : cur)),
  });
  const autoDubSettingsBtnRef = useRef<HTMLButtonElement | null>(null);

  // Derive current style. For presets with unique characterPreset values
  // (tubby/scientist/perry/madProfessor/jammy) the characterPreset alone
  // identifies the style. For 'custom' characterPreset, multiple styles map
  // here (Custom and Prince Jammy both have null/custom preset) — use the
  // persona to disambiguate between them.
  const currentStyle = resolveCurrentDubStyle(dubBusSettings.characterPreset, autoDubPersona);

  const channels = useMixerStore(s => s.channels);
  const setChannelDubSend = useMixerStore(s => s.setChannelDubSend);
  const setChannelDubReverbSend = useMixerStore(s => s.setChannelDubReverbSend);
  const setChannelDubSweepAmount = useMixerStore(s => s.setChannelDubSweepAmount);
  const patternIdx = useTrackerStore(s => s.currentPatternIndex);
  const pattern = useTrackerStore(s => s.patterns[patternIdx]);
  const { colorOf: channelColorOf } = useChannelColorOf();

  // Click-flash per channel (kept for visual feedback on Echo Throw fire).
  const [flashedChannel, setFlashedChannel] = useState<number | null>(null);
  // Tooltips instead of a reserved status line: the line held a row of
  // vertical space open at all times to describe one button occasionally.
  const { hoverProps, tooltip: moveTooltip, hide: hideTooltip } = useHoverTooltip();
  useEffect(() => {
    if (flashedChannel === null) return;
    const t = setTimeout(() => setFlashedChannel(null), 400);
    return () => clearTimeout(t);
  }, [flashedChannel]);

  // Auto-detected channel roles from the identity Auto Dub targets; the
  // tracker header chip reads the same hook.
  const autoRoles = useSongAutoRoles();

  /**
   * What to call each channel strip.
   *
   * The label was hardcoded `CH {i + 1}` and the real name lived only in the
   * tooltip, so the deck showed placeholders even after the tracker had named
   * the channels `Kick`, `Bass 1` and `Chords`. The mixer keeps its own names
   * and leaves them at `CH n` unless a user types one, so neither store alone
   * is the answer — see `lib/tracker/channelNames.ts`.
   */
  const channelLabels = useMemo(
    () => resolveChannelNames(
      channels.map(c => c?.name ?? null),
      pattern?.channels?.map(c => c?.name ?? null) ?? [],
    ),
    [channels, pattern],
  );
  useEffect(() => {
    const read = () => {
      // Same value = same state object, so this costs a render only when a
      // controller is actually plugged in or swapped.
      setActivePresetId(getDJControllerMapper().getPreset()?.id ?? null);
    };
    read();
    const t = setInterval(() => {
      if (document.hidden) return; // no UI to update in a hidden tab
      read();
    }, 500);
    return () => clearInterval(t);
  }, []);

  // Dub-hold state — sustained Echo Throw on a channel (one tap open for as
  // long as the toggle is on). Decoupled from the M/T/E/✦ row so the user
  // can leave a tap open while firing stabs.
  const [heldChannels, setHeldChannels] = useState<Set<number>>(new Set());
  const heldReleasers = useRef<Map<number, () => void>>(new Map());

  // Toggle state — click-once to activate, click-again to deactivate.
  // Separate from heldMoves (which are physical press-and-hold).
  const [toggledMoves, setToggledMoves] = useState<Set<string>>(new Set());
  const toggleDisposers = useRef<Map<string, () => void>>(new Map());

  // Persistent mic routing — microphone input wired into the dub bus input.
  // Separate from the Toast hold move (which does momentary mic + music ducking).
  const [micActive, setMicActive] = useState(false);
  const [micGain, setMicGain] = useState(0.8);

  /**
   * Touching a dub control IS the intent to dub, so arm the bus rather than
   * swallowing the gesture.
   *
   * Every dub control used to open with `if (!busEnabled) return;`. Clicking a
   * pad, a move or AutoDub with the bus off did nothing and said nothing —
   * reported 2026-09-22 ("i cant turn autodub off if dubbus is disabled, and
   * why can it even be enabled when dub bus is disabled?"). Disabling the
   * controls instead is worse: it makes the deck look broken and leaves
   * AutoDub unreachable from the state it is stuck in.
   *
   * Arming is a store write, and the bus graph is spliced by an effect on the
   * next commit, so an action fired in the same tick would reach a bus that is
   * not wired yet. `run` therefore executes immediately when the bus is
   * already on, and otherwise waits for `getActiveDubBus()` to appear before
   * running — bounded, so a bus that never comes up drops the action instead
   * of leaving a callback alive for ever.
   *
   * Returns true when the action ran synchronously, so callers that need a
   * handle back (a hold's gesture id) can tell the two cases apart.
   */
  const runWithBus = useCallback((action: () => void): boolean => {
    if (busEnabled && getActiveDubBus()) { action(); return true; }
    setDubBus({ enabled: true, characterPreset: dubBusSettings.characterPreset });
    let framesLeft = 30; // ~0.5s at 60Hz; the splice lands in one or two.
    const waitForBus = () => {
      if (getActiveDubBus()) { action(); return; }
      if (framesLeft-- <= 0) {
        console.warn('[DubDeck] bus did not come up; dropping the queued action');
        return;
      }
      requestAnimationFrame(waitForBus);
    };
    requestAnimationFrame(waitForBus);
    return false;
  }, [busEnabled, setDubBus, dubBusSettings.characterPreset]);

  /**
   * Bus audition (X6) — the releaser, held for as long as the button is.
   *
   * A ref rather than state for the releaser itself: it is an engine handle,
   * not something the view renders. The boolean beside it is what the button
   * lights up from.
   */
  const auditionReleaseRef = useRef<(() => void) | null>(null);
  const [auditioning, setAuditioning] = useState(false);

  const beginBusAudition = useCallback(() => {
    if (auditionReleaseRef.current) return;
    // Arm the bus first, like every other dub control — the audition used to
    // light up and do nothing when the bus was off, because `beginAudition`
    // handed back a no-op releaser that read as success.
    runWithBus(() => {
      const release = getActiveDubBus()?.beginAudition();
      if (!release) {
        // The bus declined: either it still cannot act, or no colour stage is
        // engaged to solo away. Say so rather than lighting a dead button.
        notify.info('Audition: no colour stage is engaged — nothing to solo away');
        return;
      }
      auditionReleaseRef.current = release;
      setAuditioning(true);
    });
  }, [runWithBus]);

  const endBusAudition = useCallback(() => {
    const release = auditionReleaseRef.current;
    auditionReleaseRef.current = null;
    setAuditioning(false);
    if (release) { try { release(); } catch { /* ok */ } }
  }, []);

  // An unmount mid-hold must not leave the colour switched off with nothing
  // left to switch it back on.
  useEffect(() => endBusAudition, [endBusAudition]);
  const micStreamRef = useRef<MediaStream | null>(null);
  const micTapRef = useRef<{ setGain(g: number): void; disconnect(): void } | null>(null);

  // Rate preset radio group — at most ONE rate preset active at a time.
  // Clicking a new rate deactivates the old one (restoring its saved rate)
  // before activating the new one. Clicking the active one turns it off.
  const [activeRatePreset, setActiveRatePreset] = useState<string | null>(null);
  const rateDisposer = useRef<(() => void) | null>(null);
  // Stable ref so the BPM-sync effect can read the current preset without
  // needing it in its dependency array (which would cause excessive re-runs).
  const activeRatePresetRef = useRef<string | null>(null);
  useEffect(() => { activeRatePresetRef.current = activeRatePreset; }, [activeRatePreset]);

  // Generic per-move "active hold" tracking — covers channel-scoped holds
  // (e.g. channelMute per channel) AND global holds (filterDrop, dubSiren,
  // tapeWobble, masterDrop, toast). Keyed by `${moveId}:${channelId ?? 'g'}`
  // so a single pointer press/release cycle maps cleanly to fire → dispose.
  /**
   * Held moves are owned by the GestureEngine, not by this component.
   *
   * These used to be disposer closures in a ref: when the component unmounted
   * or hot-reloaded, every releaser went with it and whatever was held — a
   * siren, a crush bass — kept sounding with nothing able to stop it. Reported
   * 2026-09-18 as "the siren and lots of other noise is lingering now", with
   * eight `holdStart dubSiren` in the log and no release.
   *
   * The engine outlives this component, so a transport stop, a panic, or the
   * unmount cleanup below can always let go. The map now holds gesture IDS.
   */
  const activeHolds = useRef<Map<string, string>>(new Map());
  /** Holds pressed while the bus was still arming, keyed like `activeHolds`. */
  const pendingHolds = useRef<Set<string>>(new Set());

  const [heldMoves, setHeldMoves] = useState<Set<string>>(new Set());

  // ── Active-fire animation state ───────────────────────────────────────────
  // Tracks ALL currently-firing moves (auto-dub, manual triggers, holds) so
  // buttons and faders animate while the move is alive. Keyed by
  // `moveId:channelId|g`. One-shots auto-expire after 400ms; held moves
  // clear on DubReleaseEvent.
  const [activeFires, setActiveFires] = useState<Set<string>>(new Set());
  const fireTimers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  // Map invocationId → moveKey so we can clear on release
  const invocationToKey = useRef<Map<string, string>>(new Map());

  useEffect(() => {
    const unsubFire = subscribeDubRouter((ev) => {
      const key = `${ev.moveId}:${ev.channelId ?? 'g'}`;
      setActiveFires(prev => new Set(prev).add(key));
      invocationToKey.current.set(ev.invocationId, key);

      // Clear any existing expiry timer for this key
      const existing = fireTimers.current.get(key);
      if (existing) { clearTimeout(existing); fireTimers.current.delete(key); }

      // One-shots (triggers) auto-expire after a 400 ms visual flash.
      // Holds stay lit until the release event arrives — and ONLY until then.
      // The timer used to run for holds too, so a hold driven from a MIDI
      // button, AutoDub or a lane lit for 400 ms and went dark while still
      // held: "buttons that should be held are not when activated via midi"
      // (2026-09-23). The event says which it is.
      if (ev.isHold) return;
      const t = setTimeout(() => {
        fireTimers.current.delete(key);
        setActiveFires(prev => { const n = new Set(prev); n.delete(key); return n; });
      }, 400);
      fireTimers.current.set(key, t);
    });
    const unsubRelease = subscribeDubRelease((ev) => {
      const key = invocationToKey.current.get(ev.invocationId);
      invocationToKey.current.delete(ev.invocationId);
      if (!key) return;
      // Clear the expiry timer and remove immediately
      const t = fireTimers.current.get(key);
      if (t) { clearTimeout(t); fireTimers.current.delete(key); }
      setActiveFires(prev => { const n = new Set(prev); n.delete(key); return n; });
    });
    return () => { unsubFire(); unsubRelease(); };
  }, []);

  /**
   * Is this move firing right now, on ANY channel?
   *
   * `activeFires` is keyed `moveId:channelId|g`, and the global move rows were
   * matching `moveId:g` only. AutoDub fires channel-scoped moves WITH a
   * channel — an `echoThrow` on channel 2 is `echoThrow:2` — so the performer
   * could work away and the buttons stayed dark, which read as "the AI is
   * doing nothing". Reported 2026-09-19 as "I see almost no action here".
   *
   * The button is the move, not the move-on-one-channel, so any channel counts.
   * (The per-channel grid below has always checked every channel; this is the
   * same idea for the rows that show one button per move.)
   */
  const isMoveFiring = useCallback((moveId: string): boolean => {
    const prefix = `${moveId}:`;
    for (const key of activeFires) {
      if (key.startsWith(prefix)) return true;
    }
    return false;
  }, [activeFires]);

  const releaseAllHeld = useCallback(() => {
    for (const release of heldReleasers.current.values()) {
      try { release(); } catch { /* ok */ }
    }
    heldReleasers.current.clear();
    setHeldChannels(new Set());
    // Held moves are gesture IDs now — the engine owns their lifetime.
    for (const id of activeHolds.current.values()) {
      try { endGesture(id); } catch { /* ok */ }
    }
    activeHolds.current.clear();
    setHeldMoves(new Set());
    // Also release all toggled moves
    for (const release of toggleDisposers.current.values()) {
      try { release(); } catch { /* ok */ }
    }
    toggleDisposers.current.clear();
    setToggledMoves(new Set());
    // Release active rate preset
    if (rateDisposer.current) {
      try { rateDisposer.current(); } catch { /* ok */ }
      rateDisposer.current = null;
    }
    setActiveRatePreset(null);
    // Release persistent mic tap
    if (micTapRef.current) {
      try { micTapRef.current.disconnect(); } catch { /* ok */ }
      micTapRef.current = null;
    }
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach(t => t.stop());
      micStreamRef.current = null;
    }
    setMicActive(false);
  }, []);

  useEffect(() => {
    // Tracker view is the only mount point for DubDeckStrip. PadGrid and
    // DJSamplerPanel also listen to `dub-panic` and call engine.dubPanic(),
    // but neither is mounted while the tracker is visible — so without this
    // handler the audio tail keeps running after KILL even though the
    // HOLD buttons visibly release.
    const handler = () => {
      releaseAllHeld();
      try { ensureDrumPadEngine().dubPanic(); } catch (e) { console.warn('[DubDeckStrip] dubPanic failed:', e); }
      // Do NOT disable the bus — KILL drains effects but keeps the deck open
      // so the performer can re-engage immediately without re-opening the strip.
      setArmed(false);
    };
    window.addEventListener('dub-panic', handler);
    return () => window.removeEventListener('dub-panic', handler);
  }, [releaseAllHeld, setArmed]);
  useEffect(() => {
    if (!busEnabled) releaseAllHeld();
  }, [busEnabled, releaseAllHeld]);
  useEffect(() => releaseAllHeld, [releaseAllHeld]);

  // Arming the bus with the Bus button expands the deck and disarming it collapses it (the button's handler below).
  // Nothing reacts to the bus becoming enabled: a restored project and AutoDub enable it after the first render, and
  // an effect on that state expanded the deck on every boot.

  // Opening the deck never changes editor fullscreen (owner 2026-12-27: "neither panel goes fullscreen").

  useEffect(() => {
    const engine = ensureDrumPadEngine();
    const bus = engine.getDubBus();
    // NOTE: DubRouter registration, cold-channel activation ownership, and the
    // initial setupDubBusWiring bootstrap now happen inside DrumPadEngine so
    // formats still receive dub routing before this view mounts. Keep this
    // best-effort re-run because the bus can be recreated mid-session.
    try {
      const mgr = getChannelRoutedEffectsManager(getToneEngine().masterEffectsInput);
      mgr.setupDubBusWiring(bus.inputNode, bus);
    } catch (e) {
      console.warn('[DubDeckStrip] setupDubBusWiring failed:', e);
    }
  }, []);

  // Master-insert TONE EQ — the bass shelf + mid scoop + stereo width spliced
  // into the master signal path between masterEffectsInput and blepInput, so
  // the BASS/MID/WIDTH sliders shape the WHOLE mix (dry + wet together),
  // matching real dub engineering where the master bus is EQ'd, not just the
  // return.
  //
  // Deliberately NOT a useEffect here any more. This component used to wire it
  // on `busEnabled` and unwire it on teardown, which made the splice live and
  // die with the component: on 2026-09-22 a user opened dev tools, the window
  // crossed the 768 px breakpoint, TrackerView swapped to MobileTrackerView,
  // this strip unmounted, and `unwireMasterInsert` pulled the master EQ out of
  // the signal path while the bus was still enabled with return_ at 0.750 —
  // "i got a lot more reverb etc all of a sudden". A layout change must never
  // alter the audio graph.
  //
  // The splice now belongs to the bus, keyed on whether the bus is ENABLED:
  // DrumPadEngine registers the endpoints once at bootstrap
  // (registerMasterInsertPoint) and DubBus re-derives the graph from its own
  // `enabled` flag. Do not reintroduce a mount-scoped effect for this.

  useEffect(() => {
    try {
      const bus = ensureDrumPadEngine().getDubBus();
      bus.setMasterChorus(masterChorus);
    } catch (e) {
      console.warn('[DubDeckStrip] setMasterChorus failed:', e);
    }
  }, [masterChorus]);

  useEffect(() => {
    try {
      const bus = ensureDrumPadEngine().getDubBus();
      bus.setClubSim(clubSim);
    } catch (e) {
      console.warn('[DubDeckStrip] setClubSim failed:', e);
    }
  }, [clubSim]);

  useEffect(() => {
    try {
      const bus = ensureDrumPadEngine().getDubBus();
      bus.setVinylLevel(vinylLevel);
    } catch (e) {
      console.warn('[DubDeckStrip] setVinylLevel failed:', e);
    }
  }, [vinylLevel]);

  // Tracker transport BPM — when the song BPM changes (F-command, tempo
  // tool), any active echoSyncDivision should re-derive echoRateMs so the
  // delay stays locked to the grid. Before G12 the rate was frozen at
  // division-selection time.

  // The store -> engine settings mirror used to live here, as a 100 ms
  // debounced effect that computed the BPM-synced echo rate and pushed the
  // whole settings object.
  //
  // It now belongs to DrumPadEngine (`startDubSettingsMirror`), for the same
  // reason the master-insert splice moved to DubBus: engine state must not
  // depend on a component being rendered. With it here, any layout that does
  // not mount this strip — the mobile tracker tree is exactly that — left the
  // bus never learning `enabled`, so the master insert never wired and the
  // user's saved settings were never applied.
  //
  // Do not reintroduce it. The engine also owns the BPM arithmetic now, which
  // is where it belonged: the rate the user picks is a DIVISION of the tempo,
  // and whether to sync at all depends on `bus.isRateOverridden()`.

  // The sidechain key (sidechainSource / sidechainChannelIndex) is applied by
  // DubBus.setSettings through SidechainSourceRouter, not by this view.

  useEffect(() => {
    return startDubRecorder();
  }, []);

  useEffect(() => {
    return subscribeDubRouter((ev) => {
      if (ev.channelId === undefined) return;
      setFlashedChannel(ev.channelId);
    });
  }, []);

  useEffect(() => {
    dubLanePlayer.setLane(pattern?.dubLane ?? null);
  }, [pattern]);

  // Time-mode rAF driver — row-mode lanes are driven by the tracker tick
  // loop in useTransportStore, but time-mode lanes (raw SID / SC68) have no
  // row tick. Poll song-time at rAF rate and forward to onTimeTick while the
  // active lane is time-indexed.
  useEffect(() => {
    if (pattern?.dubLane?.kind !== 'time') return;
    let rafId = 0;
    const tick = () => {
      rafId = requestAnimationFrame(tick);
      dubLanePlayer.onTimeTick(getSongTimeSec());
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [pattern]);

  const visibleChannelCount = dubVisibleChannelCount(pattern);
  // Whether ANY visible channel has a non-zero dub-send. This drives the
  // ALL / NONE button and the echo drain when the last send closes — for
  // those, any non-zero value is a send, the BLEED floor included.
  const anySend = channels.slice(0, visibleChannelCount).some(c => (c?.dubSend ?? 0) > 0);
  // Whether the bus is fed enough for a RETURN PROCESSOR to be heard. This is
  // the one that dims Wide / Ring / Liquid and shows "raise a CH send to
  // hear", and for it the BLEED floor is not a send: with BLEED on and
  // nothing raised, `anySend` was true, the hint never showed, and the moves
  // ran on near-silence (busInput 0.0077, 2026-09-23) and were reported dead.
  const anyAudibleSend = anySendAudible(channels.slice(0, visibleChannelCount).map(c => c?.dubSend));

  // Master send value — the max of all visible channel sends. Used as
  // the display/control value for the master fader.
  const masterSendValue = Math.max(
    0,
    ...channels.slice(0, visibleChannelCount).map(c => c?.dubSend ?? 0),
  );
  // Drain echo feedback when all channel sends go to 0 — prevents the
  // Space Echo (and other delay engines) from sustaining or growing
  // indefinitely via their feedback loops when there's no input signal.
  const prevAnySendRef = useRef(anySend);
  useEffect(() => {
    const wasActive = prevAnySendRef.current;
    prevAnySendRef.current = anySend;
    if (wasActive && !anySend && busEnabled) {
      try { ensureDrumPadEngine().getDubBus().drainEchoContent(); } catch { /* ok */ }
    }
  }, [anySend, busEnabled]);

  // Previously auto-seeded every channel's dubSend to 0.4 on bus-enable
  // for instant gratification. Removed — it turned "enable bus" into
  // "everything gets bathed in echo+spring" which drowned master insert
  // effects like JA Press. Bus now starts silent; user dials sends up
  // explicitly or uses HOLD / moves to open channel taps momentarily.

  // Ghost Bus (BLEED) is applied by the engine, not here: see
  // effectiveDubSend in lib/dub/sendAudibility.ts. This effect used to write
  // the floor into the mixer store, so BLEED only worked while this deck was
  // mounted and moved every closed fader to 1.5 %.

  const capturedRecently = lastCapturedAt !== null && (performance.now() - lastCapturedAt) < 300;

  // Apply a unified dub style — sets the bus character preset (sound) and AutoDub persona.
  // Does NOT auto-apply per-channel sends/FX — those are applied explicitly via ▶ audition
  // or the "Apply Sends" action. Auto-applying sends immediately on style change caused
  // the comb-sweep per-channel FX (sweepAmount 0.75, feedback 0.70) to start running on
  // all percussion channels instantly, sustaining tones from any existing echo tails.
  const applyStyle = useCallback((styleId: string) => {
    const style = DUB_STYLES.find(s => s.id === styleId) ?? CUSTOM_DUB_STYLE;
    // setDubBus with characterPreset applies all bus overrides (EQ, echo, spring, etc.)
    setDubBus({ characterPreset: style.characterPreset ?? 'custom' });
    setAutoDubPersona(style.personaId);
    setAutoDubIntensity(getPersona(style.personaId).intensityDefault);
  }, [setDubBus, setAutoDubPersona, setAutoDubIntensity]);

  // AutoDub toggle — enables/disables autonomous performer. Bus auto-enables.
  // Preserve characterPreset when enabling so the preset dropdown doesn't flip to Custom.
  const handleAutoDubToggle = useCallback(() => {
    setAutoDubPower(!autoDubEnabled);
  }, [autoDubEnabled]);

  // Audition the current style — applies channel sends (deferred from applyStyle to avoid
  // immediately triggering comb sweeps) THEN fires the signature move once.
  const auditionCurrentStyle = useCallback(() => {
    if (!busEnabled) setDubBus({ enabled: true, characterPreset: dubBusSettings.characterPreset });
    // Apply sends now that the user explicitly asked to hear this style
    if (currentStyle.characterPreset && currentStyle.characterPreset !== 'custom') {
      applyCharacterPresetSends(currentStyle.characterPreset);
    }
    const persona = getPersona(currentStyle.personaId);
    const disposer = fireDub(persona.signatureMove, undefined, persona.paramOverrides?.[persona.signatureMove] ?? {}, 'live');
    // Auto-dispose hold moves after 2 bars so the audition doesn't leave
    // channels permanently muted (ghostReverb mutes and never restores if
    // the disposer is thrown away).
    if (disposer) {
      const bpm = useTransportStore.getState().bpm || 120;
      const twoBarMs = (60000 / bpm) * 8;
      setTimeout(() => { try { disposer.dispose(); } catch { /* ok */ } }, twoBarMs);
    }
  }, [busEnabled, setDubBus, dubBusSettings.characterPreset, currentStyle]);

  // Apply default channel send levels for a named character preset. Called
  // when the user switches the STYLE selector — gives the bus signal to
  // process immediately without manual fader riding.
  const applyCharacterPresetSends = useCallback((presetKey: string) => {
    const preset = DUB_CHARACTER_PRESETS[presetKey as keyof typeof DUB_CHARACTER_PRESETS];
    if (!preset) return;
    const visible = dubVisibleChannelCount(pattern);
    const mixerState = useMixerStore.getState();
    for (let i = 0; i < visible; i++) {
      // The classifier first, the name only as a fallback. The classifier is
      // what every other part of the dub system targets on, and it works on
      // formats where the name slot holds the musician's greetings.
      const classified = autoRoles[i];
      const role = (classified && PRESET_SEND_ROLES.has(classified))
        ? classified
        : inferRoleFromName(channelLabels[i] ?? mixerState.channels[i]?.name ?? '');

      // Apply channel send level
      if (preset.defaultSendsByRole) {
        const sends = preset.defaultSendsByRole;
        const level = role != null ? (sends[role as keyof typeof sends] ?? sends.default) : sends.default;
        setChannelDubSend(i, level);
      }

      // Apply per-channel FX config (filter, reverb, sweep)
      if (preset.perChannelFxByRole) {
        const fxMap = preset.perChannelFxByRole;
        const cfg = (role != null ? fxMap[role as keyof typeof fxMap] : null) ?? fxMap.default;
        if (cfg) mixerState.applyChannelFxConfig(i, cfg);
      }
    }
  }, [pattern, setChannelDubSend, autoRoles, channelLabels]);

  // Sustained-hold channel tap. HOLD must work regardless of the channel's
  // current dubSend fader position — including 0 (no send). We drive the
  // mixer's dubSend directly: HOLD pushes to 1.0 (activates the worklet
  // slot via setChannelDubSend's lazy activation); release restores the
  // prior fader value. Using bus.openChannelTap on top wouldn't help at
  // send=0 because the per-channel tap GainNode only gets registered with
  // DubBus *after* _activateDubChannel completes asynchronously — racey
  // and silent on a cold channel.

  const toggleHold = useCallback((channelId: number) => {
    const isHeld = heldReleasers.current.has(channelId);
    if (isHeld) {
      const release = heldReleasers.current.get(channelId);
      heldReleasers.current.delete(channelId);
      setHeldChannels(prev => { const n = new Set(prev); n.delete(channelId); return n; });
      try { release?.(); } catch { /* ok */ }
    } else {
      heldReleasers.current.set(channelId, holdChannelSend(channelId));
      setHeldChannels(prev => new Set(prev).add(channelId));
    }
  }, []);

  // Trigger handler — single click fires one-shot.
  const fireTrigger = useCallback((moveId: string, channelId?: number) => {
    runWithBus(() => { fireDub(moveId, channelId); });
  }, [runWithBus]);

  // Hold handlers — pointerdown starts the move, pointerup/pointercancel/
  // pointerleave releases it. Proper press-and-hold (not click-to-toggle),
  // matching physical instrument gesture.
  const holdStart = useCallback((moveId: string, channelId?: number) => {
    const key = `${moveId}:${channelId ?? 'g'}`;
    if (activeHolds.current.has(key)) { console.warn(`[DubDeck] holdStart ${moveId} ignored — already active in map`); return; }
    // The button lights up now, even when the bus still has to come up, so a
    // press never looks ignored. `pendingHolds` is what lets a pointerup that
    // arrives first cancel a start that has not happened yet — without it, a
    // quick tap on a cold bus would begin a gesture with nothing left to end
    // it, which is a move held for ever.
    pendingHolds.current.add(key);
    setHeldMoves(prev => new Set(prev).add(key));
    runWithBus(() => {
      if (!pendingHolds.current.delete(key)) return; // released before it started
      // holdMs 0 = held until released. The engine keeps it in flight and it
      // shows up in `activeGestures()`, so a panic or a transport stop can reach
      // it — which a disposer closed over in this component never could.
      const id = beginGesture({
        moveId,
        channelId,
        holdMs: 0,
        bpm: getActiveBpm(),
        source: 'live',
      });
      console.log(`[DubDeck] holdStart ${moveId} → gesture ${id}`);
      activeHolds.current.set(key, id);
    });
  }, [runWithBus]);

  const holdEnd = useCallback((moveId: string, channelId?: number) => {
    const key = `${moveId}:${channelId ?? 'g'}`;
    // Cancel a start still waiting on the bus, so the release is never lost
    // between the press and the bus coming up.
    const wasPending = pendingHolds.current.delete(key);
    const id = activeHolds.current.get(key);
    if (!id) {
      if (wasPending) setHeldMoves(prev => { const n = new Set(prev); n.delete(key); return n; });
      return;
    }
    activeHolds.current.delete(key);
    setHeldMoves(prev => { const n = new Set(prev); n.delete(key); return n; });
    try { endGesture(id); } catch { /* ok */ }
  }, []);

  /**
   * Click a latching move on, click it off.
   *
   * Mute is the one move nobody wants to keep a finger on: "i have to click
   * the mute buttons many times for them to stick ... and i cant get back
   * audio when i unmute" (2026-09-24). It is still a HOLD underneath — the
   * same gesture, the same restore on release — so this only decides who ends
   * it: the next click rather than the pointer coming up.
   *
   * Reuses `holdStart`/`holdEnd`, so the lamp set, the bus wait and the
   * cleanup on unmount all behave exactly as they do for a held move.
   */
  const latchToggle = useCallback((moveId: string, channelId?: number) => {
    const key = `${moveId}:${channelId ?? 'g'}`;
    if (activeHolds.current.has(key) || pendingHolds.current.has(key)) holdEnd(moveId, channelId);
    else holdStart(moveId, channelId);
  }, [holdStart, holdEnd]);

  /**
   * Pointer props for a press-and-hold move button.
   *
   * Every hold site used to inline this, and each one called
   * `releasePointerCapture` UNGUARDED before `holdEnd`:
   *
   *     onPointerUp={(e) => { e.currentTarget.releasePointerCapture(e.pointerId); holdEnd(id); }}
   *
   * `releasePointerCapture` throws `NotFoundError` when the capture is already
   * gone, and that exception skipped `holdEnd` — so the move stayed held with
   * nothing left to release it. Reported 2026-09-21 as crushBass sticking on
   * from a single click; it can bite any hold button.
   *
   * So: release defensively, end the hold unconditionally, and treat
   * `lostpointercapture` as a release too — that is the one event that fires
   * when the capture disappears without a pointerup, which is exactly the case
   * the old code could not survive.
   *
   * One implementation for all four call sites, because the same fault was
   * copied into each of them.
   */
  const holdButtonProps = useCallback((moveId: string, channelId?: number) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* capture optional */ }
      holdStart(moveId, channelId);
    },
    onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
      try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* already released */ }
      holdEnd(moveId, channelId);
    },
    onPointerCancel: (e: React.PointerEvent<HTMLButtonElement>) => {
      try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* already released */ }
      holdEnd(moveId, channelId);
    },
    onLostPointerCapture: () => holdEnd(moveId, channelId),
  }), [holdStart, holdEnd]);

  // Nothing this deck is holding may outlive the deck. Without this, a view
  // change or a hot reload left the held move sounding for ever.
  useEffect(() => {
    const held = activeHolds.current;
    return () => {
      for (const id of held.values()) {
        try { cancelGesture(id, 'cancelled'); } catch { /* ok */ }
      }
      held.clear();
    };
  }, []);

  // Toggle handler — click once to activate, click again to deactivate.
  const handleToggle = useCallback((moveId: string) => {
    if (toggleDisposers.current.has(moveId)) {
      // Currently active — deactivate. Never gated on the bus: a move that is
      // already running must always be stoppable, whatever the bus is doing.
      const release = toggleDisposers.current.get(moveId)!;
      toggleDisposers.current.delete(moveId);
      setToggledMoves(prev => { const n = new Set(prev); n.delete(moveId); return n; });
      try { release(); } catch { /* ok */ }
    } else {
      // Not active — activate (fire as hold, store disposer), arming the bus
      // if it is off.
      runWithBus(() => {
        const disp = fireDub(moveId, undefined);
        if (disp) {
          toggleDisposers.current.set(moveId, () => disp.dispose());
          setToggledMoves(prev => new Set(prev).add(moveId));
        }
      });
    }
  }, [runWithBus]);

  /**
   * A latched move only hears the mode it was fired with.
   *
   * Sub Harmonic runs one of two engines — the triggered pulse or the
   * continuous bed — and the router picks that at fire time from the bus
   * setting. Nothing re-read it afterwards, so changing the SUB select while
   * the button was already on left the OLD generator running: switching to Bed
   * mid-Pulse gave you both, or Bed silently doing nothing, depending on which
   * way round you went (reported 2026-10-01).
   *
   * Re-firing on change makes the select mean what it looks like it means. The
   * alternative — leaving it to the performer to toggle off and on again — puts
   * a hidden double-tap between the control and its effect, which is the same
   * class of "the control says one thing and does another" that has cost this
   * deck most of its debugging.
   *
   * Every other move reads one set of parameters, so this is deliberately the
   * only move with a re-fire path. If a second mode-selectable move appears it
   * belongs here too, and belongs here as a list rather than a special case.
   */
  const subHarmonicModeRef = useRef(dubBusSettings.subHarmonicMode);
  useEffect(() => {
    const previous = subHarmonicModeRef.current;
    if (previous === dubBusSettings.subHarmonicMode) return;
    subHarmonicModeRef.current = dubBusSettings.subHarmonicMode;
    for (const moveId of MODE_LATCHED_MOVES) {
      const release = toggleDisposers.current.get(moveId);
      if (!release) continue; // not latched on — nothing running to replace
      toggleDisposers.current.delete(moveId);
      try { release(); } catch { /* ok */ }
      const disp = fireDub(moveId, undefined);
      if (disp) toggleDisposers.current.set(moveId, () => disp.dispose());
    }
    // `toggledMoves` is deliberately not a dependency: this must fire on the
    // MODE changing only. Reading it here would re-fire whenever the set object
    // is replaced, including by this very effect's own bookkeeping.
  }, [dubBusSettings.subHarmonicMode]);

  // Persistent mic toggle — connects mic into the dub bus input until toggled off.
  const toggleMic = useCallback(async () => {
    if (micActive) {
      micTapRef.current?.disconnect();
      micTapRef.current = null;
      micStreamRef.current?.getTracks().forEach(t => t.stop());
      micStreamRef.current = null;
      setMicActive(false);
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      notify.error('Mic not supported in this browser');
      return;
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: false },
      });
    } catch {
      notify.error('Mic permission denied — allow mic access and try again');
      return;
    }
    try {
      const bus = ensureDrumPadEngine().getDubBus();
      const ctx = bus.inputNode.context as AudioContext;
      const src = ctx.createMediaStreamSource(stream);
      micStreamRef.current = stream;
      micTapRef.current = bus.connectMicInput(src, micGain);
      setMicActive(true);
    } catch (e) {
      stream.getTracks().forEach(t => t.stop());
      notify.error('Failed to connect mic to dub bus');
      console.warn('[DubDeckStrip] mic tap failed:', e);
    }
  }, [micActive, micGain]);

  // Rate preset radio handler — mutual exclusion: only one active at a time.
  const handleRatePreset = useCallback((moveId: string) => {
    if (activeRatePreset === moveId) {
      // Same preset — deactivate (restores previous rate)
      rateDisposer.current?.();
      rateDisposer.current = null;
      setActiveRatePreset(null);
    } else {
      // Different preset — deactivate current first, then activate new one
      if (rateDisposer.current) {
        try { rateDisposer.current(); } catch { /* ok */ }
        rateDisposer.current = null;
      }
      runWithBus(() => {
        const disp = fireDub(moveId, undefined);
        if (disp) {
          rateDisposer.current = () => disp.dispose();
          setActiveRatePreset(moveId);
        }
      });
    }
  }, [runWithBus, activeRatePreset]);

  /**
   * Is this move firing — on THIS channel when one is named?
   *
   * `isMoveFiring` deliberately answers for any channel: a global move button
   * stands for the move itself, and AutoDub firing `echoThrow` on channel 2
   * should light it. A controller's select row is the opposite case — eight
   * buttons, one per channel — and all eight lighting because one fired would
   * be worse than none lighting at all.
   */
  /**
   * The channels an op fires on, and what to call them.
   *
   * Recomputed per render rather than memoised on `opTarget` alone: the target
   * EXPIRES, so a memo keyed on the target would keep claiming a channel long
   * after the deck should have fallen back to all of them.
   */
  const targetChannels = resolveDubTarget(opTarget, visibleChannelCount, performance.now());
  const targetLabel = describeDubTarget(opTarget, visibleChannelCount, performance.now());

  /**
   * Light the controller's buttons to match the deck.
   *
   * The surface has no RGB, so a lamp cannot say WHICH move a button carries —
   * but it can say whether it is on, and that is what changes mid-take. A
   * latched toggle reads steady, a hold blinks while it is down. Muted
   * channels come out of the held set, because a channel mute IS a held move.
   *
   * Driven from here because this is where the deck's state lives; the hook
   * only diffs it and sends.
   */
  const mutedChannels = useMemo(() => {
    const muted = new Set<number>();
    for (const key of heldMoves) {
      const [moveId, channel] = key.split(':');
      if (moveId === 'channelMute' && channel !== 'g') muted.add(Number(channel));
    }
    return muted;
  }, [heldMoves]);

  const lampState = useMemo(() => ({
    toggled: toggledMoves,
    held: heldMoves,
    activeRatePreset,
    mutedChannels,
    armed,
  }), [toggledMoves, heldMoves, activeRatePreset, mutedChannels, armed]);

  useControllerLamps(lampState, deckLayer, busEnabled);

  /** Every channel's dub send, for the controller layout's faders to ride. */
  const channelSends = useMemo(() => channels.map(c => c?.dubSend ?? 0), [channels]);

  const isMoveFiringOn = useCallback((moveId: string, channelId?: number): boolean => (
    channelId === undefined ? isMoveFiring(moveId) : activeFires.has(`${moveId}:${channelId}`)
  ), [isMoveFiring, activeFires]);

  /**
   * The deck's handlers, handed to the controller-shaped deck as they are.
   *
   * Not re-implementations: the very same callbacks the generic deck's
   * buttons call. A shape is a layout, and a layout must not be able to
   * change what a button does.
   */
  const deckApi = useMemo<DubDeckControlApi>(() => ({
    fireTrigger,
    holdButtonProps,
    holdStart,
    holdEnd,
    latchToggle,
    handleToggle,
    handleRatePreset,
    setArmed,
    setChannelSend: setChannelDubSend,
    // The master fader writes every channel, exactly as the master card's
    // fader does — one control, one behaviour, whichever layout draws it.
    setMasterSend: (v: number) => {
      // One action, not a loop: moving the master is one gesture. The loop
      // was sixteen dispatches per drag frame and made the fader laggy
      // (2026-09-23).
      useMixerStore.getState().setAllChannelDubSends(v);
    },
    setBusParam: (field: string, value: number) =>
      setDubBus({ [field]: value, characterPreset: 'custom' }),
  }), [fireTrigger, holdButtonProps, holdStart, holdEnd, latchToggle, handleToggle, handleRatePreset, setArmed,
       setChannelDubSend, visibleChannelCount, setDubBus]);

  /**
   * One channel strip.
   *
   * A FUNCTION, not inline markup, because two layouts place a strip in two
   * different ways. The deck's own layout flows them in a row; the
   * controller layout puts each one in ITS OWN FADER COLUMN, because on the
   * device a channel is one column — the button above it, the fader, and the
   * mute below all share it. "the channel slider boxes and the buttons needs
   * to be equally wide for the layout to work" (2026-09-23), and the only way
   * that holds is if the strip sits in the same grid as the buttons rather
   * than in a flex row beside it.
   */
  /**
   * A move button's class and colours in one spread.
   *
   * The hue is an inline style because it resolves from the theme at runtime;
   * everything else is identical on every button. See `moveButtonStyle`.
   */
  const schoolCue = useDubStore((st) => st.schoolCueMoveId);
  const moveButtonProps = (color: MoveColor, active: boolean, extra = '', size: 'md' | 'sm' = 'md', moveId?: string) => {
    const s = moveButtonStyle(color, active, size);
    const cued = moveId !== undefined && moveId === schoolCue ? ' ring-2 ring-accent-highlight' : '';
    return { className: `${s.className} ${extra}${cued}`, style: s.style };
  };

  // A song with no separate channel outputs feeds every channel send through the whole mix.
  const sendsFeedWholeMix = getActiveDubBus()?.hasUsableWholeMixFallback() ?? false;
  const renderChannelCard = (i: number, widthClass = 'w-36 shrink-0') => {
          const ch = channels[i];
          const dubSend = ch?.dubSend ?? 0;
          const hasDubSend = dubSend > 0;
          const isHeld = heldChannels.has(i);
          const isFlashed = i === flashedChannel;
          /** Is this the channel the shared op panel is aimed at? */
          const isTarget = isDubTargetChannel(opTarget, i, visibleChannelCount, performance.now());
          const channelFiring = CHANNEL_OPS.some(op => activeFires.has(`${op.moveId}:${i}`));
          return (
            <div
              key={i}
              className={
                // w-24 rather than min-w-[64px]: the card was content-sized, so the widest
                // child set its width. The Rvb/Swp row's two range inputs have an
                // intrinsic ~129px each, which made every channel card 280px and pushed
                // the instrument list off screen. A fixed width lets the sliders shrink
                // (with min-w-0 on their columns) and keeps all channels uniform.
                // Row, not column: the fader sits BESIDE the button stack rather than
                // under it, which gives back the fader's 80px plus its readout on every
                // channel. w-56: three full-size op buttons across plus the 16px
                // fader. Nine ops in one column ran ~600px tall and the deck
                // clipped every card; a 3x3 grid is three rows.
                // w-36 (144 px), down from w-56 (224 px). The card was 224
                // because three full-size op buttons across set its width;
                // with the ops gone it is sized by what a desk channel
                // actually has. 144 px is what a channel gets in the
                // controller layout's fader zone — 2 of the descriptor's 22
                // grid units across an 18-unit bank — so the strip finally
                // fits the shape of the hardware.
                //   16 px padding + 10 px gap + 28 px readout column
                //   leaves 90 px for the name, the selects and the sends.
                // The width is the CALLER's, because a strip has two homes.
                // The deck's own layout flows strips in a row and gives them a
                // fixed 144 px. The controller layout puts each strip in its
                // fader's own grid column, where it must fill that column
                // exactly — a channel is one column on the device, and the
                // button above it and the mute below it share it.
                `flex flex-col items-stretch gap-0.5 px-1.5 py-0.5 rounded border ${widthClass} transition-colors ` +
                (channelFiring || isFlashed
                  ? 'bg-accent-primary/15 border-accent-primary'
                  : isHeld
                    ? 'bg-accent-primary/10 border-accent-primary'
                    : hasDubSend
                      ? 'bg-dark-bg border-dark-borderLight'
                      : 'bg-dark-bgTertiary border-dark-border')
              }
            >
              {/* Left column: label + ops + hold — matches master column */}
              {/* One column: selects on top, then knob and sends BESIDE the fader, then Aim.
                  The selects and Aim take the whole strip width: beside the fader they had
                  about 30 px in a 9-column controller deck at a 1000 px panel, so a bitmap
                  font showed only the chevron and "Aim" ran into the readout (2026-12-27). */}
              {/* No name headline: the channel name is the role word, which the
                  role dropdown below already shows (owner 2026-12-05). */}
              {/* Role and filter STACK. They shared a row while the card was
                  224 px wide; at 144 px that is 43 px each and "Filter off"
                  does not fit in it. One row fewer mattered when nine op
                  buttons set the height — they are gone, so the room is
                  there. */}
              <div className="flex flex-col gap-1 w-full">
              {/* Role override — dim = auto (classifier), amber = locked by user */}
              {(() => {
                const userRole = ch?.dubRole ?? null;
                const autoRole = autoRoles[i] ?? null;
                return (
                  <CustomSelect
                    value={userRole ?? ''}
                    onChange={(v) => setChannelRole(i, v || null)}
                    options={[
                      { value: '', label: channelRoleLabel(null, autoRole) },
                      ...DUB_ROLE_OPTIONS,
                    ]}
                    className={
                      'flex-1 min-w-0 text-[8px] font-mono rounded border ' +
                      (userRole === 'empty'
                        ? 'bg-accent-error/20 border-accent-error text-accent-error'
                        : userRole
                          ? 'bg-accent-primary/20 border-accent-primary text-accent-primary'
                          : 'bg-dark-bgTertiary border-dark-border text-text-muted')
                    }
                    title={
                      userRole === 'empty'
                        ? `Ch ${i + 1} — excluded from AutoDub (no moves will target this channel)`
                        : `Ch ${i + 1} role — classifier says "${autoRole ?? '?'}". Override locks AutoDub targeting.`
                    }
                    disabled={!busEnabled}
                  />
                );
              })()}
              {/* Per-channel sound-shaping slot on the send */}
              <ChannelShapeSelect channel={i} disabled={!busEnabled} />
              </div>
              <div className="flex flex-row items-stretch gap-1.5 flex-1 min-h-0">
              {/* [&_.knob-value]:!min-w-0: the value keeps 50px (index.css), wider than this column, so "50%" stood
                  right of the knob's middle.
                  !w-full: the knob box is max-content wide inline, which ran its label over the fader.
                  !min-w-0: its least width of 60px lay 4px over the fader in a 76px card (measured). */}
              <div className={`flex flex-col items-center gap-1 flex-1 min-w-0 [&_.knob-container]:!w-full [&_.knob-container]:!min-w-0 [&_.knob-value]:!min-w-0 ${DECK_KNOB_TIGHT}`}>
              {/* Shaping parameter (Amount while Off) + reverb send + sweep */}
              {(() => {
                const reverbSend = ch?.dubReverbSend ?? 0;
                const sweepAmt = ch?.dubSweepAmount ?? 0;
                return (
                  <>
                    <ChannelShapeKnob channel={i} disabled={!busEnabled} />
                    {/* min-w-0 on both columns: a flex child defaults to
                        min-width:auto, so the range inputs' intrinsic ~129px
                        each became the floor for this row and set the whole
                        channel card to 280px. Every other control in the card
                        is 74px or less. */}
                    {/* !h-3.5 on the sliders: a plain h-3 lost to `input[type="range"] { height: 20px }` in index.css
                        (element and attribute beat one class), so each row was 20px where 12 was counted.
                        The caption stands over its slider: beside it the slider was 19px wide in a 1012px column,
                        for a 16px thumb (measured in the page 2026-12-28), so it could not be set. */}
                    <div className="flex flex-col gap-0.5 w-full">
                      <div className="flex flex-col items-center w-full min-w-0">
                        <span className="text-[9px] leading-none text-text-muted">Rvb</span>
                        <input
                          type="range" min={0} max={1} step={0.01}
                          value={reverbSend}
                          onChange={(e) => setChannelDubReverbSend(i, Number(e.target.value))}
                          className="w-full min-w-0 !h-3.5 m-0 accent-accent-primary"
                          disabled={!busEnabled}
                          title={`Ch ${i + 1} dry spring reverb send ${Math.round(reverbSend * 100)}% — bypasses echo, feeds spring directly`}
                        />
                      </div>
                      <div className="flex flex-col items-center w-full min-w-0">
                        <span className="text-[9px] leading-none text-text-muted">Swp</span>
                        <input
                          type="range" min={0} max={1} step={0.01}
                          value={sweepAmt}
                          onChange={(e) => setChannelDubSweepAmount(i, Number(e.target.value))}
                          className="w-full min-w-0 !h-3.5 m-0 accent-accent-primary"
                          disabled={!busEnabled}
                          title={`Ch ${i + 1} per-channel comb sweep ${Math.round(sweepAmt * 100)}%`}
                        />
                      </div>
                    </div>
                  </>
                );
              })()}
              {/* The ops are NOT here any more.
                  A desk has one set of effect controls and N channel strips:
                  the effects are on aux sends, so a channel is in the echo
                  because its SEND is open. Stamping the whole rack onto every
                  channel drew 72 buttons on an eight-channel song — "we have
                  all these per channel buttons i have never seen a real mixing
                  desk have that like that" (2026-09-23). They live once now,
                  in the shared op panel, and act on the channel your hand is
                  on. HOLD went with them; sustained dubbing is a bus gesture
                  aimed at a target, not a per-channel switch. */}
              </div>
              {/* Right column: fader fills the stack's height, readout under it */}
              <div className="flex flex-col items-center gap-1 shrink-0 min-h-0">
              {/* flex-1 min-h-0 box: the fader is a flex child, so without a
                  growing box to fill it shrinks to nothing instead of matching
                  the button stack. */}
              <div className="flex-1 min-h-0 flex items-stretch">
              <Fader
                value={dubSend}
                size="md"
                fillHeight
                color="accent-primary"
                fillColor={channelColorOf(i, pattern?.channels[i]?.color)}
                onChange={(v) => {
                  // A hand on the fader aims the op panel at that channel.
                  // This is how the desk answers "which channel" — the same
                  // gesture a touch-sensitive controller reports natively.
                  touchOpTarget(i);
                  setChannelDubSend(i, v);
                }}
                title={`Ch ${i + 1} dub send — ${Math.round(dubSend * 100)}%. Drag vertically; double-click for full send. Riding this also aims the op panel at this channel, as putting a hand on a desk fader does.${sendsFeedWholeMix ? ' This song has no separate channel outputs, so the send takes the whole mix.' : ''}`}
                disabled={!busEnabled}
                doubleClickValue={1}
                paramKey={`dub.channelSend.ch${i}`}
              />
              </div>
              <span className="w-7 text-center tabular-nums text-[9px] font-mono text-text-secondary leading-none">
                {Math.round(dubSend * 100)}%
              </span>
              </div>
              </div>
              <Button
                size="sm"
                fullWidth
                variant={isTarget || isHeld ? 'primary' : 'default'}
                aria-pressed={isTarget}
                onClick={() => (isTarget ? clearOpTarget() : touchOpTarget(i))}
                title={isTarget
                  ? `Ch ${i + 1} is what the op panel will act on — click to go back to all channels`
                  : `Aim the op panel at Ch ${i + 1}. Touching this channel's fader does the same, as it does on a desk.`}
                disabled={!busEnabled}
              >
                Aim
              </Button>
            </div>
          );
  };

  /**
   * The ninth column: the master send.
   *
   * On the device the master fader sits to the RIGHT of the eight channel
   * faders, at x 16, with its own button under it — a ninth column of the same
   * width as the other eight. So it is a STRIP like the others, not the wide
   * card the deck's own layout draws.
   *
   * It carries no op grid. Three full-size buttons across do not fit 145 px,
   * and the per-channel ops are not on this layer of the hardware anyway —
   * they belong on Layer B's button row, which is eight buttons for the eight
   * ops. Until that lands, the deck's own layout is where they live.
   */
  const renderMasterStrip = (widthClass = 'w-36 shrink-0') => (
    <div
      className={
        `flex flex-col items-center gap-1 px-1 py-0.5 rounded border ${widthClass} ` +
        'bg-dark-bgSecondary border-accent-primary/40 min-h-0'
      }
    >
      {/* ONE column: the buttons stack on top and the fader takes everything
          left. The master had its controls in a left column beside the fader,
          like a channel card, but it is the ninth COLUMN of the device and a
          column is one thing wide. */}
      <span className="text-xs font-bold text-accent-primary leading-none">MASTER</span>
      {/* Narrow sides: "Aim all" is 56 px in the page's type and the column is 76 px at the deck's least width. */}
      <Button
        size="sm"
        fullWidth
        className="!px-0.5"
        variant={targetChannels.length === 1 ? 'primary' : 'default'}
        aria-pressed={targetChannels.length === 1}
        onClick={() => clearOpTarget()}
        title={targetChannels.length === 1
          ? `The ops act on ${targetLabel}. Click to act on every channel again.`
          : 'The ops act on every channel. Ride a channel fader, or press its AIM, to aim at one.'}
      >
        {/* Short: "All channels" is wider than a ninth of the device in a bitmap font. */}
        {targetChannels.length === 1 ? `Aim ${targetChannels[0] + 1}` : 'Aim all'}
      </Button>
      <Button
        size="sm"
        fullWidth
        variant={anySend ? 'primary' : 'default'}
        aria-pressed={anySend}
        onClick={() => {
          const to = anySend ? 0 : 1.0;
          useMixerStore.getState().setAllChannelDubSends(to);
        }}
        title={anySend ? 'Zero all channel sends' : 'Set all channel sends to 100%'}
        disabled={!busEnabled}
      >
        {anySend ? 'None' : 'All'}
      </Button>
      <div className="flex-1 min-h-0 flex items-stretch">
        <Fader
          value={masterSendValue}
          size="md"
          fillHeight
          color="accent-primary"
          onChange={(v) => {
            useMixerStore.getState().setAllChannelDubSends(v);
          }}
          title={`Master dub send — ${Math.round(masterSendValue * 100)}%. Sets all channel sends simultaneously.`}
          disabled={!busEnabled}
          doubleClickValue={1}
        />
      </div>
      <span className="w-7 text-center tabular-nums text-[9px] font-mono text-accent-primary leading-none">
        {Math.round(masterSendValue * 100)}%
      </span>
    </div>
  );

  /**
   * The deck's channel strip — the master card plus one card per channel.
   *
   * Built as a VALUE rather than written inline, because two layouts place
   * it in two different places: the deck's own layout puts it under the
   * move rows, and the controller layout puts it in the fader zone of the
   * panel, where the hardware's faders and select row are.
   *
   * The controller layout used to draw its own bare faders and Mute row
   * there instead. Those are what the hardware has, but they are a
   * downgrade from what the deck has — no role or filter select, no reverb
   * or sweep send, one op instead of nine. One card, two homes.
   */
  const channelStrip = (<>
      {/* Channel strips — classic mixer-desk layout. Each channel is a
          vertical column: label → op buttons stacked → HOLD → vertical
          fader → send % readout. Horizontal scroll if the pattern has
          more channels than fit. */}
      {/* items-start, not items-stretch: stretching forced every card to the
          row's height, which was shorter than the button stack needed, so HOLD
          rendered outside the card's own border. Cards size to their content;
          the fader still fills the card because the CARD stretches its two
          columns. */}
      {/* scrollbar-hidden: a horizontal scrollbar track adds height in flow, so
          the deck grew whenever the row overflowed (DUB-DECK-PT-3). */}
      <div className="flex items-start gap-2 overflow-x-auto scrollbar-hidden pt-1.5">
        {/* Master send — scales all channel sends at once */}
        <div
          className={
            'flex flex-row items-stretch gap-2.5 px-2 py-1.5 rounded border w-56 shrink-0 ' +
            'bg-dark-bgSecondary border-accent-primary/40'
          }
        >
          {/* Left column: label + ops + hold — must match channel columns */}
          <div className="flex flex-col items-center gap-1.5 flex-1 min-w-0">
          <span className="text-xs font-bold text-accent-primary leading-none">MASTER</span>
          {/* What the ops below are about to hit.
              The target is invisible otherwise, and then aiming an op is a
              guess — the one risk the design names as fatal to the idea.
              Click to go back to every channel. */}
          <Button
            size="sm"
            fullWidth
            variant={targetChannels.length === 1 ? 'primary' : 'default'}
            aria-pressed={targetChannels.length === 1}
            onClick={() => clearOpTarget()}
            title={targetChannels.length === 1
              ? `The ops act on ${targetLabel}. Click to act on every channel again.`
              : 'The ops act on every channel. Ride a channel fader, or press its AIM, to aim at one.'}
          >
            {targetLabel}
          </Button>
          {/* Same skeleton as a channel card: where a channel has its role
              and filter selects, the master has ALL / NONE. The fader column
              on the right is then identical to a channel's. */}
          <Button
            size="sm"
            fullWidth
            variant={anySend ? 'primary' : 'default'}
            aria-pressed={anySend}
            onClick={() => {
              if (anySend) {
                useMixerStore.getState().setAllChannelDubSends(0);
              } else {
                useMixerStore.getState().setAllChannelDubSends(1.0);
              }
            }}
            title={anySend ? 'Zero all channel sends' : 'Set all channel sends to 100%'}
            disabled={!busEnabled}
          >
            {anySend ? 'None' : 'All'}
          </Button>
          {/* The Rvb / Swp row a channel card has here, as an invisible copy
              of the same markup: the master's grid then lands on exactly the
              channels' line and the card is exactly their height. A margin
              guessed at that row's height left a gap under the master card
              (2026-09-23). */}
          <div className="flex gap-1 w-full invisible" aria-hidden="true">
            <div className="flex flex-col items-center flex-1 min-w-0">
              <span className="text-[7px] text-text-muted">Rvb</span>
              <input type="range" className="w-full" tabIndex={-1} readOnly value={0} />
            </div>
            <div className="flex flex-col items-center flex-1 min-w-0">
              <span className="text-[7px] text-text-muted">Swp</span>
              <input type="range" className="w-full" tabIndex={-1} readOnly value={0} />
            </div>
          </div>
          {/* 3x3: eight ops + HOLD. A column of nine full-size buttons was
              the whole reason the deck did not fit — see colorClasses. */}
          <div className="grid grid-cols-3 gap-1 w-full">
          {CHANNEL_OPS.map((op) => {
            const masterKey = `${op.moveId}:master`;
            const active = heldMoves.has(masterKey) || CHANNEL_OPS.some(
              () => Array.from({ length: visibleChannelCount }, (_, i) => `${op.moveId}:${i}`).some(k => activeFires.has(k))
            );
            // A latching move is still a hold; the next CLICK ends it rather
            // than the pointer coming up.
            const latches = isLatchingMove(op.moveId);
            const isHold = op.kind === 'hold' && !latches;
            return (
              <button
                key={op.moveId}
                {...moveButtonProps(op.color, active, 'w-full text-center', 'md', op.moveId)}
                onClick={isHold ? undefined : () => {
                  if (latches) {
                    for (const ch of targetChannels) latchToggle(op.moveId, ch);
                    return;
                  }
                  for (const ch of targetChannels) fireTrigger(op.moveId, ch);
                }}
                {...(isHold ? {
                  // Master fires the move on every channel, so release the
                  // capture once and end each channel's hold unconditionally.
                  onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
                    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* optional */ }
                    for (const ch of targetChannels) holdStart(op.moveId, ch);
                  },
                  onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
                    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* already released */ }
                    for (const ch of targetChannels) holdEnd(op.moveId, ch);
                  },
                  onPointerCancel: (e: React.PointerEvent<HTMLButtonElement>) => {
                    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* already released */ }
                    for (const ch of targetChannels) holdEnd(op.moveId, ch);
                  },
                  onLostPointerCapture: () => {
                    for (const ch of targetChannels) holdEnd(op.moveId, ch);
                  },
                } : {})}
                {...hoverProps(`ALL · ${op.label} — ${op.title}${isHold ? ' (press-and-hold)' : ''}`)}
                disabled={!busEnabled}
                aria-label={`All channels: ${moveFullName(op.title)}`}
              >
                {op.label}
              </button>
            );
          })}
          <Button
            size="sm"
            fullWidth
            onClick={() => {
              for (let i = 0; i < visibleChannelCount; i++) toggleHold(i);
            }}
            title="HOLD all channels — sustained dubbing on every channel (restores prior sends when released)"
            disabled={!busEnabled}
          >
            Hold All
          </Button>
          </div>
          </div>
          {/* Right column: fader fills the card's height, readout under it —
              the same column a channel card has. */}
          <div className="flex flex-col items-center gap-1 shrink-0 min-h-0">
          <div className="flex-1 min-h-0 flex items-stretch">
          <Fader
            value={masterSendValue}
            size="md"
            fillHeight
            color="accent-primary"
            onChange={(v) => useMixerStore.getState().setAllChannelDubSends(v)}
            title={`Master dub send — ${Math.round(masterSendValue * 100)}%. Sets all channel sends simultaneously.`}
            disabled={!busEnabled}
            doubleClickValue={1}
          />
          </div>
          {/* Fixed width, or "100%" is wider than "15%" and the fader column
              grows at full send, squeezing the op grid beside it — "when the
              channel sliders reach 100% the component shrinks sideways". */}
          <span className="w-7 text-center tabular-nums text-[9px] font-mono text-accent-primary leading-none">
            {Math.round(masterSendValue * 100)}%
          </span>
          </div>
        </div>
        {/* Separator */}
        <div className="w-px h-32 bg-dark-border shrink-0 self-center" />
        {/* Reserved, hidden when not needed: the flag flips when the bus comes up, and mounting it then shoved every channel card sideways. */}
        <span
          className={'shrink-0 self-center text-[9px] font-mono text-accent-warning [writing-mode:vertical-rl]' + (sendsFeedWholeMix ? '' : ' invisible')}
          aria-hidden={!sendsFeedWholeMix}
          title="This song has no separate channel outputs, so every channel send and move takes the whole mix"
        >
          Whole Mix
        </span>
        {Array.from({ length: visibleChannelCount }, (_, i) => renderChannelCard(i))}
      </div>
  </>);

  return (
    /* Sized by its content, never squeezed.
     *
     * The deck is a flex child of the tracker's editor column, and a flex
     * child shrinks below its content by default — so as the editor claimed
     * space the deck was squashed and its own rows were cut off. `shrink-0`
     * makes it take the height it needs and the editor above absorb the rest.
     * Same defect the FT2 toolbar had in `688aacfd2`.
     *
     * The cap is the LAST resort, for a deck taller than the window: it reads
     * `--app-vh`, so on iOS it is a share of the viewport that is really
     * visible rather than the one `vh` imagines. Three quarters, not 60 %:
     * the owner would rather have full-size buttons on the channel cards
     * than a taller pattern editor while the deck is open (2026-09-23).
     *
     * The height glides rather than jumps when a tab or the bus power changes
     * what the deck holds ("we need to animate when i click those tabs",
     * 2026-10-24). The glide is on the outer box, which is what the pattern
     * editor gives way to and what deckRef publishes, so the editor follows it
     * frame by frame with its edit row held in place. */
    /* deckRef sits on the wrapper so the published height includes the handle. */
    <div ref={deckRef} className="shrink-0 flex flex-col">
    {!deckHidden && (
      /* Pointer events from the captured handle still bubble here, so the glide is off for the drag only. */
      <div onPointerDown={() => setResizing(true)} onPointerUp={() => setResizing(false)} onPointerCancel={() => setResizing(false)}>
        <VerticalResizeHandle
          height={userHeight ?? publishedDeckHeight}
          panelRef={glideRef}
          growsUpward
          label="Resize the Dub Deck"
          onResize={(h) => useUIStore.getState().setDubDeckUserHeight(h)}
          onReset={() => useUIStore.getState().setDubDeckUserHeight(null)}
        />
      </div>
    )}
    <HeightGlide
      ref={glideRef}
      glide={!resizing}
      contentStyle={!deckHidden && userHeight !== null ? { height: userHeight } : undefined}
      className="shrink-0 bg-dark-bgSecondary"
      /* Capped by BOTTOM_PANEL_MAX_HEIGHT (the cap every bottom panel shares; it keeps a piece of the
         pattern in view), measured on the tracker editor column (cqh; the column is the
         size container, TrackerView), not of the viewport: the column is the
         space the deck really has, and it is overflow-hidden, so a viewport
         cap let a deck taller than the column be clipped with no scrollbar on
         short windows or with the toolbar showing. Compact shrinks every
         button and the text-xs labels through descendant selectors, so the
         many inline controls below need no per-control density branch.
         The scrollbar gutter is reserved: a bar that came and went with the
         content height took its width from the wrapping header row and the
         deck reflowed (owner 2026-12-17: "scrollbars ... pop up from time to time"). */
      contentClassName={
deckHidden
          ? 'hidden'
          : 'phone-touch flex flex-col border-t border-dark-border font-mono overflow-y-auto [scrollbar-gutter:stable] gap-1 px-2 py-1 [html[data-phone]_&]:!max-h-[max(10rem,calc(100cqh-9rem))] ' + BOTTOM_PANEL_MAX_HEIGHT
      }
    >
      {/* Move, pop out and hide sit in the deck's own bar, in the title's row: a group
          beside the bar started at the strip's top edge, above the bar's top border and
          padding, so it never shared the title's middle (owner 2026-12-27). */}
      {deckHidden ? <ClaimPanelButtons /> : (<>
      {/* Header row */}
      {/* The header row.
          It had no `flex-wrap`, and its parent scrolls vertically only, so on a
          narrower window the controls past DLY-VRB were simply clipped at the
          right edge — reported 2026-09-21 with the next control cut in half.
          Wrapping rather than a horizontal scrollbar: a control that has moved
          to a second line is still there to be hit, where one hidden behind a
          scrollbar has to be found first, which is the wrong trade live. The
          order already runs most-used first, so what wraps is what is reached
          for least. */}
      {/* The bar every bottom panel has (BOTTOM_PANEL_BAR), held at the top while the deck scrolls under it:
          Bus, Kill, the tabs and Close stay in reach in a low panel. The negative margins undo the deck's padding. */}
      <div className={`${BOTTOM_PANEL_BAR} sticky top-0 z-20 -mx-2 -mt-1`}>
        <PanelBarButtons />
        <BottomPanelTitle>Dub Deck</BottomPanelTitle>
        {/* Toggles are design-system Buttons with aria-pressed, so every card look
            (ProTracker bevel included) draws their on state, and their labels
            keep one width on and off: a label that grew from "OFF" to "ON"
            reflowed the wrapping header row (owner 2026-12-17: "it jumps"). */}
        <Button
          size="sm"
          variant={busEnabled ? 'primary' : 'default'}
          aria-pressed={busEnabled}
          onClick={() => setDubBusPower(!busEnabled)}
          title={busEnabled ? 'Dub Bus is on — click to switch it off' : 'Dub Bus is off — click to switch it on'}
        >
          Bus
        </Button>
        <Button
          size="sm"
          variant={armed ? 'primary' : 'default'}
          aria-pressed={armed}
          className={armed && capturedRecently ? 'animate-pulse' : ''}
          onClick={() => {
            if (!armed) {
              clearDubCurvesForCurrentPattern();
            }
            setArmed(!armed);
          }}
          title={armed ? 'Recording armed — click to stop' : 'Arm recording (clears previous dub curves)'}
          disabled={!busEnabled}
        >
          Record
        </Button>
        {/* Only what a hand needs while playing stays up here: Bus, Record, Auto Dub, Audition, the layer
            switch, the tabs, Kill and close. Every setting is in the Bus tab (owner 2026-12-28: "Header to
            Bus tab"); a header that wrapped to four lines took 108px of a 380px panel. */}
        {/* Auto Dub — direct toggle + gear for settings */}
        <Button
          size="sm"
          variant={autoDubEnabled ? 'primary' : 'default'}
          aria-pressed={autoDubEnabled}
          onClick={handleAutoDubToggle}
          /* Never disabled.
           *
           * It was `disabled={!busEnabled}`, which left AutoDub running with
           * its only stop button greyed out when the bus was switched off —
           * `channelMute` and `riddimSection` mute MIXER channels and need no
           * bus, so channels stayed muted with no way to stop whatever was
           * muting them. Narrowing it to `!busEnabled && !autoDubEnabled` fixed
           * the stop case and left the start case just as dead: with the bus
           * off the button was unclickable and said so in a tooltip nobody
           * asked for. Reported 2026-09-22 — "if i click auto dub when the dub
           * bus is off the dub bus should activate so autodub can activate".
           *
           * `handleAutoDubToggle` arms the bus, so there is no state this
           * button cannot act from. */
          title={autoDubEnabled
            ? 'Auto Dub is ON — click to stop'
            : busEnabled
              ? 'Auto Dub — click to enable autonomous dub performance'
              : 'Auto Dub — click to switch the dub bus on and start'}
        >
          Auto Dub
        </Button>
        {/*
          Audition — a solo button for the send.
          Momentary, like every other solo on a desk: held, not latched, so the
          comparison happens in the ear rather than in the memory of what the
          bus sounded like a minute ago. Pointer capture so a finger that
          slides off the button still hands the colour back.
        */}
        <Button
          size="sm"
          variant={auditioning ? 'primary' : 'default'}
          aria-pressed={auditioning}
          disabled={!busEnabled}
          onPointerDown={(e) => {
            try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* capture optional */ }
            beginBusAudition();
          }}
          onPointerUp={endBusAudition}
          onPointerCancel={endBusAudition}
          // Without this a lost capture leaves the audition latched on, with
          // the bus's colour stages bypassed and no pointerup coming to undo
          // it. Same gap as the move holds (X26).
          onLostPointerCapture={endBusAudition}
          title="Hold to hear the send without its colour stages — plate, ring modulator, lo-fi, sweep and external feedback"
        >
          Audition
        </Button>
        {/* The controller's LAYER switch: it was a row of its own above the panel (26px of a 380px deck). */}
        {deckShape.kind === 'controller' && deckShape.layout.controls.some((c) => c.layer === 'B') && (
          <div className="flex items-center gap-1">
            <span className="text-text-muted text-[10px]">Layer</span>
            {(['A', 'B'] as const).map((l) => (
              <Button
                key={l}
                variant={deckLayer === l ? 'primary' : 'default'}
                aria-pressed={deckLayer === l}
                size="sm"
                onClick={() => setDeckLayer(l)}
                title={`Layer ${l} of the ${deckShape.layout.manufacturer} ${deckShape.layout.name} — the controller's own LAYER switch; every control sends a different address`}
              >
                {l}
              </Button>
            ))}
          </div>
        )}
        {/* Tab bar: in the header's last line, not in a row of its own. That row cost 28px of a panel that is
            380px high in a 716px editor column (owner 2026-12-28: "neither dub deck nor mixer fit on the screen"). */}
        <div data-testid="dub-deck-tabs" role="tablist" className="flex gap-0.5 text-[11px] font-sans">
          {(['perform', 'eq', 'bus', 'school'] as const).map(tab => (
            <button
              key={tab}
              role="tab"
              aria-selected={activeTab === tab}
              onClick={() => setActiveTab(tab)}
              className={`px-2 sm:px-3 py-0.5 transition-colors ${
                activeTab === tab
                  ? 'text-accent-primary border-b-2 border-accent-primary bg-dark-bgTertiary'
                  : 'text-text-muted hover:text-text-primary'
              }`}
            >
              {DECK_TAB_LABELS[tab]}
            </button>
          ))}
        </div>
        <Button
          size="sm"
          variant="danger"
          onClick={() => { hideTooltip(); window.dispatchEvent(new Event('dub-panic')); }}
          title="Drain the bus + disarm recording"
        >
          Kill
        </Button>
        <BottomPanelClose panel="dub" title="Dub Deck" corner />
      </div>


      {!stripCollapsed && (
      <>
      {/* ── PERFORM tab ─────────────────────────────────────────────────────── */}
      {/* School floats over the deck, so its cued moves stay on screen. */}
      {(activeTab === 'perform' || activeTab === 'school') && (<>
      {moveTooltip}

      {/* One deck, two orders for its move rows. The controller order puts
          the hardware's row 1 on screen as row 1, left to right, so the
          button under your thumb is the button under your cursor — the deck
          itself is unchanged, and the channel cards below are shared by both.
          The deck's own order stays for everyone with no controller, which is
          why it is what `resolveDeckShape` falls back to. */}
      {deckShape.kind === 'controller' ? (
        <ControllerShapedDeck
          layout={deckShape.layout}
          layer={deckLayer}
          moves={DECK_MOVE_INDEX}
          channelSends={channelSends}
          masterSend={masterSendValue}
          busSettings={dubBusSettings as unknown as Record<string, number | undefined>}
          armed={armed}
          busEnabled={busEnabled}
          isFiring={isMoveFiringOn}
          heldMoves={heldMoves}
          toggledMoves={toggledMoves}
          activeRatePreset={activeRatePreset}
          channelStrip={channelStrip}
          // The panel has a fader column per hardware channel (8); a column past
          // the song's channels stays empty instead of drawing a dead strip.
          renderChannelStrip={(id, widthClass) => (id < visibleChannelCount ? renderChannelCard(id, widthClass) : null)}
          channelCount={visibleChannelCount}
          renderMasterStrip={renderMasterStrip}
          api={deckApi}
        />
      ) : (<>

      <div className="flex flex-col gap-1.5 pb-1.5 border-b border-dark-border">
        {/* ── CLICK — one-shot triggers ── */}
        <div className="flex items-start gap-1.5 text-xs">
          <span
            className="text-text-muted w-16 shrink-0 pt-0.5 font-bold tracking-wide"
            title="Click to fire once — no hold needed"
          >CLICK ▸</span>
          <div className={MOVE_ROW_GRID}>
            {GLOBAL_MOVES.filter(m => m.group === 'click').map((m) => {
              const active = isMoveFiring(m.moveId);
              const noSend = !!m.needsSend && !anyAudibleSend;
              return (
                <button
                  key={m.moveId}
                  {...moveButtonProps(m.color, active, 'w-full text-center' + (noSend && busEnabled ? ' opacity-40' : ''), 'md', m.moveId)}
                  onClick={() => {
                    if (noSend) {
                      notify.warning('Raise a CH send first — drag a channel fader up on the right');
                      return;
                    }
                    fireTrigger(m.moveId);
                  }}
                  {...hoverProps(`${m.label} — ${m.title}${noSend ? ' — raise a CH send to hear' : ''}`)}
                  disabled={!busEnabled}
                  aria-label={moveFullName(m.title)}
                >
                  {m.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* ── RATE — echo rate radio group: click to set, click again to restore ── */}
        <div className="flex items-start gap-1.5 text-xs">
          <span
            className="text-text-muted w-16 shrink-0 pt-0.5 font-bold tracking-wide"
            title="Echo rate presets — click to activate, click again to restore previous rate. Only one active at a time."
          >RATE ▸</span>
          <div className={MOVE_ROW_GRID}>
            {GLOBAL_MOVES.filter(m => m.group === 'rate').map((m) => {
              const isActive = activeRatePreset === m.moveId;
              return (
                <button
                  key={m.moveId}
                  className={
                    moveButtonStyle(m.color, isActive).className + ' w-full text-center'
                  }
                  style={moveButtonStyle(m.color, isActive).style}
                  onClick={() => handleRatePreset(m.moveId)}
                  {...hoverProps(`${m.label} — ${m.title}${isActive ? ' (active — click to restore)' : ''}`)}
                  disabled={!busEnabled}
                  aria-label={moveFullName(m.title)}
                >
                  {m.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* ── HOLD — press and hold for exact duration ── */}
        <div className="flex items-start gap-1.5 text-xs">
          <span
            className="text-text-muted w-16 shrink-0 pt-0.5 font-bold tracking-wide"
            title="Press and hold — releases when you let go"
          >HOLD ▸</span>
          <div className={MOVE_ROW_GRID}>
            {GLOBAL_MOVES.filter(m => m.group === 'hold').map((m) => {
              const key = `${m.moveId}:g`;
              const active = heldMoves.has(key) || isMoveFiring(m.moveId);
              const noSend = !!m.needsSend && !anyAudibleSend;
              return (
                <button
                  key={m.moveId}
                  {...moveButtonProps(m.color, active, 'w-full text-center' + (noSend && busEnabled ? ' opacity-40' : ''), 'md', m.moveId)}
                  {...(() => {
                    const props = holdButtonProps(m.moveId);
                    return {
                      ...props,
                      onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
                        if (noSend) {
                          notify.warning('Raise a CH send first — drag a channel fader up on the right');
                          return;
                        }
                        props.onPointerDown(e);
                      },
                    };
                  })()}
                  {...hoverProps(`${m.label} — ${m.title} (press-and-hold)${noSend ? ' — raise a CH send to hear' : ''}`)}
                  disabled={!busEnabled}
                  aria-label={moveFullName(m.title)}
                >
                  {m.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* ── TOGGLE — click once on, click again off (hands-free) ── */}
        <div className="flex items-start gap-1.5 text-xs">
          <span
            className="text-text-muted w-16 shrink-0 pt-0.5 font-bold tracking-wide"
            title="Click to activate, click again to deactivate — stays on hands-free"
          >TOGGLE ▸</span>
          <div className={MOVE_ROW_GRID}>
            {GLOBAL_MOVES.filter(m => m.group === 'toggle').map((m) => {
              const key = `${m.moveId}:g`;
              const toggled = toggledMoves.has(m.moveId);
              const active = toggled || heldMoves.has(key) || isMoveFiring(m.moveId);
              const noSend = !!m.needsSend && !anyAudibleSend;
              const dimmed = noSend && busEnabled && !toggled;
              return (
                <button
                  key={m.moveId}
                  className={
                    moveButtonStyle(m.color, active).className + ' w-full text-center' +
                    (dimmed ? ' opacity-40' : '')
                  }
                  style={moveButtonStyle(m.color, active).style}
                  onClick={() => {
                    if (noSend && !toggled) {
                      notify.warning('Raise a CH send first — drag a channel fader up on the right');
                      return;
                    }
                    handleToggle(m.moveId);
                  }}
                  {...hoverProps(`${m.label} — ${m.title}${toggled ? ' (ON — click to stop)' : noSend ? ' (needs CH send)' : ' (click to toggle on)'}`)}
                  disabled={!busEnabled}
                  aria-label={moveFullName(m.title)}
                >
                  {m.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>
      </>)}



      </>)}

      {/* ── School tab: the Dub School panel (floating, portaled); Close returns to PERFORM ── */}
      {activeTab === 'school' && <DubSchoolPanel onClose={() => setActiveTab('perform')} />}

      {/* ── EQ tab ──────────────────────────────────────────────────────────── */}
      {activeTab === 'eq' && (() => {
        // The bus keeps its return EQ while it is off, so the panel stays and can be set up before.
        const eq = getActiveDubBus()?.getReturnEQ();
        return eq
          ? <Fil4EqPanel effect={eq} />
          : <div className="py-4 text-center text-text-muted text-xs">Return EQ starts with the audio engine</div>;
      })()}

      {/* ── BUS tab — TONE shaping controls ────────────────────────────────── */}
      {activeTab === 'bus' && (
        <div className="flex flex-col gap-1.5">
        {/* The settings that were in the header (owner 2026-12-28: "Header to Bus tab"). Wrapping, so
            none is cut at the right edge; always mounted and greyed while the bus is off. */}
        <div data-testid="dub-bus-settings" className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-xs">
        {/* Unified style — sets both engineer bus character AND AutoDub persona. */}
        <span className="flex items-center gap-2 whitespace-nowrap">
        <span className="text-[10px] font-sans text-text-muted">Style</span>
        <CustomSelect
          className="bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary text-[11px] font-sans"
          value={currentStyle.id}
          onChange={applyStyle}
          options={DUB_STYLES.map(s => ({ value: s.id, label: s.label }))}
          title="Dub style — sets the engineer sound coloring (bus EQ, echo, spring) AND the AutoDub performance persona simultaneously."
          disabled={!busEnabled}
        />
        <Button
          size="sm"
          icon={<Play size={12} />}
          onClick={auditionCurrentStyle}
          disabled={!busEnabled}
          title={`Audition ${currentStyle.label} — apply channel sends + fire the signature move`}
          aria-label={`Audition ${currentStyle.label}`}
        />
        </span>
        <span className="flex items-center gap-2 whitespace-nowrap">
        <span className="text-[10px] font-sans text-text-muted">Echo</span>
        <CustomSelect
          className="bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary text-[11px] font-sans"
          value={dubBusSettings.echoEngine}
          onChange={(v) => setDubBus({ echoEngine: v as typeof dubBusSettings.echoEngine, characterPreset: dubBusSettings.characterPreset })}
          options={[
            { value: 'spaceEcho', label: 'Space Echo' },
            { value: 're201', label: 'RE-201 Tape' },
            { value: 'anotherDelay', label: 'AnotherDelay' },
            { value: 'reTapeEcho', label: 'BBD Echo' },
            { value: 'tapeEcho2', label: 'Tape Echo 2' },
            { value: 'tapeDelay', label: 'Tape Echo (Loop Wear)' },
          ]}
          title="Echo engine — swaps the delay effect in the dub bus chain"
          disabled={!busEnabled}
        />
        </span>
        {/* A/B compare — swaps live settings with the snapshot captured
            the last time a character preset was loaded. Disabled until
            the first preset load. Like a hardware desk compare button. */}
        <Button
          size="sm"
          onClick={() => swapDubBusStash()}
          disabled={!busEnabled || !dubBusStash}
          title={dubBusStash
            ? `Compare — swap with stash (${dubBusStash.characterPreset})`
            : 'Compare — load a character preset first to enable it'}
        >
          Compare
        </Button>
        <Button
          ref={autoDubSettingsBtnRef}
          size="sm"
          icon={<Settings size={12} />}
          onClick={() => setAutoDubSettingsOpen(v => !v)}
          disabled={!busEnabled}
          title="Auto Dub settings — intensity and move blacklist"
          aria-label="Auto Dub settings"
        />
        {/* EQ mode — cycle Off → Sweeps → Improv → Both. Visible so user can find it. */}
        <Button
          size="sm"
          variant={autoDubEqMode !== 'off' ? 'primary' : 'default'}
          aria-pressed={autoDubEqMode !== 'off'}
          onClick={() => {
            const cycle: typeof autoDubEqMode[] = ['off', 'collaborative', 'improv', 'both'];
            const next = cycle[(cycle.indexOf(autoDubEqMode) + 1) % cycle.length];
            setAutoDubEqMode(next);
          }}
          disabled={!busEnabled}
          title={`Auto Dub EQ: ${autoDubEqMode} — click to cycle Off → Sweeps → Improv → Both`}
        >
          EQ: {autoDubEqMode === 'off' ? 'Off' : autoDubEqMode === 'collaborative' ? 'Sweeps' : autoDubEqMode === 'improv' ? 'Improv' : 'Both'}
        </Button>
        <AutoDubPanel busEnabled={busEnabled} open={autoDubSettingsOpen} onClose={() => setAutoDubSettingsOpen(false)} anchorRef={autoDubSettingsBtnRef} />
        <>
        <Button
          size="sm"
          variant={ghostBus ? 'primary' : 'default'}
          aria-pressed={ghostBus}
          onClick={() => setGhostBus(!ghostBus)}
          title={ghostBus ? 'Bus Bleed ON — every channel bleeds through the dub return at -36 dB, even when muted in main' : 'Bus Bleed — parallel -36 dB bleed so muted channels stay faintly audible through the dub return'}
          disabled={!busEnabled}
        >
          Bus Bleed
        </Button>
        <Button
          size="sm"
          variant={masterChorus ? 'primary' : 'default'}
          aria-pressed={masterChorus}
          onClick={() => setMasterChorus(!masterChorus)}
          title={masterChorus ? 'Master Chorus ON — dub finisher smear on the whole output' : 'Master Chorus OFF — enable for a smooth trippy polish on the full mix'}
          disabled={!busEnabled}
        >
          Chorus
        </Button>
        <Button
          size="sm"
          variant={clubSim ? 'primary' : 'default'}
          aria-pressed={clubSim}
          onClick={() => setClubSim(!clubSim)}
          title={clubSim ? 'Club Simulator ON — a 2.5 s sound-system room on the whole mix, 82 % added on top of the dry (venue check; turn off to mix)' : 'Club Simulator — hear the whole mix in a 2.5 s sound-system room (venue check)'}
          disabled={!busEnabled}
        >
          Club Simulator
        </Button>
        <Button
          size="sm"
          variant={quantize ? 'primary' : 'default'}
          aria-pressed={quantize}
          onClick={() => setQuantize(!quantize)}
          title={quantize ? 'Quantize ON — dub move timings snap to nearest row for cleaner lane recordings' : 'Quantize OFF — moves record at exact timing (free-form)'}
          disabled={!busEnabled}
        >
          Quantize
        </Button>
        <Button
          size="sm"
          variant={chainOrder !== 'echoSpring' ? 'primary' : 'default'}
          aria-pressed={chainOrder !== 'echoSpring'}
          onClick={() => {
            const next = chainOrder === 'echoSpring' ? 'springEcho' : chainOrder === 'springEcho' ? 'parallel' : 'echoSpring';
            setDubBus({ chainOrder: next, characterPreset: dubBusSettings.characterPreset });
          }}
          title={
            chainOrder === 'echoSpring' ? 'Chain order: echo, then spring (default) - distinct repeats, each with a little room. Click to cycle.'
            : chainOrder === 'springEcho' ? 'Chain order: spring, then echo (Lee Perry) - each repeat is a repeated room, a wash rather than distinct repeats. Click to cycle.'
            : 'Chain order: echo and spring side by side. Click to cycle back to echo, then spring.'
          }
          disabled={!busEnabled}
        >
          {chainOrder === 'echoSpring' ? 'Echo → Spring' : chainOrder === 'springEcho' ? 'Spring → Echo' : 'Echo + Spring'}
        </Button>
        {/* ── Mic controls ─────────────────────────────────────────────── */}
        <div className="flex items-center gap-1.5">
          <Button
            size="sm"
            variant={micActive ? 'primary' : 'default'}
            aria-pressed={micActive}
            className={micActive ? 'animate-pulse' : ''}
            onClick={() => void toggleMic()}
            title={micActive ? 'Microphone on — routing to dub bus. Click to stop.' : 'Microphone off — click to route the microphone into the dub bus (for MC vocals, dub siren, Toast)'}
            disabled={!busEnabled}
          >
            Microphone
          </Button>
          {/* Always mounted and usable: the gain set while the mic is off is the gain it opens at. */}
          <Fader
            orientation="horizontal" size="sm" length={64}
            min={0} max={1.5} value={micGain}
            onChange={(g) => {
              setMicGain(g);
              micTapRef.current?.setGain(g);
            }}
            title={`Mic gain: ${micGain.toFixed(2)}×`}
          />
        </div>
        </>
        {/* The live sliders - FX WET, INTENSITY, VINYL, ECHO - sit in the
            header row with the switches, not on a row of their own. Two rows
            made the header twice as tall and the sliders ran the full width
            (owner, 2026-10-04: "the sliders are very wide, these two rows can
            be compacted to one row"). Each slider keeps a minimum width and a
            CAP, so a wide deck shows one row and a narrow one wraps. */}
        {/* Always mounted, greyed while the bus is off: mounting them on Bus ON
            grew the header row by up to a line, which shoved the deck and the
            pattern editor above it (owner 2026-12-17: "it jumps"). */}
        <>
          {showLiveRowSlider('dub.returnGain') && (
          <div className="flex items-center gap-2 grow basis-[11rem] min-w-[9rem] max-w-[16rem]">
            <span className="text-text-muted text-[10px] font-sans shrink-0">{DUB_BUS_PARAMS['dub.returnGain'].label}</span>
            <div className="flex-1 min-w-0" {...holdLiveParam('returnGain')}>
              <Fader
                orientation="horizontal" size="sm" fillWidth
                value={liveReturnGain}
                disabled={!busEnabled}
                onChange={(v) => setDubBus({ returnGain: v })}
                title={`${DUB_BUS_PARAMS['dub.returnGain'].label}: ${(liveReturnGain * 100).toFixed(0)}% — the echo and reverb return's level in the mix`}
              />
            </div>
            <span className="text-text-secondary text-[9px] font-mono tabular-nums w-7 text-right shrink-0">
              {(liveReturnGain * 100).toFixed(0)}%
            </span>
          </div>
          )}

          {/* How busy the performer is: the one control that decides whether a
              section breathes or drives. */}
          <div className="flex items-center gap-2 grow basis-[11rem] min-w-[9rem] max-w-[16rem]">
            <span className="text-text-muted text-[10px] font-sans shrink-0">Intensity</span>
            <div className="flex-1 min-w-0">
              <Fader
                orientation="horizontal" size="sm" fillWidth
                value={autoDubIntensity}
                onChange={setAutoDubIntensity}
                title={`Auto Dub intensity: ${(autoDubIntensity * 100).toFixed(0)}% — how often the performer fires`}
              />
            </div>
            <span className="text-text-secondary text-[9px] font-mono tabular-nums w-7 text-right shrink-0">
              {(autoDubIntensity * 100).toFixed(0)}%
            </span>
          </div>

          {/* Vinyl wear. Moved down here from the toolbar row and renamed from
              "JA" — asked for 2026-09-22. It belongs with the other three
              because it is the same KIND of control: a continuous amount that
              colours the whole bus.

              Note the scale differs. vinylLevel is 0-10 with a 0.5 step, not
              the 0-1 the others use, so the readout stays one decimal out of
              ten rather than a percentage. Showing "450%" here would be worse
              than the inconsistency. */}
          <div className="flex items-center gap-2 grow basis-[11rem] min-w-[9rem] max-w-[16rem]">
            <span className="text-text-muted text-[10px] font-sans shrink-0">Vinyl</span>
            <div className="flex-1 min-w-0">
              <Fader
                orientation="horizontal" size="sm" fillWidth
                min={0} max={10} value={vinylLevel}
                disabled={!busEnabled}
                onChange={(v) => setVinylLevel(Math.round(v * 2) / 2)}
                title={`Vinyl wear: ${vinylLevel.toFixed(1)} / 10 — surface noise, clicks, wow and flutter, high-frequency roll-off, rumble, left/right drift. 0 = factory new, 10 = gutter-scraped Jamaican 7-inch.`}
              />
            </div>
            <span className="text-text-secondary text-[9px] font-mono tabular-nums w-7 text-right shrink-0">
              {vinylLevel.toFixed(1)}
            </span>
          </div>

          {/* Echo feedback: how long the repeats hang on. The other hand on a
              dub desk, and it was behind a tab. */}
          {showLiveRowSlider('dub.echoIntensity') && (
          <div className="flex items-center gap-2 grow basis-[11rem] min-w-[9rem] max-w-[16rem]">
            <span className="text-text-muted text-[10px] font-sans shrink-0">{DUB_BUS_PARAMS['dub.echoIntensity'].label}</span>
            <div className="flex-1 min-w-0" {...holdLiveParam('echoIntensity')}>
              <Fader
                orientation="horizontal" size="sm" fillWidth
                value={liveEchoIntensity}
                disabled={!busEnabled}
                onChange={(v) => setDubBus({ echoIntensity: v })}
                title={`${DUB_BUS_PARAMS['dub.echoIntensity'].label}: ${(liveEchoIntensity * 100).toFixed(0)}% — the echo's feedback: how long the repeats last`}
              />
            </div>
            <span className="text-text-secondary text-[9px] font-mono tabular-nums w-7 text-right shrink-0">
              {(liveEchoIntensity * 100).toFixed(0)}%
            </span>
          </div>
          )}
        </>
        {/* Which shape the PERFORM tab draws in. Late in the header on
            purpose: the row wraps, and what wraps should be what is reached
            for least — this is set once when the controller arrives, not
            during a take. */}
        <>
        <span className="flex items-center gap-2 whitespace-nowrap">
        <span className="text-[10px] font-sans text-text-muted">Shape</span>
        <CustomSelect
          value={dubDeckShape}
          onChange={setDubDeckShape}
          options={DECK_SHAPE_OPTIONS}
          className="bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary text-[11px] font-sans"
          title={
            deckShape.kind === 'controller'
              ? `Dub Deck shape: the ${deckShape.layout.manufacturer} ${deckShape.layout.name} panel — every control plays the dub function assigned to it`
              : 'Dub Deck shape: the generic deck — move rows and channel cards'
          }
        />
        </span>
        <span className="flex items-center gap-2 whitespace-nowrap">
        <span className="text-[10px] font-sans text-text-muted">Sub</span>
        <CustomSelect
          value={dubBusSettings.subHarmonicMode}
          onChange={(v) => setDubBus({
            subHarmonicMode: v === 'continuous' ? 'continuous' : 'pulse',
            characterPreset: 'custom',
          })}
          options={SUB_HARMONIC_MODE_OPTIONS}
          className="bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary text-[11px] font-sans"
          title={
            dubBusSettings.subHarmonicMode === 'continuous'
              ? 'Sub Harmonic is a continuous lowpassed sub under the bassline — weight, follows the bass, no trigger'
              : 'Sub Harmonic is a sub sine fired by the bass, pitched to the note it is playing — discrete weight on each kick'
          }
        />
        </span>
        <span className="flex items-center gap-2 whitespace-nowrap">
        <span className="text-[10px] font-sans text-text-muted">Siren voice</span>
        <CustomSelect
          value={dubBusSettings.sirenPreset}
          onChange={(v) => setDubBus({ sirenPreset: v })}
          options={SIREN_VOICE_OPTIONS}
          className="bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary text-[11px] font-sans"
          title="Voice the Siren pad plays on a manual fire"
        />
        </span>
        <DubBusPresetBar />
        </>
        </div>
        {/* One row of faders, two labelled groups. These were five full-width
           horizontal sliders stacked one per row: a slider the width of the
           deck gives coarse control and five rows made the tab scroll — "put
           more sliders side by side and make the page less tall"
           (2026-09-22). `<Fader>` is the design-system control the channel
           cards already use; its width comes from `size` alone, so the row
           cannot resize under the hand (3fc982a76). */}
        <div className="flex items-start gap-6 py-1 text-xs text-text-muted flex-wrap">
          {/* Two groups, because they act on two different signals. BASS,
              MID and WIDTH sit in the master insert and shape the WHOLE mix
              the moment the bus is on. The sweep is on the wet bus and is
              inaudible until something is sent — "i am testing many of the
              click buttons ... but i dont hear most of them" (2026-09-22). */}
          <div className="flex flex-col gap-1.5">
            <div className="text-[10px] font-sans text-text-muted border-b border-dark-borderLight pb-0.5">
              Master — shapes the whole mix
            </div>
            <div className="flex items-end gap-4 px-1">
              <Fader
                label="Bass" size="md" color="accent-primary"
                min={-12} max={12}
                value={dubBusSettings.masterBassDb ?? 0}
                onChange={(v) => setDubBus({ masterBassDb: Math.round(v * 2) / 2 })}
                formatValue={(v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`}
                disabled={!busEnabled}
                title={`Adds or removes bass on the whole mix (shelf at ${dubBusSettings.bassShelfFreqHz} Hz) - the echo's own bass is the bus panel's Bass Shelf`}
                doubleClickValue={0}
              />
              <Fader
                label="Mid" size="md" color="accent-primary"
                min={-12} max={6}
                value={dubBusSettings.midScoopGainDb}
                onChange={(v) => setDubBus({ midScoopGainDb: Math.round(v * 2) / 2, characterPreset: 'custom' })}
                formatValue={(v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`}
                disabled={!busEnabled}
                title={`Mid peaking at ${dubBusSettings.midScoopFreqHz}Hz · Scientist mid-scoop`}
                doubleClickValue={0}
              />
              <Fader
                label="Width" size="md" color="accent-primary"
                min={0} max={2}
                value={dubBusSettings.stereoWidth}
                onChange={(v) => setDubBus({ stereoWidth: Math.round(v * 20) / 20, characterPreset: 'custom' })}
                formatValue={(v) => `${v.toFixed(2)}×`}
                disabled={!busEnabled}
                title="Stereo width · 0=mono (Perry), 1=neutral, 2=wide (Mad Professor)"
                doubleClickValue={1}
              />
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            <div className="text-[10px] font-sans text-text-muted border-b border-dark-borderLight pb-0.5">
              Wet bus — echo and spring return only; needs a send or Auto Dub
            </div>
            <div className="flex items-end gap-4 px-1">
              <Fader
                label="Sweep" size="md" color="accent-primary"
                min={0} max={1}
                value={liveSweepAmount}
                onChange={(v) => setDubBus({ sweepAmount: Math.round(v * 100) / 100, characterPreset: 'custom' })}
                formatValue={(v) => `${Math.round(v * 100)}%`}
                disabled={!busEnabled}
                title="Sweep wet amount"
              />
              <Fader
                label="Rate" size="md" color="accent-primary"
                min={0.05} max={3}
                value={liveSweepRateHz}
                onChange={(v) => setDubBus({ sweepRateHz: Math.round(v * 20) / 20, characterPreset: 'custom' })}
                formatValue={(v) => `${v.toFixed(2)} Hz`}
                disabled={!busEnabled}
                title="Sweep LFO rate"
              />
              <Button
                size="sm"
                className="self-center w-16 shrink-0"
                onClick={() => setDubBus({ sweepMode: dubBusSettings.sweepMode === 'phaser' ? 'comb' : 'phaser', characterPreset: 'custom' })}
                disabled={!busEnabled}
                title="Sweep mode — Phaser or Comb"
              >{dubBusSettings.sweepMode === 'phaser' ? 'Phaser' : 'Comb'}</Button>
            </div>
          </div>
        </div>
        </div>
      )}
      </>
      )}
      <BottomPanelMoreBelow className="-mt-1 -mx-2" />
      </>)}
    </HeightGlide>
    </div>
  );
};
