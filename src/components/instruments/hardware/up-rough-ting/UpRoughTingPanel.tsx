/**
 * UpRoughTingPanel.tsx - the drawn front of Up Rough Ting on a stored instrument: what each button and knob does.
 * The drawing is UpRoughTingFront.tsx; the controls are upRoughTingParams.ts.
 */
import React, { useEffect, useRef, useState } from 'react';
import * as Tone from 'tone';
import { useEditorStore } from '@stores/useEditorStore';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useHistoryStore } from '@stores/useHistoryStore';
import { notify } from '@stores/useNotificationStore';
import { midiVolumeColumn } from '@stores/useMIDIStore';
import { useTransportStore } from '@stores/useTransportStore';
import { useUpRoughTingStore } from '@stores/useUpRoughTingStore';
import { getToneEngine } from '@engine/ToneEngine';
import { playSong, stopPlayback } from '@engine/keyboard/commands/transport';
import { songBeatBpm } from '@engine/songClock';
import {
  listTingSounds, loadTingPack, numberTingPack, stepTingSound, tingPackTempo, tingParam, tingPosition, tingSoundOf, tingValue, TING_GROUP_PADS, TING_KEY_PLACES,
  TING_SCALES, tingKeys, tingKeysRootName, tingScaleNote, withTingBounce, withTingChop, tingShownEffect, turnTingTempo, withTingKeys, withOnlyTingEffect, withTingKeysPosition, withTingPosition, withTingProject, withTingSound, withTingValue, withoutTingHeard, type OpenTingPack, type TingHeard,
} from '@engine/upRoughTing/upRoughTingKit';
import { tingKitFile } from '@engine/upRoughTing/upRoughTingKitFile';
import { tingKitFileName } from '@engine/upRoughTing/upRoughTingPackMaker';
import { downloadBlob } from '@components/dialogs/coverDesigner/coverExport';
import { useProjectStore } from '@stores/useProjectStore';
import { UpRoughTingPackCreator } from './UpRoughTingPackCreator';
import { openTingPack, ownTingVoicePresets, type TingPackProject } from '@engine/upRoughTing/upRoughTingPacks';
import {
  TING_VOICE_ONE, TING_VOICE_SLOTS, tingVoiceParam, tingVoicePosition, tingVoiceRows, tingVoiceValue, withTingVoicePosition,
  withTingVoicePresetNumber, withTingVoiceValue,
} from '@engine/upRoughTing/upRoughTingVoice';
import type { UpRoughTingSynth } from '@engine/upRoughTing/UpRoughTingSynth';
import { printTingPad, tingOfflineHost } from '@engine/upRoughTing/upRoughTingBounce';
import { Button } from '@components/ui/Button';
import { CustomSelect } from '@components/common/CustomSelect';
import { resolveColor } from '@components/ui/controlColor';
import { HybridPlotRow } from '../../controls/AmigaHybridSongControls';
import { tingPlots } from '../../curves/upRoughTingCurves';
import { UP_ROUGH_TING_FIRST_NOTE, UP_ROUGH_TING_PARAMS, UP_ROUGH_TING_PUNCHES, UP_ROUGH_TING_SILENT, type UpRoughTingBlock, type UpRoughTingConfig } from '@engine/upRoughTing/upRoughTingParams';
import { noteName } from '../usePanelKeys';
import { UpRoughTingSoundList } from './UpRoughTingSoundList';
import { withTingSynth, tingSynthOf, TING_SYNTH_SOUNDS } from '@engine/upRoughTing/upRoughTingKit';
import { TING_FIRST_SYNTH_NUMBER, TING_SYNTH_NAMES } from '@engine/upRoughTing/upRoughTingSynths';
import { UpRoughTingVoiceEditor } from './UpRoughTingVoiceEditor';
import { UpRoughTingKeysEditor } from './UpRoughTingKeysEditor';
import { TING_GROUPS, TING_MODES, TING_PAD_LABELS, UpRoughTingHardware, type TingMode, type UpRoughTingVoiceFrontProps } from './UpRoughTingFront';
import { songHasNoNotes, tingRecord, tingRecordTogether, writeTingProject } from './tingRecord';
import { TING_CHOP_PARTS, TING_LIVE_SIZES, TING_LIVE_STATES, TingViewSwitch, UpRoughTingDesktop, tingPadName, useTingView, type TingLive } from './UpRoughTingDesktop';
import { TING_REPEAT_DEFAULT, TING_REPEAT_NAMES, useTingRepeat, type TingPlayPad } from './useTingRepeat';
import { useTrackerStore } from '@stores/useTrackerStore';
import { useTingPunch } from './useTingPunch';
import { useTingPadPressure } from './useTingPadPressure';

/** `voice`: a control of the voice section (upRoughTingVoice.ts). */
type Control = readonly [block: UpRoughTingBlock | 'voice', key: string];
type Page = readonly [x: Control, y?: Control];

const EFFECT_PAGES: readonly (Page | undefined)[] = [
  undefined,
  [['master', 'delayTime'], ['master', 'delayFeedback']], [['master', 'reverbSize'], ['master', 'reverbColour']],
  [['master', 'distortionDrive'], ['master', 'distortionColour']], [['master', 'chorusRate'], ['master', 'chorusFeedback']],
  [['master', 'filterCutoff'], ['master', 'filterResonance']], [['master', 'compressorDrive'], ['master', 'compressorSpeed']],
  [['master', 'phaserRate'], ['master', 'phaserFeedback']],
];

