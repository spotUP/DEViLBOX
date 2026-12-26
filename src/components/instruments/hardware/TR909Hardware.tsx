/**
 * TR909Hardware.tsx - drawn front panel for the TR-909 (synthType TR909, engine src/engine/tr909).
 * Original drawing in the manner of the Roland TR-909, built from the shared realistic parts (realParts.tsx): painted
 * case with grey end cheeks, nine voice sections of small black knobs over sixteen cream keys, each key under the
 * voice it plays, its lamp in the cap. Not a copy of the maker's artwork, and nothing taken from the ReBirth port.
 * Between voices and keys the machine's middle band (owner 2026-12-26: "Draw it and wire it"): Start and
 * Stop / Continue are the app's Play Song, the display and the Tempo knob are the song tempo, Volume is the
 * instrument's volume. What the engine has no counterpart for (track modes, Total Accent) is print, not a control.
 * Pattern Write turns the sixteen keys into the steps of the current pattern for one voice, Pattern Play turns them back
 * into drum pads; Instrument Select takes the next key as the voice (usePanelSteps.ts: the pattern is the only sequence).
 * Every knob is a control of TR909_LAYOUT (range and default have one source) and is stored at
 * instrument.tr909.<drum>.<param>, the block the engine reads on each hit.
 * Inventory: thoughts/shared/research/tr909-parameter-audit-2026-12-26.md.
 *
 * The panel edits the instrument through the store, not through `parameters`: the editor, the pop-out window and
 * the tracker all hand a drawn panel instrument.parameters, and the 909 keeps its knobs in instrument.tr909.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as Tone from 'tone';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useTransportStore } from '@stores/useTransportStore';
import { useFT2ToolbarActions } from '@stores/useFT2ToolbarActions';
import { playSong, stopPlayback } from '@engine/keyboard/commands/transport';
import { getToneEngine } from '@engine/ToneEngine';
import { notify } from '@stores/useNotificationStore';
import { TR909_KIT, resolveTR909Note } from '@engine/drumNoteMap';
import { resolveTR909Type } from '@engine/tr909/createTR909Instrument';
import { midiToNoteValue, noteValueToMidi } from '@/lib/tracker/noteValue';
import type { TR909DrumType, TR909KitConfig } from '@engine/tr909/TR909Synth';
import { TR909_LAYOUT } from '@/constants/synthLayouts/tr909';
import { MODULE_PANEL_HOST, ModulePanel, PanelLabel, PANEL_INK, PANEL_TEXT } from './eurorack/ModulePanel';
import { RealDefs, RealSurface, RealSeam, RealKey, RealGlass, RealNote, RealPrintBar, realKnob } from './realParts';
import { STEPS, stepName, usePanelSteps, useStepPlayhead } from './usePanelSteps';
import { EurorackKnob } from './eurorack/EurorackKnob';

interface TR909HardwareProps {
  instrumentId?: number;
}

type Param = 'level' | 'tune' | 'decay' | 'attack' | 'tone' | 'snappy';
/** [drum, parameter, column in the section, row, print under the knob, accessible name where the print is not enough] */
type KnobSpot = [drum: TR909DrumType, param: Param, col: 0 | 1, row: 0 | 1, print: string, name?: string];
/** [drum, velocity, accessible name, print under the key] */
type KeySpot = [drum: TR909DrumType, velocity: number, name: string, print: string];
interface Section { title: string; col: number; knobs: KnobSpot[]; keys: KeySpot[] }

const tom = (title: string, col: number, drum: TR909DrumType): Section => ({
  title, col,
  knobs: [[drum, 'tune', 0, 0, 'Tune'], [drum, 'level', 1, 0, 'Level'], [drum, 'decay', 0, 1, 'Decay']],
  keys: [[drum, 0.5, `Play ${title} soft`, 'Soft'], [drum, 1, `Play ${title}`, 'Loud']],
});

