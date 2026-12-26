/**
 * UpRoughTingPanel.tsx - the drawn front of Up Rough Ting on a stored instrument: what each button and knob does.
 * The drawing is UpRoughTingFront.tsx; the controls are upRoughTingParams.ts.
 */
import React, { useEffect, useRef, useState } from 'react';
import * as Tone from 'tone';
import { useEditorStore } from '@stores/useEditorStore';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { notify } from '@stores/useNotificationStore';
import { useTransportStore } from '@stores/useTransportStore';
import { useUpRoughTingStore } from '@stores/useUpRoughTingStore';
import { getToneEngine } from '@engine/ToneEngine';
import { playSong, stopPlayback } from '@engine/keyboard/commands/transport';
import {
  listTingSounds, loadTingPack, numberTingPack, stepTingSound, tingParam, tingPosition, tingSoundOf, tingValue, TING_GROUP_PADS,
  withTingPosition, withTingProject, withTingSound, withTingValue, type OpenTingPack,
} from '@engine/upRoughTing/upRoughTingKit';
import { openTingPack, type TingPackProject } from '@engine/upRoughTing/upRoughTingPacks';
import type { UpRoughTingSynth } from '@engine/upRoughTing/UpRoughTingSynth';
import { resolveColor } from '@components/ui/controlColor';
import { HybridPlotRow } from '../../controls/AmigaHybridSongControls';
import { tingPlots } from '../../curves/upRoughTingCurves';
import { UP_ROUGH_TING_FIRST_NOTE, UP_ROUGH_TING_PARAMS, UP_ROUGH_TING_SILENT, type UpRoughTingBlock, type UpRoughTingConfig } from '@engine/upRoughTing/upRoughTingParams';
import { noteName } from '../usePanelKeys';
import { UpRoughTingSoundList } from './UpRoughTingSoundList';
import { TING_GROUPS, TING_MODES, TING_PAD_LABELS, UpRoughTingHardware, type TingMode } from './UpRoughTingFront';

type Control = readonly [block: UpRoughTingBlock, key: string];
type Page = readonly [x: Control, y?: Control];

/** Front order 7 8 9 4 5 6 1 2 3 dot 0 ENTER to the place in the group, lowest note first. */
const PAD_IN_GROUP = [9, 10, 11, 6, 7, 8, 3, 4, 5, 0, 1, 2] as const;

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
  chop: [[['pad', 'trimStart'], ['pad', 'trimLength']]],
  tempo: [[['master', 'tempo']]],
  output: [
    [['master', 'masterDrive'], ['master', 'masterSpeed']], [['master', 'duckSource'], ['master', 'duckTargets']],
    [['master', 'duckLength'], ['master', 'duckShape']], [['master', 'effectSolo']],
  ],
};

const FILES = '.zip,.json,.wav,.pak';
const PLOT_HUES = ['cyan', 'violet'] as const;