/** What knobs X and Y turn. Minus and Plus walk the pages where a mode has more than one. */
const PAGES: Partial<Record<TingMode, readonly Page[]>> = {
  sound: [[['pad', 'amplitude'], ['pad', 'pitch']]],
  edit: [
    [['pad', 'playMode'], ['pad', 'pan']], [['pad', 'attack'], ['pad', 'release']], [['pad', 'timeMode'], ['pad', 'sampleTempo']],
    [['pad', 'bars'], ['pad', 'slices']], [['pad', 'rootNote'], ['pad', 'muteGroup']], [['pad', 'source'], ['pad', 'synthPreset']],
  ],
  main: [[['voice', 'inputGain'], ['voice', 'inputSend']]],
  chop: [[['pad', 'trimStart'], ['pad', 'trimLength']]],
  tempo: [[['master', 'tempo']]],
  output: [
    [['master', 'masterDrive'], ['master', 'masterSpeed']], [['master', 'duckSource'], ['master', 'duckTargets']],
    [['master', 'duckLength'], ['master', 'duckShape']], [['master', 'effectSolo'], ['master', 'layerOut']],
  ],
};

const TEMPO = UP_ROUGH_TING_PARAMS.master.find((p) => p.key === 'tempo')!;
/** The tempo is the song's, never a stored one: the synth plays that one too (`playedValues`). */
const isTempo = ([block, key]: Control): boolean => block === 'master' && key === 'tempo';

const FILES = '.zip,.json,.wav,.pak';
/** `playPad`: from here on the front pads of Keys. The slots of the desktop view (`hold`) start at DESK_PADS. */
const KEY_IDS = 48, DESK_PADS = 100, DESK_KEYS = 200;
/** Who plays the pads of Hear: no channel of the song and not the hand, so neither ends the other's note. */
const HEAR_CHANNEL = -1;
const PLOT_HUES = ['cyan', 'violet'] as const;