/** Sixteen columns: a knob column stands over the key of the same number, as the voices stand over the keys of a 909. */
// eslint-disable-next-line react-refresh/only-export-components
export const TR909_SECTIONS: Section[] = [
  {
    title: 'Bass Drum', col: 0,
    knobs: [['kick', 'tune', 0, 0, 'Tune'], ['kick', 'level', 1, 0, 'Level'], ['kick', 'attack', 0, 1, 'Attack'], ['kick', 'decay', 1, 1, 'Decay']],
    keys: [['kick', 0.5, 'Play Bass Drum soft', 'Soft'], ['kick', 1, 'Play Bass Drum', 'Loud']],
  },
  {
    title: 'Snare Drum', col: 2,
    knobs: [['snare', 'tune', 0, 0, 'Tune'], ['snare', 'level', 1, 0, 'Level'], ['snare', 'tone', 0, 1, 'Tone'], ['snare', 'snappy', 1, 1, 'Snappy']],
    keys: [['snare', 0.5, 'Play Snare Drum soft', 'Soft'], ['snare', 1, 'Play Snare Drum', 'Loud']],
  },
  tom('Low Tom', 4, 'tomLow'),
  tom('Mid Tom', 6, 'tomMid'),
  tom('High Tom', 8, 'tomHigh'),
  { title: 'Rim Shot', col: 10, knobs: [['rimshot', 'level', 0, 0, 'Level']], keys: [['rimshot', 1, 'Play Rim Shot', 'Shot']] },
  { title: 'Hand Clap', col: 11, knobs: [['clap', 'level', 0, 0, 'Level']], keys: [['clap', 1, 'Play Hand Clap', 'Clap']] },
  {
    title: 'Hi-Hat', col: 12,
    knobs: [
      ['closedHat', 'level', 0, 0, 'Closed\nLevel', 'Closed Hi-Hat Level'], ['openHat', 'level', 1, 0, 'Open\nLevel', 'Open Hi-Hat Level'],
      ['closedHat', 'decay', 0, 1, 'Closed\nDecay', 'Closed Hi-Hat Decay'], ['openHat', 'decay', 1, 1, 'Open\nDecay', 'Open Hi-Hat Decay'],
    ],
    keys: [['closedHat', 1, 'Play Closed Hi-Hat', 'Closed'], ['openHat', 1, 'Play Open Hi-Hat', 'Open']],
  },
  {
    title: 'Cymbal', col: 14,
    knobs: [
      ['crash', 'level', 0, 0, 'Crash\nLevel', 'Crash Cymbal Level'], ['ride', 'level', 1, 0, 'Ride\nLevel', 'Ride Cymbal Level'],
      ['crash', 'tune', 0, 1, 'Crash\nTune', 'Crash Cymbal Tune'], ['ride', 'tune', 1, 1, 'Ride\nTune', 'Ride Cymbal Tune'],
    ],
    keys: [['crash', 1, 'Play Crash Cymbal', 'Crash'], ['ride', 1, 'Play Ride Cymbal', 'Ride']],
  },
];

const KNOB_DEFS = new Map(
  (TR909_LAYOUT.tabs ?? []).flatMap((t) => t.sections).flatMap((s) => s.controls)
    .flatMap((c) => (c.type === 'knob' ? [[c.key, c] as const] : [])),
);

/** The voice names of the step keys. */
const VOICE_NAMES = new Map(TR909_SECTIONS.flatMap((s) => s.keys.map(([drum, , name]) => [drum, name.replace(/^Play | soft$/g, '')] as const)));

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
/** The note that plays `drum` in kit mode (drumNoteMap: one drum per note name, octave 4 = untransposed). */
const noteOf = (drum: TR909DrumType): string => `${NOTE_NAMES[TR909_KIT.indexOf(drum)]}4`;