export const UpRoughTingPanel: React.FC<{ instrumentId?: number }> = ({ instrumentId = -1 }) => {
  const config: UpRoughTingConfig = useInstrumentStore((s) => s.instruments.find((i) => i.id === instrumentId)?.upRoughTing) ?? {};
  const pad = useUpRoughTingStore((s) => s.pads[instrumentId] ?? 0);
  const choosePad = useUpRoughTingStore((s) => s.choosePad);
  const playing = useTransportStore((s) => s.isPlaying);
  const recording = useEditorStore((s) => s.recordMode);
  const [mode, setMode] = useState<TingMode>('sound');
  const [page, setPage] = useState(0);
  const [choosingTarget, setChoosingTarget] = useState(false);
  const [keys, setKeys] = useState(false);
  const [fine, setFine] = useState(false);
  const [lit, setLit] = useState<readonly number[]>([]);
  /** Which pads sound, from the synth: 12 bits a group. */
  const [sounding, setSounding] = useState<readonly number[]>([]);
  /** The sound list is open: the instrument as it was before, for Cancel. */
  const [listed, setListed] = useState<UpRoughTingConfig | null>(null);
  /** What the last opened project left unread, on the display until the next mode. */
  const [told, setTold] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const open = useRef<OpenTingPack | null>(null);
  /** The note each front pad started, so that it ends when the group changed under the finger. */
  const held = useRef(new Map<number, number>());

  const group = Math.floor(pad / TING_GROUP_PADS);
  const indexOf = (block: UpRoughTingBlock): number => (block === 'pad' ? pad : block === 'group' ? group : 0);

  // Knob moves can come faster than renders: every change starts from what the store holds now
  const change = (edit: (now: UpRoughTingConfig) => UpRoughTingConfig): void => {
    const { instruments, updateInstrument } = useInstrumentStore.getState();
    const instrument = instruments.find((i) => i.id === instrumentId);
    if (!instrument) return;
    const now = instrument.upRoughTing ?? {}, next = edit(now);
    if (next !== now) updateInstrument(instrumentId, { upRoughTing: next });
  };

  const synthOf = (): UpRoughTingSynth | undefined => {
    const instrument = useInstrumentStore.getState().instruments.find((i) => i.id === instrumentId);
    const synth = instrument && getToneEngine().getInstrument(instrumentId, instrument);
    return synth && 'sounding' in synth ? synth as UpRoughTingSynth : undefined;
  };
  /** The lights follow the synth. It is made with the first note, so this runs again with each press and each start of the song. */
  const watch = (): void => {
    const synth = synthOf();
    if (!synth) return;
    synth.onSounding = () => setSounding(synth.sounding);
    setSounding(synth.sounding);
  };
  useEffect(watch, [instrumentId, playing]); // eslint-disable-line react-hooks/exhaustive-deps

  const note = (key: number, down: boolean): void => {
    const instrument = useInstrumentStore.getState().instruments.find((i) => i.id === instrumentId);
    if (!instrument) return;
    const engine = getToneEngine(), name = noteName(key);
    if (!down) { engine.triggerNoteRelease(instrumentId, name, Tone.now(), instrument); return; }
    void engine.ensureInstrumentReady(instrument).then(() => {
      // Let go before the synth was ready: starting now would leave the note on
      if ([...held.current.values()].includes(key)) engine.triggerNoteAttack(instrumentId, name, Tone.now(), 0.8, instrument);
      watch();
    });
  };
  const noteRef = useRef(note);
  useEffect(() => { noteRef.current = note; });
  useEffect(() => {
    const down = held.current;
    return () => {
      for (const key of down.values()) noteRef.current(key, false);
      open.current?.pack.close();
    };
  }, []);

  const onPad = (front: number, down: boolean): void => {
    if (down) {
      const next = group * TING_GROUP_PADS + PAD_IN_GROUP[front];
      choosePad(instrumentId, next);
      held.current.set(front, UP_ROUGH_TING_FIRST_NOTE + next);
      note(UP_ROUGH_TING_FIRST_NOTE + next, true);
      setLit((now) => [...now, front]);
      return;
    }
    const key = held.current.get(front);
    if (key === undefined) return;
    held.current.delete(front);
    note(key, false);
    setLit((now) => now.filter((p) => p !== front));
  };

  const load = async (file: File): Promise<void> => {
    try {
      const pack = await openTingPack(new Uint8Array(await file.arrayBuffer()), file.name);
      const now = useInstrumentStore.getState().instruments.find((i) => i.id === instrumentId)?.upRoughTing ?? {};
      const opened = numberTingPack(now, pack);
      open.current = opened;
      for (const notice of pack.notices) notify.warning(notice);
      if (pack.presets.length) notify.warning(`${pack.name || file.name}: ${pack.presets.length} effect presets read. The voice section that plays them is not built yet.`);
      if (!pack.sounds.length) return;
      const chosen = useUpRoughTingStore.getState().pads[instrumentId] ?? 0;
      const next = loadTingPack(now, chosen, opened);
      if (next === now) notify.warning('No empty pad in this group. Press Sound twice for the list of sounds, or Minus and Plus, to put a sound of the pack on a pad.');
      change(() => next);
      setMode('sound');
    } catch (error) {
      notify.error(error instanceof Error ? error.message : `${file.name} could not be read.`);
    }
  };

  /** From the list: the sound goes on the chosen pad and the pad plays it, through the synth itself. */
  const hear = (number: number): void => {
    try { change((now) => withTingSound(now, pad, number, open.current)); } catch (error) { notify.error(error instanceof Error ? error.message : String(error)); return; }
    const instrument = useInstrumentStore.getState().instruments.find((i) => i.id === instrumentId);
    if (!instrument) return;
    void getToneEngine().ensureInstrumentReady(instrument).then(() => {
      const synth = synthOf();
      if (!synth) return;
      // the sound before must be gone and the new one there before the pad plays: a second press of a running loop would switch it off
      synth.triggerRelease();
      synth.applyConfig(instrument.upRoughTing ?? {});
      synth.triggerAttack(noteName(UP_ROUGH_TING_FIRST_NOTE + pad), undefined, 0.8);
      watch();
    });
  };
  const closeList = (keep: boolean): void => {
    synthOf()?.triggerRelease();
    // shortcut: Cancel puts the whole instrument back, also a knob a MIDI controller turned meanwhile; put back the pad alone when that is reported
    if (!keep && listed) change(() => listed);
    setListed(null);
  };
  const openProject = (project: TingPackProject): void => {
    const opened = open.current;
    if (!opened) return;
    synthOf()?.triggerRelease();
    try { change((now) => withTingProject(now, opened, project)); } catch (error) { notify.error(error instanceof Error ? error.message : String(error)); return; }
    setTold(`${project.name}: ${project.pads.length} pads read${project.other ? `, ${project.other} synth pads, not built yet` : ''}. Patterns, scenes, pad changes: not read`);
    setListed(null);
  };

  const effect = tingValue(config, 'master', 0, 'effect');
  const pages = PAGES[mode];
  const [x, y] = (mode === 'effect' ? EFFECT_PAGES[effect] : pages?.[page % pages.length]) ?? [];
  const fader: Control = ['group', UP_ROUGH_TING_PARAMS.group[tingValue(config, 'group', group, 'faderTarget')].key];

  const position = (control?: Control): number => (control ? tingPosition(config, control[0], indexOf(control[0]), control[1]) : 0);
  const turn = (control?: Control) => (value: number): void => {
    if (control) change((now) => withTingPosition(now, control[0], indexOf(control[0]), control[1], value));
  };
  /** Name, value, and whether the sound follows yet. */
  const say = (control: Control): string => {
    const [block, key] = control, p = tingParam(block, key)!, value = tingValue(config, block, indexOf(block), key);
    const shown = p.options?.[value - p.min] ?? (/^hundredths/.test(p.unit) ? (value / 100).toFixed(2) : String(value));
    return `${p.label} ${shown}${UP_ROUGH_TING_SILENT.has(`${block}.${key}`) ? ' (no sound yet)' : ''}`;
  };

  const onStep = (direction: -1 | 1): void => {
    if (mode === 'sound') {
      // A pack opened on another instrument closes this one: its sounds can no longer be read
      try { change((now) => stepTingSound(now, pad, direction, open.current)); } catch (error) { notify.error(error instanceof Error ? error.message : String(error)); }
    }
    else if (mode === 'effect') change((now) => withTingValue(now, 'master', 0, 'effect', tingValue(now, 'master', 0, 'effect') + direction));
    else if (mode === 'sample') { if (direction > 0) fileInput.current?.click(); }
    else if (pages && pages.length > 1) setPage((page + direction + pages.length) % pages.length);
  };

  const sound = tingSoundOf(config, pad);
  const middle = told ? told : mode === 'sample' ? 'Plus: open a sample, a riddim zip or a pack'
    : mode === 'effect' && !x ? 'Effect Off. Plus: next effect'
      : x ? [mode === 'effect' && tingParam('master', 'effect')!.options![effect], `X ${say(x)}`, y && `Y ${say(y)}`, mode === 'sound' && 'Sound again: list'].filter(Boolean).join('  ')
        : `${TING_MODES[mode].label} has no function here: use the tracker`;
  const screen = [
    `${TING_GROUPS[group]} ${TING_PAD_LABELS[PAD_IN_GROUP.indexOf((pad % TING_GROUP_PADS) as (typeof PAD_IN_GROUP)[number])]}  ${sound ? `${sound.number} ${sound.name}` : 'empty'}`,
    `${TING_MODES[mode].label}${pages && pages.length > 1 ? ` ${page + 1} of ${pages.length}` : ''}${keys ? '  Keys has no function yet' : ''}`,
    middle,
    choosingTarget ? 'Press a pad: what the fader moves' : `Fader ${say(fader)}`,
  ];

  return (
    <>
      <UpRoughTingHardware
        group={group} mode={mode} faderTarget={tingValue(config, 'group', group, 'faderTarget')} choosingTarget={choosingTarget}
        keys={keys} fine={fine} recording={recording} playing={playing}
        volume={position(['master', 'volume'])} x={position(x)} y={position(y)} fader={position(fader)} screen={screen}
        litPads={PAD_IN_GROUP.flatMap((place, front) => (lit.includes(front) || (sounding[group] ?? 0) >> place & 1 ? [front] : []))}
        chosenPad={PAD_IN_GROUP.indexOf((pad % TING_GROUP_PADS) as (typeof PAD_IN_GROUP)[number])}
        onGroup={(next) => choosePad(instrumentId, next * TING_GROUP_PADS + pad % TING_GROUP_PADS)}
        onMode={(next) => { if (next === 'sound' && mode === 'sound') setListed(config); setMode(next); setPage(0); setTold(''); }}
        onPad={onPad}
        onFaderTarget={(target) => { change((now) => withTingValue(now, 'group', group, 'faderTarget', target)); setChoosingTarget(false); }}
        onChoosingTarget={setChoosingTarget} onKeys={setKeys} onFine={setFine}
        onRecord={() => useEditorStore.getState().toggleRecordMode()}
        onPlay={() => { if (playing) stopPlayback(); else playSong(); }}
        onStep={onStep}
        onVolume={turn(['master', 'volume'])} onX={turn(x)} onY={turn(y)} onFader={turn(fader)}
      >
        <div className="w-full max-w-3xl"><HybridPlotRow plots={tingPlots(config, pad, PLOT_HUES.map((hue) => resolveColor(`var(--hue-${hue})`)))} /></div>
      </UpRoughTingHardware>
      {listed && (
        <UpRoughTingSoundList
          padName={screen[0].split('  ')[0]} sounds={listTingSounds(config, open.current)} current={tingValue(config, 'pad', pad, 'sound')}
          projects={open.current?.pack.projects ?? []} onHear={hear} onProject={openProject} onClose={closeList}
        />
      )}
      <input
        ref={fileInput} type="file" accept={FILES} style={{ display: 'none' }} aria-label="Sample or pack file"
        onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void load(file); }}
      />
    </>
  );
};