export const UpRoughTingPanel: React.FC<{ instrumentId?: number }> = ({ instrumentId = -1 }) => {
  const config: UpRoughTingConfig = useInstrumentStore((s) => s.instruments.find((i) => i.id === instrumentId)?.upRoughTing) ?? {};
  const pad = useUpRoughTingStore((s) => s.pads[instrumentId] ?? 0);
  const choosePad = useUpRoughTingStore((s) => s.choosePad);
  const playing = useTransportStore((s) => s.isPlaying);
  const songTempo = useTransportStore((s) => songBeatBpm(s.bpm, s.beatTicks));
  const recording = useEditorStore((s) => s.recordMode);
  const [view, setView] = useTingView();
  const [mode, setMode] = useState<TingMode>('sound');
  const [page, setPage] = useState(0);
  const [choosingTarget, setChoosingTarget] = useState(false);
  const [fine, setFine] = useState(false);
  /** The box view: the pads punch in effects (the box holds its Effect key for this; one pointer cannot hold two keys, so Effect pressed again keeps it). */
  const [punching, setPunching] = useState(false);
  // shortcut: size and start are kept here because the synth keeps its own private; a MIDI move of them is not shown. Read them from the synth once it gives them.
  const [live, setLive] = useState<Pick<TingLive, 'state' | 'size' | 'start'>>({ state: 0, size: 0, start: 0 });
  // The box view: the parts the Chop key cuts to, and Note Repeat with its Timing, on the Timing key
  const [parts, setParts] = useState(TING_CHOP_PARTS[0]);
  const [repeat, setRepeat] = useState(false);
  const [timing, setTiming] = useState(TING_REPEAT_DEFAULT);
  const canUndo = useHistoryStore((s) => s.undoStack.length > 0);
  const emptyPattern = useTrackerStore((s) => !s.patterns[s.currentPatternIndex]?.channels.some((c) => c.rows.some((r) => r.note)));
  const [lit, setLit] = useState<readonly number[]>([]);
  /** Which pads sound, from the synth: 12 bits a group. */
  const [sounding, setSounding] = useState<readonly number[]>([]);
  /** Which loops wait for the bar, from the synth. */
  const [waiting, setWaiting] = useState<readonly number[]>([]);
  /** The sound list is open: the instrument as it was before, whose sounds Cancel puts back. */
  const [listed, setListed] = useState<UpRoughTingConfig | null>(null);
  /** What each Hear of the open list changed, for Cancel. Each opened list has its own array, so a Hear that waits for the synth can tell that its list closed. */
  const heard = useRef<TingHeard[]>([]);
  /** What the last opened project left unread, on the display until the next mode. */
  const [told, setTold] = useState('');
  /** From the synth: the voice slot that plays (0 = none) and whether the microphone is open. */
  const [voiceNow, setVoiceNow] = useState({ playing: 0, microphone: false });
  const [shaking, setShaking] = useState(false);
  const presets = useUpRoughTingStore((s) => s.voicePresets[instrumentId]);
  const fileInput = useRef<HTMLInputElement>(null);
  /** The pack creator is open. It works on a kit of its own. */
  const [creating, setCreating] = useState(false);
  /** The pack opened on this instrument: held by the store, so it outlives the panel and closes with the instrument. */
  const open = useUpRoughTingStore((st) => st.packs[instrumentId]);
  /** The project chosen in the bar at the top; a pack without that name shows its first. */
  const [projectName, setProjectName] = useState('');
  const openPack = (): OpenTingPack | null => useUpRoughTingStore.getState().packs[instrumentId] ?? null;
  /** The note each front pad started, so that it ends when the group changed under the finger. */
  const held = useRef(new Map<number, number>());

  const group = Math.floor(pad / TING_GROUP_PADS);
  const keys = tingKeys(config);
  /** The pad that Keys plays, named as the display names pads. */
  const keysPadName = `${TING_GROUPS[Math.floor(keys.pad / TING_GROUP_PADS)]} ${TING_PAD_LABELS[TING_KEY_PLACES.indexOf(keys.pad % TING_GROUP_PADS)]}`;
  const indexOf = (block: UpRoughTingBlock): number => (block === 'pad' ? pad : block === 'group' ? group : 0);

  // Knob moves can come faster than renders: every change starts from what the store holds now
  const change = (edit: (now: UpRoughTingConfig) => UpRoughTingConfig): void => {
    const { instruments, updateInstrument } = useInstrumentStore.getState();
    const instrument = instruments.find((i) => i.id === instrumentId);
    if (!instrument) return;
    const now = instrument.upRoughTing ?? {}, next = edit(now);
    if (next !== now) updateInstrument(instrumentId, { upRoughTing: next });
  };

  /** One undo step for a change of the whole kit, with the song tempo when `follow` changes it. */
  const replaceKit = (description: string, edit: (now: UpRoughTingConfig) => UpRoughTingConfig, follow?: () => void): void => {
    const at = () => useInstrumentStore.getState().instruments.find((i) => i.id === instrumentId);
    const before = at(), tempo = useTransportStore.getState().bpm;
    change(edit);
    follow?.();
    const after = at(), { bpm } = useTransportStore.getState();
    if (before && after && after !== before) useHistoryStore.getState().pushKitAction(description, { id: instrumentId, before, after }, bpm === tempo ? undefined : { before: tempo, after: bpm });
  };

  const synthOf = (): UpRoughTingSynth | undefined => {
    const instrument = useInstrumentStore.getState().instruments.find((i) => i.id === instrumentId);
    const synth = instrument && getToneEngine().getInstrument(instrumentId, instrument);
    return synth && 'sounding' in synth ? synth as UpRoughTingSynth : undefined;
  };
  /** The synth this panel listens to; other panels of the instrument listen beside it. */
  const watched = useRef<UpRoughTingSynth | undefined>(undefined);
  const shown = useRef(false);
  const [look] = useState(() => (): void => {
    const synth = watched.current;
    if (!synth) return;
    const { sounding, waiting, voicePlaying: playing, microphoneOpen: microphone, liveState = 0 } = synth;
    // a catch from nothing is the whole bar again, as in the synth
    setLive((now) => (now.state === liveState ? now : !now.state ? { state: liveState, size: 0, start: 0 } : { ...now, state: liveState }));
    setSounding(sounding);
    setWaiting(waiting);
    setVoiceNow((now) => (now.playing === playing && now.microphone === microphone ? now : { playing, microphone }));
  });
  /** The lights follow the synth. It is made with the first note, so this runs again with each press and each start of the song. */
  const watch = (): void => {
    const synth = synthOf();
    if (!synth || !shown.current) return; // closed before the synth was ready
    watched.current?.watchers.delete(look);
    watched.current = synth;
    synth.watchers.add(look);
    look();
  };
  // Our own four presets until a pack brings its own; the test page has no wasm to ask
  useEffect(() => {
    if (useUpRoughTingStore.getState().voicePresets[instrumentId]) return;
    void ownTingVoicePresets().then((own) => {
      if (!useUpRoughTingStore.getState().voicePresets[instrumentId]) useUpRoughTingStore.getState().setVoicePresets(instrumentId, own);
    }).catch(() => {});
  }, [instrumentId]);
  /** The voice section plays through the synth, which is made with the first note or here. */
  const withSynth = (use: (synth: UpRoughTingSynth) => void): void => {
    const instrument = useInstrumentStore.getState().instruments.find((i) => i.id === instrumentId);
    if (!instrument) return;
    void getToneEngine().ensureInstrumentReady(instrument).then(() => {
      const synth = synthOf();
      if (!synth) return;
      use(synth);
      watch();
    });
  };
  const onVoicePreset = (): void => {
    const list = presets ?? [], now = tingVoiceValue(config, 'preset');
    // the next position the list has; after the last one, off
    const next = list.map((p) => p.position + 1).filter((n) => n > now).sort((a, b) => a - b)[0] ?? 0;
    change((c) => withTingVoicePresetNumber(c, list, next));
    setTold(next ? `Voice preset ${next}: ${list.find((p) => p.position === next - 1)?.name ?? ''}` : 'Voice preset Off: the voice section is silent');
  };
  const onMicrophone = (): void => withSynth((synth) => {
    if (synth.microphoneOpen) { synth.closeMicrophone(); return; }
    if (!tingVoiceRows(config).length) setTold('Microphone: choose a voice preset to hear it (orange button)');
    synth.openMicrophone().catch(() => notify.error('The microphone could not be opened.'));
  });
  useEffect(() => {
    shown.current = true;
    watch(); // takes over the lights of the synth as they are now
    return () => { shown.current = false; watched.current?.watchers.delete(look); };
  }, [instrumentId, playing]); // eslint-disable-line react-hooks/exhaustive-deps

  /** With Keys on the synth plays a hand note as the Keys pad: a pad that plays itself goes to the synth past that. Keys off: the note path. */
  const pastKeys = (asPad: boolean): UpRoughTingSynth | undefined => {
    const now = useInstrumentStore.getState().instruments.find((i) => i.id === instrumentId)?.upRoughTing;
    return asPad && tingKeys(now ?? {}).on ? synthOf() : undefined;
  };

  /** Bounce to Pad: the print takes a moment, so it lands in the kit of that moment. One undo step; no filled pad is taken. */
  const bounce = (): void => {
    const { problem, dry } = withTingBounce(config, pad, openPack());
    if (problem) { notify.warning(`Bounce to Pad: ${problem}`); return; }
    const from = tingPadName(pad);
    void tingOfflineHost().then((host) => printTingPad(host, dry ? withOnlyTingEffect(config, 0) : config, pad)).then((print) => {
      if (!print) { notify.warning(`Bounce to Pad: pad ${from} made no sound`); return; }
      let done = withTingBounce(config, pad, openPack());
      replaceKit(`Bounce pad ${from} to a pad`, (now) => (done = withTingBounce(now, pad, openPack(), { ...print, dry, name: `Bounce of ${from}` })).config);
      if (done.problem) notify.warning(`Bounce to Pad: ${done.problem}`);
      else notify.success(dry ? `Printed pad ${from} onto pad ${tingPadName(done.pad)}, whose bank adds the main effects as it plays. Undo takes it away`
        : `Printed pad ${from} with its effects onto pad ${tingPadName(done.pad)}, which plays it dry. Undo takes it away`);
    }).catch(() => notify.error('Bounce to Pad: the sound could not be printed'));
  };

  /** Chop to Pads: it overwrites pads, so it is one undo step, as a pack is. */
  const chop = (parts: number): void => {
    const { pads: filled, problem } = withTingChop(config, pad, parts);
    if (problem) { notify.warning(`Chop to Pads: ${problem}`); return; }
    replaceKit(`Chop pad ${tingPadName(pad)} to ${parts} pads`, (now) => withTingChop(now, pad, parts).config);
    notify.success(`Chopped pad ${tingPadName(pad)} onto ${tingPadName(filled[0])} to ${tingPadName(filled[parts - 1])}. Undo brings the pads back`);
  };

  /** `asPad`: a pad of the desktop view, which plays itself also with Keys on. `pressure`: of a repeat, see TingPlayPad. */
  const note = (key: number, down: boolean, asPad = false, pressure?: number): void => {
    const loud = pressure === undefined ? 0 : pressure || (synthOf()?.aftertouch ?? 0), velocity = loud ? loud / 255 : 0.8;
    tingRecord(`front:${instrumentId}:${key}`, instrumentId, key, down, loud ? midiVolumeColumn(Math.max(1, Math.round(velocity * 127))) : undefined, asPad); // first: a Loop pad is switched by what sounds until now
    const instrument = useInstrumentStore.getState().instruments.find((i) => i.id === instrumentId);
    if (!instrument) return;
    const engine = getToneEngine(), name = noteName(key);
    if (!down) { engine.triggerNoteRelease(instrumentId, name, Tone.now(), instrument); return; }
    void engine.ensureInstrumentReady(instrument).then(() => {
      // Let go before the synth was ready: starting now would leave the note on
      if ([...held.current.values()].includes(key)) {
        const past = pastKeys(asPad);
        if (past) past.padAttack(name, Tone.now(), velocity);
        else engine.triggerNoteAttack(instrumentId, name, Tone.now(), velocity, instrument);
      }
      watch();
    });
  };
  /** The switch of a bank: its pads pressed and let go at one time. A loop runs on after the key is let go. */
  const tapPads = (pads: number[]): void => {
    const instrument = useInstrumentStore.getState().instruments.find((i) => i.id === instrumentId);
    if (!instrument) return;
    tingRecordTogether(instrumentId, pads.map((p) => UP_ROUGH_TING_FIRST_NOTE + p), true); // first, as in `note`
    const engine = getToneEngine();
    void engine.ensureInstrumentReady(instrument).then(() => {
      const at = Tone.now(), past = pastKeys(true);
      for (const p of pads) {
        const name = noteName(UP_ROUGH_TING_FIRST_NOTE + p);
        if (past) past.padAttack(name, at, 0.8);
        else engine.triggerNoteAttack(instrumentId, name, at, 0.8, instrument);
        engine.triggerNoteRelease(instrumentId, name, at, instrument);
      }
      watch();
    });
  };
  /** The list is done: the pads it played are let go, and a Hear that still waits for the synth plays nothing. */
  const endHeard = (): void => {
    const pads = new Set(heard.current.map((h) => h.pad));
    heard.current = [];
    if (!pads.size) return;
    const synth = synthOf();
    for (const p of pads) synth?.releaseNote(noteName(UP_ROUGH_TING_FIRST_NOTE + p), undefined, HEAR_CHANNEL);
  };
  /** The panel closes: what it holds ends. */
  const leave = (): void => {
    for (const key of held.current.values()) note(key, false);
    endHeard();
  };
  const leaveRef = useRef(leave);
  useEffect(() => { leaveRef.current = leave; });
  useEffect(() => () => leaveRef.current(), []);

  const sendPunch = (punch: number, pressure: number): void => { const synth = synthOf(); if (synth) synth.punch(punch, pressure); else if (pressure) withSynth((made) => made.punch(punch, pressure)); };
  const punch = useTingPunch(sendPunch);
  const pressPad = useTingPadPressure((p, pressure) => synthOf()?.padPressure(p, pressure));
  /** The live loop: the press goes to the synth, the plate shows what the synth says after it. */
  const onLive = (state: 0 | 1 | 2): void => { synthOf()?.live(state); watch(); };
  const onLiveWindow = (window: { size?: number; start?: number }): void => { synthOf()?.liveWindow(window); setLive((now) => ({ ...now, ...window })); };

  /**
   * `id`: a pad of the kit, or with Keys on KEY_IDS + the front pad: the twelve pads are then the scale of the Keys pad, so no pad is
   * chosen and the note is the key that sounds. A repeat names its own pad, so the group can change under it.
   */
  const playPad: TingPlayPad = (id, down, pressure) => {
    if (!down) {
      const key = held.current.get(id);
      if (key === undefined) return;
      held.current.delete(id);
      note(key, false);
      setLit((now) => now.filter((p) => p !== id));
      return;
    }
    const key = id >= KEY_IDS ? tingScaleNote(keys, TING_KEY_PLACES[id - KEY_IDS]) : UP_ROUGH_TING_FIRST_NOTE + id;
    held.current.set(id, key);
    note(key, true, false, pressure);
    setLit((now) => [...now, id]);
  };
  /** Note Repeat of the box view. A pad that punches an effect in never comes here. Fine stands where the box has Shift. */
  const repeatPad = useTingRepeat(playPad, repeat, timing, { latch: fine, arpeggio: keys.on });
  const idOf = (front: number): number => (keys.on ? KEY_IDS + front : group * TING_GROUP_PADS + TING_KEY_PLACES[front]);
  /** What each front pad began: the group or Keys can change before it is let go. */
  const fronts = useRef(new Map<number, number>());
  const onPad = (front: number, down: boolean): void => {
    if (!down) {
      punch.hold(front, false); // nothing when it holds none
      const id = fronts.current.get(front);
      fronts.current.delete(front);
      if (id !== undefined) repeatPad(id, false);
      return;
    }
    if (punching) {
      if (front < UP_ROUGH_TING_PUNCHES.length) punch.hold(front, true);
      return;
    }
    const id = idOf(front);
    if (!keys.on) choosePad(instrumentId, id);
    fronts.current.set(front, id);
    pressPad(keys.on ? keys.pad : id);
    repeatPad(id, true);
  };

  /** The desktop view: a pad or a key of the drawn keyboard starts its own note. `slot` is past the ids of `playPad`. */
  const hold = (slot: number, key: number, down: boolean, asPad = false, pressure?: number): void => {
    if (down) { held.current.set(slot, key); note(key, true, asPad, pressure); return; }
    if (held.current.delete(slot)) note(key, false, asPad);
  };

  /** Loops change pitch with the song tempo, so a song without notes takes the tempo of the pack. One with notes keeps its own. */
  const followPack = (tempo?: number): void => {
    const { bpm, setBPM } = useTransportStore.getState();
    if (!tempo || tempo === bpm) return;
    if (songHasNoNotes()) { setBPM(tempo); return; }
    const semitones = Math.round(12 * Math.log2(bpm / tempo));
    if (semitones) notify.warning(`The pack is ${tempo} BPM, the song ${bpm} BPM: loops play ${Math.abs(semitones)} semitones ${semitones > 0 ? 'higher' : 'lower'}. At ${tempo} BPM they keep their pitch.`);
  };

  const saveKit = async (): Promise<void> => {
    try {
      const { bytes, notices } = await tingKitFile(instrumentId);
      const name = tingKitFileName(useProjectStore.getState().metadata?.name ?? '');
      downloadBlob(new Blob([bytes as BlobPart], { type: 'application/octet-stream' }), name);
      for (const notice of notices) notify.warning(notice);
      notify.success(`${name} saved for the Amiga player.`);
    } catch (error) {
      notify.error(error instanceof Error ? error.message : 'The Amiga kit could not be made.');
    }
  };

  const load = async (file: File): Promise<void> => {
    try {
      const pack = await openTingPack(new Uint8Array(await file.arrayBuffer()), file.name);
      const now = useInstrumentStore.getState().instruments.find((i) => i.id === instrumentId)?.upRoughTing ?? {};
      // The reader holds one pack, so the one before is closed even when this one cannot be loaded
      useUpRoughTingStore.getState().setPack(instrumentId, numberTingPack(now, pack));
      for (const notice of pack.notices) notify.warning(notice);
      const chosen = useUpRoughTingStore.getState().pads[instrumentId] ?? 0;
      // Reads every sound for the pads, so a damaged one throws here, before anything changes
      const loaded = pack.sounds.length ? loadTingPack(now, chosen, pack) : null;
      if (pack.presets.length) useUpRoughTingStore.getState().setVoicePresets(instrumentId, pack.presets);
      if (!loaded) return;
      if (loaded.whole) synthOf()?.triggerRelease();
      useUpRoughTingStore.getState().setPack(instrumentId, loaded.open);
      for (const notice of loaded.notices) notify.warning(notice);
      replaceKit(`Load ${file.name}`, () => loaded.config, () => { if (loaded.whole) followPack(tingPackTempo(pack)); });
      if (loaded.pad !== chosen) choosePad(instrumentId, loaded.pad);
      setMode('sound');
      setTold('');
    } catch (error) {
      notify.error(error instanceof Error ? error.message : `${file.name} could not be read.`);
    }
  };

  /** From the list: the sound goes on the chosen pad and the pad plays it, through the synth itself. */
  const hear = (number: number): void => {
    try {
      change((now) => {
        const next = number >= TING_FIRST_SYNTH_NUMBER ? withTingSynth(now, pad, number - TING_FIRST_SYNTH_NUMBER + 1) : withTingSound(now, pad, number, openPack());
        heard.current.push({ pad, before: now.pad?.[pad] ?? {}, after: next.pad?.[pad] ?? {} });
        return next;
      });
    } catch (error) { notify.error(error instanceof Error ? error.message : String(error)); return; }
    const instrument = useInstrumentStore.getState().instruments.find((i) => i.id === instrumentId);
    if (!instrument) return;
    const list = heard.current;
    void getToneEngine().ensureInstrumentReady(instrument).then(() => {
      const synth = synthOf();
      if (!synth) return;
      // the synth has the sounds of now before the pad plays, also when Cancel took this one back
      synth.applyConfig(useInstrumentStore.getState().instruments.find((i) => i.id === instrumentId)?.upRoughTing ?? {});
      if (heard.current !== list) return;
      // As a note of the song: it starts at once, also on a pad whose loop runs, and leaves the other loops alone
      synth.songAttack(noteName(UP_ROUGH_TING_FIRST_NOTE + pad), undefined, 0.8, undefined, HEAR_CHANNEL);
      watch();
    });
  };
  const openList = (): void => { heard.current = []; setListed(config); };
  const closeList = (keep: boolean): void => {
    const tried = heard.current;
    endHeard();
    if (!keep && listed && tried.length) change((now) => withoutTingHeard(now, listed.sounds ?? [], tried));
    setListed(null);
  };
  const openProject = (project: TingPackProject): void => {
    const opened = openPack();
    if (!opened) return;
    synthOf()?.triggerRelease();
    try { replaceKit(`Open project ${project.name}`, (now) => withTingProject(now, opened, project)); } catch (error) { notify.error(error instanceof Error ? error.message : String(error)); return; }
    const { synths = [], starts = [], other } = project;
    const { starts: written, told } = writeTingProject(instrumentId, project);
    setTold([
      `${project.name}: ${project.pads.length} pads read`,
      ...(synths.length ? [`${synths.length} synth pads with our own sounds`] : []),
      ...(other ? [`${other} pads without their sound`] : []),
      ...(starts.length ? [`${written} of ${starts.length} start loops written on row 0`] : []),
      ...told,
    ].join(', ') + '. Pad pitch: not read');
    if (written < starts.length) notify.warning(`${starts.length - written} loops that start with ${project.name} are not in the pattern: ${written ? 'there is no free channel for them.' : 'the song has notes already, or its format cannot hold them.'}`);
    setListed(null);
  };

  const projects = open?.pack.projects ?? [], project = projects.find((p) => p.name === projectName) ?? projects[0];
  const stored = config.sounds?.length ?? 0;

  const effect = tingShownEffect(config);
  const pages = PAGES[mode];
  const [x, y] = (mode === 'effect' ? EFFECT_PAGES[effect] : pages?.[page % pages.length]) ?? [];
  const fader: Control = ['group', UP_ROUGH_TING_PARAMS.group[tingValue(config, 'group', group, 'faderTarget')].key];

  const position = (control?: Control): number => (!control ? 0 : isTempo(control) ? Math.min(1, Math.max(0, (songTempo * 100 - TEMPO.min) / (TEMPO.max - TEMPO.min))) : control[0] === 'voice' ? tingVoicePosition(config, control[1]) : tingPosition(config, control[0], indexOf(control[0]), control[1]));
  const turn = (control?: Control) => (value: number): void => {
    if (!control) return;
    if (isTempo(control)) {
      turnTingTempo(value);
      return;
    }
    const [block, key] = control;
    change((now) => (block === 'voice' ? withTingVoicePosition(now, key, value) : withTingPosition(now, block, indexOf(block), key, value)));
  };
  /** Name, value, and whether the sound follows yet. */
  const say = (control: Control): string => {
    const [block, key] = control;
    if (isTempo(control)) return `Tempo ${songTempo.toFixed(1)}`;
    if (block === 'voice') return `${tingVoiceParam(key)!.label} ${tingVoiceValue(config, key)}`;
    const p = tingParam(block, key)!, value = tingValue(config, block, indexOf(block), key);
    const shown = p.options?.[value - p.min] ?? (/^hundredths/.test(p.unit) ? (value / 100).toFixed(2) : String(value));
    return `${p.label} ${shown}${UP_ROUGH_TING_SILENT.has(`${block}.${key}`) ? ' (no sound yet)' : ''}`;
  };

  /** Keys goes on with the chosen pad. What sounds goes on too: the synth knows the key each held note began with. */
  const onKeys = (on: boolean): void => change((now) => withTingKeys(now, on ? { on, pad } : { on }));

  const onStep = (direction: -1 | 1): void => {
    if (keys.on) change((now) => withTingKeys(now, { octave: tingKeys(now).octave + direction }));
    else if (mode === 'sound') {
      // A pack opened on another instrument closes this one: its sounds can no longer be read
      try { change((now) => stepTingSound(now, pad, direction, openPack())); } catch (error) { notify.error(error instanceof Error ? error.message : String(error)); }
    }
    else if (mode === 'effect') change((now) => withOnlyTingEffect(now, tingShownEffect(now) + direction));
    else if (mode === 'sample') { if (direction > 0) fileInput.current?.click(); }
    else if (mode === 'loop') onLive(direction > 0 ? 1 : 2); // Plus catches the last bar, Minus leaves on the next bar line
    else if (mode === 'chop') setParts(TING_CHOP_PARTS[Math.min(TING_CHOP_PARTS.length - 1, Math.max(0, TING_CHOP_PARTS.indexOf(parts) + direction))]);
    else if (mode === 'timing') setTiming(Math.min(TING_REPEAT_NAMES.length - 1, Math.max(0, timing + direction)));
    else if (pages && pages.length > 1) setPage((page + direction + pages.length) % pages.length);
  };

  const sound = tingSoundOf(config, pad), preset = tingSynthOf(config, pad);
  /** In the Loop mode knobs X and Y are the length and the start of the live loop, as the two knobs of the desktop plate. */
  const liveKnobs = mode === 'loop';
  const middle = punching ? 'Punch: hold a pad. Effect again: back' : told ? told : mode === 'sample' ? 'Plus: open a sample for this pad, or a pack for all pads'
    : mode === 'loop' ? `Live loop ${TING_LIVE_STATES[live.state]}  X ${TING_LIVE_SIZES[live.size]}  Y Start ${live.start}  Plus: catch the last bar  Minus: leave on the bar  Loop again: leave now`
    : mode === 'commit' ? 'Commit again: print this pad with its effects to an empty pad'
    : mode === 'timing' ? `Note Repeat ${repeat ? 'On' : 'Off'}  Timing ${TING_REPEAT_NAMES[timing]}  Minus Plus: Timing  ${repeat ? `Fine: pads stay on${keys.on ? ', Keys: in turn' : ''}  ` : ''}Timing again: Note Repeat ${repeat ? 'Off' : 'On'}`
    : mode === 'effect' && !x ? 'Effect Off. Plus: next effect. Effect again: punch'
      : x ? [mode === 'effect' && tingParam('master', 'effect')!.options![effect], `X ${say(x)}`, y && `Y ${say(y)}`, mode === 'sound' && 'Sound again: list', mode === 'effect' && 'Effect again: punch', mode === 'chop' && `${parts} parts  Minus Plus: parts  Chop again: chop to pads`].filter(Boolean).join('  ')
        : `${TING_MODES[mode].label} has no function here: use the tracker`;
  const screen = [
    `${TING_GROUPS[group]} ${TING_PAD_LABELS[TING_KEY_PLACES.indexOf(pad % TING_GROUP_PADS)]}  ${preset ? `Synth ${preset} ${TING_SYNTH_NAMES[preset - 1]}` : sound ? `${sound.number} ${sound.name}` : 'empty'}`,
    `${TING_MODES[mode].label}${pages && pages.length > 1 ? ` ${page + 1} of ${pages.length}` : ''}`,
    keys.on ? `Keys ${keysPadName} ${tingKeysRootName(keys)} ${TING_SCALES[keys.scale].name}  X scale  Y key  Minus Plus octave` : middle,
    choosingTarget ? 'Press a pad: what the fader moves' : `Fader ${say(fader)}`,
  ];
  const silent = (c?: Control): boolean => !!c && UP_ROUGH_TING_SILENT.has(`${c[0]}.${c[1]}`);
  // every mark from the state above; the instrument has no level meter, so the bars are the Level each group is set to
  const display = {
    lines: screen,
    readout: mode === 'tempo' ? songTempo.toFixed(1) : mode === 'effect' ? String(effect) : preset ? String(preset) : sound ? String(sound.number) : '--',
    readoutKind: mode === 'tempo' ? 'BPM' as const : mode === 'effect' ? 'Effect' as const : 'Sound' as const,
    page: pages ? page % pages.length : 0, pages: pages?.length ?? 1,
    groupLevels: TING_GROUPS.map((_, g) => tingPosition(config, 'group', g, 'level')),
    groupSounding: TING_GROUPS.map((_, g) => !!sounding[g]),
    loaded: !!sound || preset > 0, noSoundYet: [x, y, fader].some(silent),
    emptyPattern, undo: canUndo, compressor: tingValue(config, 'master', 0, 'masterDrive') > 0, synthPad: preset > 0, loop: live.state !== 0,
    stretch: !preset && !!sound && [1, 2].includes(tingValue(config, 'pad', pad, 'timeMode')), channels: preset ? 0 as const : sound?.channels ?? 0 as const,
  };

  const voice: UpRoughTingVoiceFrontProps = {
      preset: tingVoiceValue(config, 'preset'), slot: tingVoiceValue(config, 'slot'), playing: voiceNow.playing > 0, microphone: voiceNow.microphone, shaking,
      level: tingVoicePosition(config, 'level'), handle: tingVoicePosition(config, 'handle'),
      onPreset: onVoicePreset,
      onSlot: () => change((now) => withTingVoiceValue(now, 'slot', tingVoiceValue(now, 'slot') % TING_VOICE_SLOTS + 1)),
      onPlay: (down) => withSynth((synth) => synth.voicePlay(down)),
      onMicrophone,
      onShake: (down) => { setShaking(down); change((now) => withTingVoiceValue(now, 'shake', down ? TING_VOICE_ONE : 0)); },
      onLevel: turn(['voice', 'level']), onHandle: turn(['voice', 'handle']),
  };

  return (
    <>
      {/* The pack belongs to the whole instrument, so its one place is above both views */}
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <TingViewSwitch view={view} onView={setView} />
        <Button size="sm" title="Load a pack: its sounds replace the pads of the whole instrument" onClick={() => fileInput.current?.click()}>Load Pack</Button>
        <Button size="sm" title="Make a sound pack of your own and save it as a file that Load Pack opens" onClick={() => setCreating(true)}>Create Pack</Button>
        <Button size="sm" title="Save the controls, sounds and song as one file for the Up Rough Ting player on the Amiga" onClick={() => void saveKit()}>Save Amiga Kit</Button>
        {/* The open pack is not stored with the song: after a reload only its sounds are left, and this says so */}
        <span data-ting-pack className="min-w-0 max-w-full truncate text-[11px] text-text-secondary" title={open?.pack.name}>
          {open ? open.pack.name : stored ? `No pack open, ${stored} ${stored === 1 ? 'sound' : 'sounds'} stored in the instrument` : 'No pack loaded'}
        </span>
        {project && (
          <>
            <CustomSelect value={project.name} onChange={setProjectName} options={projects.map((p) => ({ value: p.name, label: p.name }))} prefix="Project"
              title="Project of the pack. Its patterns and scenes go only into a song without notes." />
            <Button size="sm" title="All 48 pads get the sounds of the project" onClick={() => openProject(project)}>Open project</Button>
          </>
        )}
      </div>
      {view === 'desktop' ? (
        <UpRoughTingDesktop
          config={config} change={change} pad={pad} onChoosePad={(next) => choosePad(instrumentId, next)} sounding={sounding} waiting={waiting} onTapPads={tapPads}
          onPad={(p, down, pressure) => { if (down && pressure === undefined) pressPad(p); hold(DESK_PADS + p, UP_ROUGH_TING_FIRST_NOTE + p, down, true, pressure); }} onNote={(key, down) => { if (down) pressPad(keys.pad); hold(DESK_KEYS + key, key, down); }} onKeys={onKeys}
          onSoundList={openList} onLoad={() => fileInput.current?.click()}
          display={display} playing={playing} recording={recording} voice={voice}
          onPunch={sendPunch} onChop={chop} onBounce={bounce} live={{ ...live, onLive, onWindow: onLiveWindow }}
        />
      ) : (
      <UpRoughTingHardware
        group={group} mode={mode} faderTarget={tingValue(config, 'group', group, 'faderTarget')} choosingTarget={choosingTarget}
        keys={keys.on} fine={fine} recording={recording} playing={playing}
        volume={position(['master', 'volume'])} x={keys.on ? keys.scale / (TING_SCALES.length - 1) : liveKnobs ? live.size / (TING_LIVE_SIZES.length - 1) : position(x)} y={keys.on ? keys.key / 11 : liveKnobs ? live.start / 255 : position(y)} fader={position(fader)} display={display}
        litPads={punching ? punch.held : TING_KEY_PLACES.flatMap((place, front) => (lit.includes(idOf(front)) || (sounding[group] ?? 0) >> place & 1 ? [front] : []))}
        punches={punching ? TING_PAD_LABELS.map((_, i) => UP_ROUGH_TING_PUNCHES[i] ?? '') : undefined}
        chosenPad={TING_KEY_PLACES.indexOf(pad % TING_GROUP_PADS)}
        onGroup={(next) => choosePad(instrumentId, next * TING_GROUP_PADS + pad % TING_GROUP_PADS)}
        onMode={(next) => {
          if (next === 'sound' && mode === 'sound') openList();
          // a key pressed again does its second function, as Sound and Effect do: one pointer cannot hold two keys
          if (next === mode && mode === 'loop') onLive(0);
          if (next === mode && mode === 'chop') chop(parts);
          if (next === mode && mode === 'commit') bounce();
          if (next === mode && mode === 'timing') setRepeat(!repeat);
          for (const p of punch.held) punch.hold(p, false);
          setPunching(next === 'effect' && mode === 'effect' && !punching);
          setMode(next); setPage(0); setTold('');
        }}
        onPad={onPad}
        onFaderTarget={(target) => { change((now) => withTingValue(now, 'group', group, 'faderTarget', target)); setChoosingTarget(false); }}
        onChoosingTarget={setChoosingTarget} onKeys={onKeys} onFine={setFine}
        onRecord={() => useEditorStore.getState().toggleRecordMode()}
        onPlay={() => { if (playing) stopPlayback(); else playSong(); }}
        onStep={onStep}
        onVolume={turn(['master', 'volume'])} onX={keys.on ? (v) => change((now) => withTingKeysPosition(now, 'scale', v)) : liveKnobs ? (v) => onLiveWindow({ size: Math.round(v * (TING_LIVE_SIZES.length - 1)) }) : turn(x)} onY={keys.on ? (v) => change((now) => withTingKeysPosition(now, 'key', v)) : liveKnobs ? (v) => onLiveWindow({ start: Math.round(v * 255) }) : turn(y)} onFader={turn(fader)}
        voice={voice}
      >
        <div className="w-full max-w-3xl"><HybridPlotRow plots={tingPlots(config, pad, PLOT_HUES.map((hue) => resolveColor(`var(--hue-${hue})`)))} /></div>
        <UpRoughTingKeysEditor config={config} change={change} onKeys={onKeys} padName={keysPadName} />
        <UpRoughTingVoiceEditor config={config} change={change} />
      </UpRoughTingHardware>
      )}
      {listed && (
        <UpRoughTingSoundList
          padName={screen[0].split('  ')[0]} sounds={[...listTingSounds(config, openPack()), ...TING_SYNTH_SOUNDS]} current={preset ? TING_FIRST_SYNTH_NUMBER + preset - 1 : tingValue(config, 'pad', pad, 'sound')}
          projects={[]} onHear={hear} onProject={openProject} onClose={closeList}
        />
      )}
      {creating && <UpRoughTingPackCreator config={config} open={open} onClose={() => setCreating(false)} />}
      <input
        ref={fileInput} type="file" accept={FILES} style={{ display: 'none' }} aria-label="Sample or pack file"
        onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void load(file); }}
      />
    </>
  );
};