const WIDTH = 1180;
/** 1.72:1, the case of the machine. */
const HEIGHT = 686;
/** Width of the grey end cheeks of the case. */
const CHEEK = 18;
/** The printed field: from here to WIDTH - FIELD_X, sixteen columns. */
const FIELD_X = 83;
const COL_STEP = (WIDTH - 2 * FIELD_X) / 16;
const VOICES_Y = 152;
const ROW_Y = [214, 288] as const;
const VOICES_END = 342;
/** The middle band: transport, tempo, printed mode legends, volume. */
const BAND_Y = 352;
const BAND_END = 458;
const GUIDE_Y = 474;
const KEY_Y = 548;
const KEY_W = 50;
const KEY_H = 58;
const ORANGE = '#ff9d52';
const BAR = '#34373f';
const LOGO = '#4b505b';
const LAMP = '#ff3b2f';
const colX = (col: number): number => FIELD_X + COL_STEP / 2 + col * COL_STEP;
const KNOB = realKnob();
/** Tempo range of the machine's knob, in BPM. A song outside it rests the knob at its end; the display shows the song. */
// eslint-disable-next-line react-refresh/only-export-components
export const TR909_TEMPO = [37, 290] as const;
/** The instrument volume range of the editor's Volume knob (route mixer.volume), in dB. */
const VOLUME_MIN = -60;
/** Sections of the band, in key columns: [first column, columns]. */
const BAND_PARTS = [[0, 4], [4, 4], [8, 6], [14, 2]] as const;
/** Keys and knobs of the machine with no counterpart in the engine: printed, not controls. */
// eslint-disable-next-line react-refresh/only-export-components
export const TR909_LEGENDS = ['Track Play', 'Track Write', 'Tempo Mode', 'Shuffle / Flam', 'Last Step', 'Scale', 'Total Accent'];
/** The band's third part holds five mode keys over four columns of legends. */
const MODE_STEP = (6 * COL_STEP) / 5;
const LEGEND_STEP = (6 * COL_STEP) / 4;
const unit = (n: number): number => Math.max(0, Math.min(1, n));

/** A pressable cream key with its focus ring. */
const PanelKey: React.FC<{ cx: number; y: number; width: number; height: number; name: string; onPress: () => void; lit?: boolean | 'half'; pressed?: boolean }> = ({ cx, y, width, height, name, onPress, lit, pressed }) => (
  <g
    role="button" tabIndex={0} aria-label={name} aria-pressed={pressed}
    onPointerDown={onPress}
    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPress(); } }}
    className="group text-accent-primary focus:outline-none" style={{ cursor: 'pointer' }}
  >
    <title>{name}</title>
    <rect x={cx - width / 2 - 6} y={y - 6} width={width + 12} height={height + 12} rx={6} fill="none" stroke="currentColor" strokeWidth={2} className="opacity-0 group-focus-visible:opacity-100" />
    <RealKey x={cx - width / 2} y={y} width={width} height={height} lamp={lit === undefined ? undefined : LAMP} lit={lit} />
  </g>
);

/** The app's Play Song: stops while the song plays, else plays on from the cursor. The toolbar owns it; the keyboard command stands in when no toolbar is mounted. */
const toggleSong = () => {
  const toolbar = useFT2ToolbarActions.getState().playSong;
  if (toolbar) toolbar();
  else if (useTransportStore.getState().isPlaying) stopPlayback();
  else playSong();
};

export const TR909Hardware: React.FC<TR909HardwareProps> = ({ instrumentId }) => {
  const instrument = useInstrumentStore((s) => s.instruments.find((i) => i.id === instrumentId));
  const kit: TR909KitConfig = instrument?.tr909 ?? {};
  // The key pressed last keeps its lamp, as the instrument-select lamp of the machine does.
  const [lastKey, setLastKey] = useState(-1);
  const isPlaying = useTransportStore((s) => s.isPlaying);
  const bpm = useTransportStore((s) => s.bpm);
  const volume = useInstrumentStore((s) => s.instruments.find((i) => i.id === instrumentId)?.volume) ?? VOLUME_MIN;

  // The store writes once per frame and keeps the last write only, so each write carries the whole kit as it stands
  // here: a second knob moved in the same frame builds on the first.
  const kitRef = useRef(kit);
  const storedKit = useInstrumentStore((s) => s.instruments.find((i) => i.id === instrumentId)?.tr909);
  useEffect(() => { kitRef.current = storedKit ?? {}; }, [storedKit]);
  const store = (drum: TR909DrumType, param: Param, value: number) => {
    if (instrumentId === undefined) return;
    kitRef.current = { ...kitRef.current, [drum]: { ...kitRef.current[drum], [param]: value } };
    useInstrumentStore.getState().updateInstrumentRealtime(instrumentId, { tr909: kitRef.current });
  };

  // Through the engine, the way the instrument list auditions: it makes the voice on first use.
  const play = (key: number, drum: TR909DrumType, velocity: number) => {
    setLastKey(key);
    const instrument = useInstrumentStore.getState().instruments.find((i) => i.id === instrumentId);
    if (!instrument) return;
    const engine = getToneEngine();
    void engine.ensureInstrumentReady(instrument).then(() => {
      engine.triggerNoteAttack(instrument.id, noteOf(drum), Tone.now(), velocity, instrument);
    });
  };

  // Step mode: the sixteen keys are the rows of the current pattern for one voice.
  const [stepMode, setStepMode] = useState(false);
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState<TR909DrumType>('kick');
  // An instrument in pitch mode is one drum: every note plays it, the note sets its tuning (createTR909Instrument.ts).
  const pitched = !!instrument?.parameters?.tr909Type || instrument?.drumMachine?.noteMode === 'pitch';
  const voice = pitched && instrument ? resolveTR909Type(instrument) : picked;
  const matches = useCallback((note: number): boolean => {
    const midi = noteValueToMidi(note);
    return midi !== null && resolveTR909Note(midi, pitched ? 'pitch' : 'kit', voice).drumType === voice;
  }, [pitched, voice]);
  const { steps, press, page, pageCount, setPage } = usePanelSteps(
    instrumentId, { note: midiToNoteValue(60 + (pitched ? 0 : TR909_KIT.indexOf(voice))), matches }, 'soft');
  const panelRef = useRef<HTMLDivElement>(null);
  useStepPlayhead(panelRef, page, stepMode);
  const writing = stepMode && !picking;
  const pressKey = (key: number, drum: TR909DrumType, velocity: number) => {
    if (writing) { press(key); return; }
    if (picking) { setPicked(drum); setPicking(false); }
    play(key, drum, velocity);
  };
  const modeKeys: { name: string; print: string; onPress: () => void; on: boolean }[] = [
    { name: 'Pattern Play', print: 'Pattern\nPlay', on: !stepMode, onPress: () => { setStepMode(false); setPicking(false); } },
    { name: 'Pattern Write', print: 'Pattern\nWrite', on: stepMode, onPress: () => setStepMode(true) },
    { name: 'Instrument Select', print: 'Instrument\nSelect', on: picking, onPress: () => {
      if (pitched) notify.info(`This instrument plays one drum: ${VOICE_NAMES.get(voice)}.`);
      else setPicking(!picking);
    } },
    { name: 'Page Back', print: 'Page\nBack', on: false, onPress: () => setPage(page - 1) },
    { name: 'Page Forward', print: 'Page\nForward', on: false, onPress: () => setPage(page + 1) },
  ];

  return (
    <div ref={panelRef} className={`${MODULE_PANEL_HOST} w-full p-2`}>
      <ModulePanel width={WIDTH} height={HEIGHT} title="TR-909" bare fill>
        <RealDefs />
        {/* Case: grey end cheeks, the painted top between them */}
        <RealSurface width={WIDTH} height={HEIGHT} rx={5} color="#9d9c96" />
        <RealSurface x={CHEEK} width={WIDTH - 2 * CHEEK} height={HEIGHT} rx={1} material="paint" raised={false} />
        <RealSeam x1={CHEEK} y1={2} x2={CHEEK} y2={HEIGHT - 2} />
        <RealSeam x1={WIDTH - CHEEK - 1} y1={2} x2={WIDTH - CHEEK - 1} y2={HEIGHT - 2} />

        <text x={FIELD_X} y={34} fontSize={PANEL_TEXT.label} fill={PANEL_INK} opacity={0.75}>Sound engine after the TR-909 by André Michelle (MIT)</text>
        <text transform={`translate(${FIELD_X - 3} 128) scale(1.32 1)`} fontSize={50} fontWeight={800} fill={LOGO} aria-hidden="true">TR-909</text>
        <text transform={`translate(${WIDTH - FIELD_X} 128) scale(1.3 1)`} fontSize={22} fontWeight={700} textAnchor="end" fill={LOGO}>Rhythm Composer</text>

        <rect x={FIELD_X} y={VOICES_Y} width={WIDTH - 2 * FIELD_X} height={1.5} fill={BAR} />
        <line x1={FIELD_X + 0.5} y1={VOICES_Y} x2={FIELD_X + 0.5} y2={VOICES_END} stroke={BAR} />
        {/* Middle band */}
        <rect x={FIELD_X} y={BAND_Y} width={WIDTH - 2 * FIELD_X} height={1.5} fill={BAR} />
        <line x1={FIELD_X + 0.5} y1={BAND_Y} x2={FIELD_X + 0.5} y2={BAND_END} stroke={BAR} />
        {BAND_PARTS.map(([col, span]) => (
          <line key={col} x1={colX(col + span) - COL_STEP / 2 - 0.5} y1={BAND_Y} x2={colX(col + span) - COL_STEP / 2 - 0.5} y2={BAND_END} stroke={BAR} />
        ))}
        <PanelLabel x={colX(0.5)} y={BAND_Y + 30} text="Start" size="section" />
        <PanelKey cx={colX(0.5)} y={BAND_Y + 44} width={104} height={46} name="Start" lit={isPlaying} pressed={isPlaying}
          onPress={() => { if (!useTransportStore.getState().isPlaying) toggleSong(); }} />
        <PanelLabel x={colX(2.5)} y={BAND_Y + 30} text="Stop / Continue" size="section" />
        <PanelKey cx={colX(2.5)} y={BAND_Y + 44} width={104} height={46} name="Stop / Continue" onPress={toggleSong} />

        <g role="img" aria-label={`Tempo display ${Math.round(bpm)} BPM`}>
          <RealGlass x={colX(4.5) - 50} y={BAND_Y + 28} width={100} height={46}>
            <text x={colX(4.5) + 42} y={BAND_Y + 64} fontSize={38} textAnchor="end" fill={LAMP} opacity={0.12} className="font-mono" aria-hidden="true">888</text>
            <text x={colX(4.5) + 42} y={BAND_Y + 64} fontSize={38} textAnchor="end" fill={LAMP} className="font-mono" aria-hidden="true">{Math.round(bpm)}</text>
          </RealGlass>
        </g>
        <PanelLabel x={colX(4.5)} y={BAND_Y + 98} text="BPM" />
        <EurorackKnob
          cx={colX(6.5)} cy={BAND_Y + 50} radius={27} variant="trimmer" look={KNOB}
          value={unit((bpm - TR909_TEMPO[0]) / (TR909_TEMPO[1] - TR909_TEMPO[0]))}
          onChange={(n) => useTransportStore.getState().setBPM(Math.round(TR909_TEMPO[0] + n * (TR909_TEMPO[1] - TR909_TEMPO[0])))}
          label="Tempo" formatValue={(n) => `${Math.round(TR909_TEMPO[0] + n * (TR909_TEMPO[1] - TR909_TEMPO[0]))} BPM`}
        />
        <PanelLabel x={colX(6.5)} y={BAND_Y + 98} text="Tempo" size="section" />

        {modeKeys.map(({ name, print, on, onPress }, i) => {
          const cx = colX(8) - COL_STEP / 2 + (i + 0.5) * MODE_STEP;
          return (
            <g key={name}>
              <PanelLabel x={cx} y={BAND_Y + 13} text={print} />
              <PanelKey cx={cx} y={BAND_Y + 31} width={56} height={22} name={name} lit={i < 3 ? on : undefined} pressed={i < 3 ? on : undefined} onPress={onPress} />
            </g>
          );
        })}
        {TR909_LEGENDS.map((legend, i) => (
          <RealPrintBar key={legend} x={colX(8) - COL_STEP / 2 + 4 + (i % 4) * LEGEND_STEP} y={BAND_Y + 62 + Math.floor(i / 4) * 22} width={LEGEND_STEP - 8} height={18}
            color={BAR} ink={ORANGE} text={legend} size={PANEL_TEXT.label} />
        ))}

        <EurorackKnob
          cx={colX(14.5)} cy={BAND_Y + 50} radius={27} variant="trimmer" look={KNOB}
          value={unit((volume - VOLUME_MIN) / -VOLUME_MIN)}
          onChange={(n) => { if (instrumentId !== undefined) useInstrumentStore.getState().updateInstrumentRealtime(instrumentId, { volume: VOLUME_MIN - n * VOLUME_MIN }); }}
          label="Volume" paramKey="mixer.volume" formatValue={(n) => `${(VOLUME_MIN - n * VOLUME_MIN).toFixed(1)} dB`}
        />
        <PanelLabel x={colX(14.5)} y={BAND_Y + 98} text="Volume" size="section" />

        {/* The step guide printed over the keys: four bars, each with a coarser division */}
        {[1, 2, 4, 8].map((every, row) => (
          <g key={every} aria-hidden="true">
            {[0, 1, 2, 3].map((quarter) => (
              <rect key={quarter} x={FIELD_X + quarter * 4 * COL_STEP + 1} y={GUIDE_Y + row * 13} width={4 * COL_STEP - 2} height={10} fill={BAR} />
            ))}
            {Array.from({ length: 16 / every }, (_, i) => (
              <RealNote key={i} x={colX(i * every)} y={GUIDE_Y + row * 13 - 1} />
            ))}
          </g>
        ))}
        {stepMode && (
          <g>
            <PanelLabel x={(CHEEK + FIELD_X) / 2} y={GUIDE_Y + 20} text="Page" />
            <PanelLabel x={(CHEEK + FIELD_X) / 2} y={GUIDE_Y + 36} text={`${page + 1} / ${pageCount}`} size="section" />
          </g>
        )}
        {Array.from({ length: STEPS }, (_, i) => (
          <rect key={i} data-step-run={i} x={colX(i) - KEY_W / 2} y={KEY_Y + KEY_H + 4} width={KEY_W} height={4} rx={1} fill={LAMP} style={{ opacity: 0 }} aria-hidden="true" />
        ))}

        {TR909_SECTIONS.map((section) => {
          const span = section.keys.length;
          const left = colX(section.col) - COL_STEP / 2;
          const middle = left + (span * COL_STEP) / 2;
          return (
            <g key={section.title}>
              <line x1={left + span * COL_STEP - 0.5} y1={VOICES_Y} x2={left + span * COL_STEP - 0.5} y2={VOICES_END} stroke={BAR} />
              <RealPrintBar x={left + 4} y={VOICES_Y + 5} width={span * COL_STEP - 8} height={18} color={BAR} ink={ORANGE}
                text={section.title} size={PANEL_TEXT[span > 1 ? 'section' : 'label']} />

              {section.knobs.map(([drum, param, col, row, print, name]) => {
                const def = KNOB_DEFS.get(`tr909.${drum}.${param}`);
                if (!def) throw new Error(`TR-909 panel: the knob page has no "${drum}.${param}"`);
                const min = def.min ?? 0;
                const range = (def.max ?? 100) - min;
                const fallback = def.defaultValue ?? min;
                const cx = colX(section.col + col);
                return (
                  <g key={`${drum}.${param}`}>
                    <EurorackKnob
                      cx={cx} cy={ROW_Y[row]} radius={15} variant="trimmer" look={KNOB}
                      value={((kit[drum]?.[param] ?? fallback) - min) / range}
                      onChange={(n) => store(drum, param, Math.round(min + n * range))}
                      label={name ?? `${section.title} ${print}`}
                      paramKey={`tr909.${drum}.${param}`}
                      defaultValue={(fallback - min) / range}
                    />
                    <PanelLabel x={cx} y={ROW_Y[row] + 31} text={print} />
                  </g>
                );
              })}

              {section.keys.map(([drum, velocity, name, print], i) => {
                const key = section.col + i;
                const cx = colX(key);
                const step = steps[key];
                const chosen = stepMode && drum === voice;
                return (
                  <g key={name}>
                    <PanelLabel x={cx} y={KEY_Y - 8} text={String((writing ? page * STEPS : 0) + key + 1)} />
                    <PanelKey cx={cx} y={KEY_Y} width={KEY_W} height={KEY_H} 
                      name={writing ? stepName(page * STEPS + key, VOICE_NAMES.get(voice) ?? voice, step, 'soft') : name}
                      onPress={() => pressKey(key, drum, velocity)}
                      lit={writing ? (step === 'second' ? 'half' : step === 'on') : lastKey === key} />
                    <RealPrintBar x={cx - COL_STEP / 2 + 2} y={KEY_Y + KEY_H + 10} width={COL_STEP - 4} height={16} color={BAR} ink={chosen ? ORANGE : '#f3f1ec'}
                      text={print} size={PANEL_TEXT.label} />
                  </g>
                );
              })}
              {/* The voice under its keys, in a printed frame */}
              <rect x={left + 2.5} y={KEY_Y + KEY_H + 31.5} width={span * COL_STEP - 5} height={18} rx={3} fill="none" stroke={BAR}
                strokeWidth={stepMode && section.keys.some(([drum]) => drum === voice) ? 3 : 1} />
              <PanelLabel x={middle} y={KEY_Y + KEY_H + 44.5} text={section.title} />
            </g>
          );
        })}
      </ModulePanel>
    </div>
  );
};
