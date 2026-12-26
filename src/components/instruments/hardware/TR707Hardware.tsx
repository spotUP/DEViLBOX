/**
 * TR707Hardware.tsx - drawn front panel for the TR-707 (synthType MAMETR707, engine src/engine/tr707).
 * Original drawing in the manner of the Roland TR-707 as the owner's reference picture shows it, built from the shared
 * realistic parts (realParts.tsx): pale case, cartridge bay and display on the left, the slider mixer on the right,
 * the legend row, the scale chart, sixteen dark keys over the orange rule with each voice printed under its keys.
 * Not a copy of the maker's artwork.
 *
 * Every parameter of the engine (CHIP_SYNTH_DEFS.MAMETR707: range and default have one source) has its control:
 * twelve sliders, the Decay knob and the Sound Bank lamp list under the cartridge bay (one line per bank of
 * soundBanks.ts; the display names the chosen one). The sixteen keys play their voices, Start / Stop is the app's Play Song, the
 * display shows the song tempo and the key struck last. Edit turns the sixteen keys into the steps of the current pattern
 * for one voice (Voice, then a key, chooses it; Back and Forward turn the page) and the display charts every voice of the
 * instrument; the pattern is the only sequence (usePanelSteps.ts). What the engine has no counterpart for (pattern keys, menu
 * keys, scale) is print, not a control.
 */
import React, { useCallback, useRef, useState } from 'react';
import * as Tone from 'tone';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useTransportStore } from '@stores/useTransportStore';
import { useFT2ToolbarActions } from '@stores/useFT2ToolbarActions';
import { playSong, stopPlayback } from '@engine/keyboard/commands/transport';
import { getToneEngine } from '@engine/ToneEngine';
import { TR707DrumMap } from '@engine/tr707/TR707Synth';
import { TR707_SOUND_BANKS } from '@engine/tr707/soundBanks';
import { midiToNoteValue, noteValueToMidi } from '@/lib/tracker/noteValue';
import { CHIP_SYNTH_DEFS } from '@constants/chipParameters';
import { MODULE_PANEL_HOST, ModulePanel, PanelLabel, PANEL_INK, PANEL_TEXT } from './eurorack/ModulePanel';
import { RealDefs, RealSurface, RealSeam, RealKey, RealGlass, RealNote, RealPrintBar, realKnob } from './realParts';
import { STEPS, stepName, usePanelSteps, usePatternChart, useStepPlayhead } from './usePanelSteps';
import { EurorackKnob } from './eurorack/EurorackKnob';
import { usePanelDrag } from './eurorack/usePanelDrag';

interface TR707HardwareProps {
  parameters: Record<string, number>;
  onParamChange: (key: string, value: number) => void;
  instrumentId?: number;
}

const DEFAULTS = new Map(CHIP_SYNTH_DEFS.MAMETR707.parameters.map((p) => [p.key, p.default ?? 0]));

/** The mixer, left to right as on the machine: [engine parameter, print under the slider, accessible name]. */
// eslint-disable-next-line react-refresh/only-export-components
export const TR707_SLIDERS: Array<[key: string, print: string, name: string]> = [
  ['accent', 'Accent', 'Accent'],
  ['bass', 'Bass\nDrum', 'Bass Drum Level'],
  ['snare', 'Snare\nDrum', 'Snare Drum Level'],
  ['low_tom', 'Low\nTom', 'Low Tom Level'],
  ['mid_tom', 'Mid\nTom', 'Mid Tom Level'],
  ['hi_tom', 'Hi\nTom', 'Hi Tom Level'],
  ['rimshot', 'Rimshot\nCowbell', 'Rimshot and Cowbell Level'],
  ['handclap', 'Hand Clap\nTambourine', 'Hand Clap and Tambourine Level'],
  ['hihat', 'Hi-Hat', 'Hi-Hat Level'],
  ['crash', 'Crash', 'Crash Cymbal Level'],
  ['ride', 'Ride', 'Ride Cymbal Level'],
  ['volume', 'Volume', 'Volume'],
];

/** The sixteen keys: [voice, MIDI note of the engine's drum map, row of the display it shows in]. */
// eslint-disable-next-line react-refresh/only-export-components
export const TR707_KEYS: Array<[voice: string, note: number, row: number]> = [
  ['Bass Drum 1', TR707DrumMap.BASS_1, 7], ['Bass Drum 2', TR707DrumMap.BASS_2, 7],
  ['Snare Drum 1', TR707DrumMap.SNARE_1, 6], ['Snare Drum 2', TR707DrumMap.SNARE_2, 6],
  ['Low Tom', TR707DrumMap.LOW_TOM, 5], ['Mid Tom', TR707DrumMap.MID_TOM, 5], ['Hi Tom', TR707DrumMap.HI_TOM, 5],
  ['Rimshot', TR707DrumMap.RIMSHOT, 4], ['Cowbell', TR707DrumMap.COWBELL, 4],
  ['Hand Clap', TR707DrumMap.HANDCLAP, 3], ['Tambourine', TR707DrumMap.TAMBOURINE, 3],
  ['Closed Hi-Hat 1', TR707DrumMap.CLOSED_HIHAT, 2], ['Closed Hi-Hat 2', TR707DrumMap.CLOSED_HIHAT, 2], ['Open Hi-Hat', TR707DrumMap.OPEN_HIHAT, 2],
  ['Crash Cymbal', TR707DrumMap.CRASH, 1], ['Ride Cymbal', TR707DrumMap.RIDE, 1],
];
/** The voice frames under the keys: [print, first key, keys]. */
const VOICE_FRAMES: Array<[string, number, number]> = [
  ['Bass Drum', 0, 2], ['Snare Drum', 2, 2], ['Low Tom', 4, 1], ['Mid Tom', 5, 1], ['Hi Tom', 6, 1],
  ['Rimshot   Cowbell', 7, 2], ['Hand Clap   Tambourine', 9, 2], ['Hi-Hat', 11, 3], ['Cymbal', 14, 2],
];
/** Print between the orange rule and the frames: [print, key it is centred on]. */
const KEY_PRINT: Array<[string, number]> = [['1', 0], ['2', 1], ['1', 2], ['2', 3], ['Closed', 11.5], ['Open', 13], ['Crash', 14], ['Ride', 15]];
const LCD_ROWS = ['Accent', 'Cymbal', 'Hi-Hat', 'Clap/Tamb', 'Rim/Cowbell', 'L/M/H Tom', 'Snare Drum', 'Bass Drum'];
/** Keys of the machine with no counterpart in the engine: printed, not controls. */
// eslint-disable-next-line react-refresh/only-export-components
export const TR707_LEGENDS = ['Pattern', 'Drag & Drop', 'Sub Out', 'Option', 'Help', 'About', 'Scale'];

const WIDTH = 1180;
/** 1.72:1, the case of the machine. */
const HEIGHT = 686;
const CASE = '#dddcd7';
const RULE = '#4c4d4f';
const ORANGE = '#e0674b';
const KEY = '#5d5f61';
const LAMP = '#ff3b2f';
const LCD = '#a9b3a3';
const LCD_INK = '#1f2523';
/** Upper zone: cartridge bay, display, mixer. */
const TOP = 76;
const TOP_H = 198;
const SLOT_Y = 92;
const SLOT_H = 142;
/** The cap's centre at Max and at Min. */
const MAX_Y = 114;
const MIN_Y = 212;
const TRAVEL = MIN_Y - MAX_Y;
const sliderX = (i: number): number => (i === 11 ? 1062 : 566 + i * 43);
const KEY_STEP = 57.6;
const keyX = (i: number): number => 200 + i * KEY_STEP;
const KEY_Y = 536;
const KEY_W = 42;
const KEY_H = 58;
const SCALE_Y = 418;
const BAR_X = 150;
const BAR_END = 1105;
const KNOB = realKnob({ pointer: '#f0863a' });
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const noteName = (midi: number): string => `${NOTE_NAMES[midi % 12]}${Math.floor(midi / 12) - 1}`;
const percent = (n: number): string => `${Math.round(n * 100)}%`;

/** Condensed print, as the narrow type of the machine: the same type size, squeezed sideways. */
const Print: React.FC<{ x: number; y: number; text: string; squeeze?: number; size?: 'section' | 'label' }> = ({ x, y, text, squeeze = 0.8, size }) => (
  <g transform={`translate(${x} ${y}) scale(${squeeze} 1)`}><PanelLabel x={0} y={0} text={text} size={size} /></g>
);

/** A slider of the mixer: its slot in a raised frame, the scale beside it and the ridged cap. */
// shortcut: no MIDI fast path (useKnobImperative turns a knob, not a cap; same as the ESQ-1 slider); a controller moves the cap through the store. Add one if that lags.
const Fader: React.FC<{ cx: number; name: string; turn: number; defaultTurn: number; marked: boolean; onTurn: (turn: number) => void }> = ({ cx, name, turn, defaultTurn, marked, onTurn }) => {
  const { shown, handlers } = usePanelDrag({
    turn, onTurn, defaultTurn, keyStep: 0.01, shiftStep: 0.1,
    travel: (el) => ((el.getBoundingClientRect().height || SLOT_H) * TRAVEL) / SLOT_H,
  });
  const y = MIN_Y - shown * TRAVEL;
  return (
    <g
      role="slider" tabIndex={0} aria-label={name} aria-orientation="vertical"
      aria-valuemin={0} aria-valuemax={1} aria-valuenow={shown} aria-valuetext={percent(shown)}
      className="group text-accent-primary focus:outline-none" style={{ cursor: 'ns-resize', touchAction: 'none' }}
      {...handlers}
    >
      <title>{`${name}: ${percent(shown)}`}</title>
      <rect x={cx - 17} y={SLOT_Y - 4} width={34} height={SLOT_H + 8} rx={4} fill="none" stroke="currentColor" strokeWidth={2} className="opacity-0 group-focus-visible:opacity-100" />
      {Array.from({ length: 11 }, (_, i) => (
        <line key={i} x1={cx - 19} x2={cx - (i % 5 === 0 ? 11 : 13)} y1={MAX_Y + (i * TRAVEL) / 10} y2={MAX_Y + (i * TRAVEL) / 10} stroke={RULE} strokeOpacity={0.7} />
      ))}
      <rect x={cx - 9} y={SLOT_Y} width={18} height={SLOT_H} rx={2} fill="#efeeea" stroke="#000" strokeOpacity={0.3} />
      <path d={`M${cx - 8.5} ${SLOT_Y + SLOT_H - 1} V${SLOT_Y + 0.5} H${cx + 8}`} fill="none" stroke="#fff" />
      <rect x={cx - 3.5} y={SLOT_Y + 7} width={7} height={SLOT_H - 14} rx={1.5} fill="#121213" />
      <rect x={cx - 3.5} y={SLOT_Y + 7} width={7} height={SLOT_H - 14} rx={1.5} fill="url(#rp-recess)" />
      {/* the cap, its shadow away from the light */}
      <rect x={cx - 10} y={y - 11} width={24} height={27} rx={2} fill="#000" opacity={0.3} />
      <rect x={cx - 12} y={y - 13} width={24} height={26} rx={2} fill="#77797b" stroke="#2b2c2e" strokeWidth={0.75} />
      <rect x={cx - 12} y={y - 13} width={24} height={26} rx={2} fill="url(#rp-sheen)" />
      {[-8, -5, 5, 8].map((d) => <line key={d} x1={cx - 10} x2={cx + 10} y1={y + d} y2={y + d} stroke="#000" strokeOpacity={0.35} />)}
      <rect x={cx - 12} y={y - 1.5} width={24} height={3} fill={marked ? '#f0863a' : '#1b1c1d'} />
      <rect x={cx - 12} y={y - 13} width={24} height={26} rx={2} fill="#000" className="opacity-0 group-active:opacity-20" />
    </g>
  );
};

/** A pressable dark key with its focus ring. */
const PanelKey: React.FC<{ cx: number; y: number; width: number; height: number; name: string; onPress: () => void; pressed?: boolean }> = ({ cx, y, width, height, name, onPress, pressed }) => (
  <g
    role="button" tabIndex={0} aria-label={name} aria-pressed={pressed}
    onPointerDown={onPress}
    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPress(); } }}
    className="group text-accent-primary focus:outline-none" style={{ cursor: 'pointer' }}
  >
    <title>{name}</title>
    <rect x={cx - width / 2 - 6} y={y - 6} width={width + 12} height={height + 12} rx={6} fill="none" stroke="currentColor" strokeWidth={2} className="opacity-0 group-focus-visible:opacity-100" />
    <RealKey x={cx - width / 2} y={y} width={width} height={height} color={KEY} well="#a3a4a1" />
  </g>
);

/** Sound Bank list: the free field under the cartridge bay holds eight lines at this pitch. */
const BANK_Y = 311;
const BANK_STEP = 12.5;

/** A small lamp window beside a printed number. */
const StepLamp: React.FC<{ x: number; y: number; lit: boolean | 'half' }> = ({ x, y, lit }) => (
  <g aria-hidden="true">
    <rect x={x} y={y} width={15} height={8} rx={1} fill="#2a1a18" />
    <rect x={x + 1.5} y={y + 1.5} width={12} height={5} rx={0.5} fill={LAMP} opacity={lit === 'half' ? 0.55 : lit ? 1 : 0.22} />
  </g>
);

/** The app's Play Song: stops while the song plays, else plays on from the cursor (as the TR-909 panel's Start key). */
const toggleSong = () => {
  const toolbar = useFT2ToolbarActions.getState().playSong;
  if (toolbar) toolbar();
  else if (useTransportStore.getState().isPlaying) stopPlayback();
  else playSong();
};

export const TR707Hardware: React.FC<TR707HardwareProps> = ({ parameters, onParamChange, instrumentId }) => {
  // The key struck last keeps its lamp and its dot in the display.
  const [lastKey, setLastKey] = useState(-1);
  const isPlaying = useTransportStore((s) => s.isPlaying);
  const bpm = useTransportStore((s) => s.bpm);
  const valueOf = (key: string): number => parameters[key] ?? DEFAULTS.get(key) ?? 0;

  // Through the engine, the way the instrument list auditions: it makes the voice on first use.
  const play = (key: number) => {
    setLastKey(key);
    const instrument = useInstrumentStore.getState().instruments.find((i) => i.id === instrumentId);
    if (!instrument) return;
    const engine = getToneEngine();
    void engine.ensureInstrumentReady(instrument).then(() => {
      engine.triggerNoteAttack(instrument.id, noteName(TR707_KEYS[key][1]), Tone.now(), 1, instrument);
    });
  };

  // Step mode: the sixteen keys are the rows of the current pattern for one voice (usePanelSteps.ts).
  const [stepMode, setStepMode] = useState(false);
  const [picking, setPicking] = useState(false);
  const [voiceKey, setVoiceKey] = useState(0);
  const [voiceName, voiceMidi] = TR707_KEYS[voiceKey];
  const matches = useCallback((note: number): boolean => noteValueToMidi(note) === voiceMidi, [voiceMidi]);
  const { steps, press, page, pageCount, setPage } = usePanelSteps(instrumentId, { note: midiToNoteValue(voiceMidi), matches }, 'soft');
  const chart = usePatternChart(instrumentId, page);
  const panelRef = useRef<HTMLDivElement>(null);
  useStepPlayhead(panelRef, page, stepMode);
  const writing = stepMode && !picking;
  const pressKey = (key: number) => {
    if (writing) { press(key); return; }
    if (picking) { setVoiceKey(key); setPicking(false); }
    play(key);
  };
  const editKeys: { name: string; onPress: () => void; on?: boolean }[] = [
    { name: 'Edit', on: stepMode, onPress: () => { setStepMode(!stepMode); setPicking(false); } },
    { name: 'Voice', on: picking, onPress: () => setPicking(!picking) },
    { name: 'Back', onPress: () => setPage(page - 1) },
    { name: 'Forward', onPress: () => setPage(page + 1) },
  ];
  const bank = Math.max(0, Math.min(TR707_SOUND_BANKS.length - 1, Math.round(valueOf('sound_bank'))));
  const bankName = TR707_SOUND_BANKS[bank].label;
  const shownVoice = stepMode ? voiceName : lastKey < 0 ? '' : TR707_KEYS[lastKey][0];
  const dots = stepMode
    ? [...new Set(chart.flatMap(({ step, note }) => {
      const key = TR707_KEYS.find(([, midi]) => midi === noteValueToMidi(note));
      return key ? [`${step}:${key[2]}`] : [];
    }))].map((dot) => dot.split(':').map(Number))
    : lastKey < 0 ? [] : [[lastKey, TR707_KEYS[lastKey][2]]];

  const lcdX = 296;
  const lcdStep = 10.5;
  const lcdRowY = (row: number): number => 110 + row * 12;

  return (
    <div ref={panelRef} className={`${MODULE_PANEL_HOST} w-full p-2`}>
      <ModulePanel width={WIDTH} height={HEIGHT} title="TR-707" bare fill>
        <RealDefs />
        <RealSurface width={WIDTH} height={HEIGHT} rx={6} material="plastic" color={CASE} />

        {/* Name strip */}
        <text x={40} y={46} fontSize={PANEL_TEXT.label} fill={PANEL_INK} opacity={0.75}>PCM voices from the TR-707 sample memory</text>
        <text transform="translate(912 52) scale(1.45 1)" fontSize={19} fontWeight={700} textAnchor="end" fill={RULE}>Rhythm Composer</text>
        <text transform="translate(1124 54) scale(1.4 1)" fontSize={42} fontWeight={800} textAnchor="end" fill={RULE} aria-hidden="true">TR-707</text>
        <rect x={0} y={63} width={WIDTH} height={3.5} fill={RULE} />

        {/* Cartridge bay with the memory cartridge in it (drawn only: the app saves songs itself) */}
        <RealSurface x={37} y={TOP} width={131} height={TOP_H} rx={3} color="#e4e3df" />
        <rect x={74} y={90} width={56} height={150} rx={3} fill="#1a1a1b" />
        <rect x={74} y={90} width={56} height={150} rx={3} fill="url(#rp-recess)" />
        <g data-cartridge aria-hidden="true">
          <rect x={80} y={96} width={48} height={142} rx={3} fill="#000" opacity={0.45} />
          <RealSurface x={78} y={94} width={48} height={140} rx={3} material="plastic" color="#3a3b3d" />
          {/* finger grip */}
          {Array.from({ length: 7 }, (_, i) => (
            <g key={i}>
              <line x1={84} x2={120} y1={101 + i * 4} y2={101 + i * 4} stroke="#000" strokeOpacity={0.55} strokeWidth={1.5} />
              <line x1={84} x2={120} y1={102.5 + i * 4} y2={102.5 + i * 4} stroke="#fff" strokeOpacity={0.16} />
            </g>
          ))}
          <rect x={83} y={134} width={38} height={84} rx={1.5} fill="#d9d7d0" stroke="#000" strokeOpacity={0.4} />
          <rect x={83} y={134} width={38} height={9} rx={1.5} fill={ORANGE} />
          <text x={102} y={161} fontSize={PANEL_TEXT.section} fontWeight={700} textAnchor="middle" fill={PANEL_INK}>64K</text>
          <text x={102} y={176} fontSize={PANEL_TEXT.label} textAnchor="middle" fill={PANEL_INK}>RAM</text>
          {[188, 198, 208].map((y) => <line key={y} x1={88} x2={116} y1={y} y2={y} stroke={RULE} strokeOpacity={0.5} />)}
          <path d="M98 222 h8 l-4 6 z" fill="#d9d7d0" />
        </g>
        <PanelLabel x={102} y={261} text="Memory Cartridge" />

        {/* Display: the step chart shows the key struck last, the lines under it the song tempo and that voice */}
        <RealSurface x={172} y={TOP} width={334} height={TOP_H} rx={3} color="#e4e3df" />
        <g role="img" aria-label={`Display: tempo ${Math.round(bpm)} BPM, sound bank ${bankName}${shownVoice && `, ${shownVoice}`}${stepMode ? `, page ${page + 1} of ${pageCount}` : ''}`}>
          <RealGlass x={205} y={84} width={268} height={182} tint={LCD}>
            <text x={211} y={103} fontSize={PANEL_TEXT.label} fill={LCD_INK}>Step</text>
            {[0, 4, 8, 12].map((i) => (
              <text key={i} x={lcdX + i * lcdStep} y={103} fontSize={PANEL_TEXT.label} textAnchor="middle" fill={LCD_INK} className="font-mono">{(stepMode ? page * STEPS : 0) + i + 1}</text>
            ))}
            {LCD_ROWS.map((row, i) => (
              <g key={row}>
                <text x={211} y={lcdRowY(i) + 8} fontSize={PANEL_TEXT.label} fill={LCD_INK}>{row}</text>
                <line x1={lcdX - 6} x2={lcdX + 15 * lcdStep + 6} y1={lcdRowY(i) + 4} y2={lcdRowY(i) + 4} stroke={LCD_INK} strokeOpacity={0.55} strokeWidth={0.75} />
              </g>
            ))}
            {Array.from({ length: 16 }, (_, i) => (
              <line key={i} x1={lcdX + i * lcdStep} x2={lcdX + i * lcdStep} y1={106} y2={lcdRowY(7) + 9} stroke={LCD_INK} strokeOpacity={i % 4 === 0 ? 0.7 : 0.35} strokeWidth={0.75} />
            ))}
            {dots.map(([step, row]) => <circle key={`${step}:${row}`} data-lcd-dot cx={lcdX + step * lcdStep} cy={lcdRowY(row) + 4} r={3.4} fill={LCD_INK} />)}
            <rect x={211} y={208} width={256} height={52} rx={2} fill="none" stroke={LCD_INK} strokeOpacity={0.6} />
            <text x={219} y={223} fontSize={PANEL_TEXT.section} fill={LCD_INK}>Tempo</text>
            <text x={459} y={223} fontSize={PANEL_TEXT.section} textAnchor="end" fill={LCD_INK} className="font-mono">{Math.round(bpm)}</text>
            <text x={219} y={239} fontSize={PANEL_TEXT.section} fill={LCD_INK}>Bank</text>
            <text x={459} y={239} fontSize={PANEL_TEXT.section} textAnchor="end" fill={LCD_INK}>{bankName}</text>
            <text x={219} y={255} fontSize={PANEL_TEXT.section} fill={LCD_INK}>Voice</text>
            <text x={459} y={255} fontSize={PANEL_TEXT.section} textAnchor="end" fill={LCD_INK}>{shownVoice}</text>
          </RealGlass>
        </g>
        <rect x={511} y={TOP} width={2} height={70} fill={ORANGE} aria-hidden="true" />
        <rect x={515} y={TOP} width={2} height={70} fill={ORANGE} aria-hidden="true" />

        {/* Mixer */}
        <RealSurface x={522} y={TOP} width={602} height={TOP_H} rx={3} color="#e9e8e4" />
        <PanelLabel x={537} y={MAX_Y + 4} text="Max" />
        <PanelLabel x={537} y={MIN_Y + 4} text="Min" />
        <PanelLabel x={1098} y={MAX_Y + 4} text="Max" />
        <PanelLabel x={1098} y={MIN_Y + 4} text="Min" />
        {TR707_SLIDERS.map(([key, print, name], i) => (
          <g key={key}>
            <Fader cx={sliderX(i)} name={name} turn={valueOf(key)} defaultTurn={DEFAULTS.get(key) ?? 0} marked={key === 'volume'} onTurn={(n) => onParamChange(key, Math.round(n * 100) / 100)} />
            {key === 'volume'
              ? <PanelLabel x={sliderX(i)} y={256} text={print} size="section" />
              : <Print x={sliderX(i)} y={print.includes('\n') ? 249 : 256} text={print} />}
          </g>
        ))}

        <RealSeam x1={2} y1={279} x2={WIDTH - 2} y2={279} />

        {/* Sound Bank: a lamp beside each bank of the voice memory; a line is pressed to choose it */}
        <line x1={40} y1={292} x2={60} y2={292} stroke={RULE} /><line x1={144} y1={292} x2={164} y2={292} stroke={RULE} />
        <PanelLabel x={102} y={296} text="Sound Bank" size="section" />
        <g role="radiogroup" aria-label="Sound Bank">
          {TR707_SOUND_BANKS.map(({ label }, i) => {
            const y = BANK_Y + i * BANK_STEP;
            const choose = (to: number) => onParamChange('sound_bank', (to + TR707_SOUND_BANKS.length) % TR707_SOUND_BANKS.length);
            return (
              <g
                key={label} role="radio" aria-checked={i === bank} aria-label={label} tabIndex={i === bank ? 0 : -1}
                onPointerDown={() => choose(i)}
                onKeyDown={(e) => {
                  const by = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0;
                  if (!by) return;
                  e.preventDefault();
                  choose(i + by);
                  (e.currentTarget.parentElement?.children[(i + by + TR707_SOUND_BANKS.length) % TR707_SOUND_BANKS.length] as SVGGElement | undefined)?.focus();
                }}
                className="group text-accent-primary focus:outline-none" style={{ cursor: 'pointer' }}
              >
                <title>{`Sound Bank: ${label}`}</title>
                <rect x={40} y={y - 6} width={126} height={BANK_STEP} rx={2} fill="transparent" stroke="currentColor" strokeWidth={1.5} className="[stroke-opacity:0] group-focus-visible:[stroke-opacity:1]" />
                <StepLamp x={45} y={y - 4} lit={i === bank} />
                <text x={67} y={y + 4} fontSize={PANEL_TEXT.label} fill={PANEL_INK}>{label}</text>
              </g>
            );
          })}
        </g>

        {/* Legend row: keys of the machine that have nothing to drive here */}
        <line x1={200} y1={292} x2={312} y2={292} stroke={RULE} /><line x1={382} y1={292} x2={494} y2={292} stroke={RULE} />
        <PanelLabel x={347} y={296} text="Pattern" size="section" />
        {['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].map((letter, i) => (
          <g key={letter}>
            <rect x={212.5 + (i % 4) * 75} y={314.5 + Math.floor(i / 4) * 40} width={44} height={26} rx={3} fill="none" stroke={RULE} />
            <PanelLabel x={234.5 + (i % 4) * 75} y={332 + Math.floor(i / 4) * 40} text={letter} size="section" />
          </g>
        ))}
        <line x1={604} y1={292} x2={656} y2={292} stroke={RULE} /><line x1={724} y1={292} x2={776} y2={292} stroke={RULE} />
        <PanelLabel x={690} y={296} text="Menu" size="section" />
        <RealPrintBar x={534} y={354} width={60} height={17} color={ORANGE} ink={PANEL_INK} text="Sub Out" size={PANEL_TEXT.label} />
        {['Option', 'Help', 'About'].map((word, i) => (
          <RealPrintBar key={word} x={604 + i * 57} y={354} width={58} height={17} color={ORANGE} ink={PANEL_INK} text={word} size={PANEL_TEXT.label} />
        ))}
        <RealPrintBar x={534} y={314} width={84} height={17} color={ORANGE} ink={PANEL_INK} text="Drag & Drop" size={PANEL_TEXT.label} />
        {editKeys.map(({ name, onPress, on }, i) => (
          <g key={name}>
            {on !== undefined && <StepLamp x={802.5 + i * 58} y={318} lit={on} />}
            <PanelKey cx={810 + i * 58} y={332} width={KEY_W} height={28} name={name} onPress={onPress} pressed={on} />
            <RealPrintBar x={783 + i * 58} y={368} width={54} height={17} color={ORANGE} ink={PANEL_INK} text={name} size={PANEL_TEXT.label} />
          </g>
        ))}

        {/* The knob of this corner. The machine prints Shuffle here; the engine has Decay and no shuffle. */}
        <PanelLabel x={1062} y={298} text="Decay" size="section" />
        {Array.from({ length: 31 }, (_, i) => (
          <line key={i} x1={0} y1={-42} x2={0} y2={i % 5 === 0 ? -52 : -48} stroke={RULE} transform={`translate(1062 356) rotate(${-150 + i * 10})`} aria-hidden="true" />
        ))}
        <EurorackKnob
          cx={1062} cy={356} radius={34} variant="trimmer" look={KNOB}
          value={valueOf('decay')} onChange={(n) => onParamChange('decay', Math.round(n * 100) / 100)}
          label="Decay" defaultValue={DEFAULTS.get('decay')} formatValue={percent}
        />

        {/* Scale chart: four printed bars, each a coarser division */}
        <line x1={37.5} y1={SCALE_Y} x2={37.5} y2={664} stroke={RULE} /><line x1={1123.5} y1={SCALE_Y} x2={1123.5} y2={664} stroke={RULE} />
        <PanelLabel x={102} y={SCALE_Y + 40} text="Scale" size="section" />
        {([[6, 2], [3, 1], [8, 8], [4, 4]] as const).map(([split, every], row) => (
          <g key={row} aria-hidden="true">
            <rect x={BAR_X} y={SCALE_Y + row * 17} width={BAR_END - BAR_X} height={14} fill={RULE} />
            <rect x={BAR_X + 8} y={SCALE_Y + row * 17 + 4} width={14} height={6} rx={1} fill="#2a1a18" />
            {Array.from({ length: Math.ceil(16 / split) - 1 }, (_, i) => (
              <rect key={i} x={keyX((i + 1) * split) - KEY_STEP / 2 - 0.75} y={SCALE_Y + row * 17} width={1.5} height={14} fill="#f3f1ec" />
            ))}
            {Array.from({ length: 16 / every }, (_, i) => <RealNote key={i} x={keyX(i * every) - 8} y={SCALE_Y + row * 17} />)}
          </g>
        ))}

        {/* Start / Stop: the app's Play Song */}
        <StepLamp x={94.5} y={KEY_Y - 23} lit={isPlaying} />
        <PanelKey cx={102} y={KEY_Y} width={KEY_W} height={KEY_H} name="Start / Stop" onPress={toggleSong} pressed={isPlaying} />
        <RealPrintBar x={57} y={KEY_Y + KEY_H + 14} width={90} height={15} color={ORANGE} ink={PANEL_INK} text="Start / Stop" size={PANEL_TEXT.label} />

        {/* The sixteen keys */}
        <line x1={keyX(0) - 21} y1={KEY_Y - 32} x2={keyX(4) + 21} y2={KEY_Y - 32} stroke={RULE} /><line x1={keyX(8) - 21} y1={KEY_Y - 32} x2={keyX(12) + 21} y2={KEY_Y - 32} stroke={RULE} />
        {TR707_KEYS.map(([voice], i) => (
          <g key={voice}>
            <StepLamp x={keyX(i) - 21} y={KEY_Y - 23} lit={writing ? (steps[i] === 'second' ? 'half' : steps[i] === 'on') : lastKey === i} />
            <rect data-step-run={i} x={keyX(i) - KEY_W / 2} y={KEY_Y + KEY_H + 6} width={KEY_W} height={4} rx={1} fill={LAMP} style={{ opacity: 0 }} aria-hidden="true" />
            <PanelLabel x={keyX(i) + 8} y={KEY_Y - 14} text={String((writing ? page * STEPS : 0) + i + 1)} size="section" />
            <PanelKey cx={keyX(i)} y={KEY_Y} width={KEY_W} height={KEY_H} 
              name={writing ? stepName(page * STEPS + i, voiceName, steps[i], 'soft') : `Play ${voice}`} onPress={() => pressKey(i)} />
          </g>
        ))}
        <rect x={BAR_X} y={KEY_Y + KEY_H + 14} width={BAR_END - BAR_X} height={15} rx={1} fill={ORANGE} />
        {KEY_PRINT.map(([print, key]) => <PanelLabel key={`${print}${key}`} x={keyX(key)} y={KEY_Y + KEY_H + 43} text={print} />)}
        {VOICE_FRAMES.map(([print, first, span]) => (
          <g key={print}>
            <rect x={keyX(first) - KEY_STEP / 2 + 2.5} y={KEY_Y + KEY_H + 49.5} width={span * KEY_STEP - 5} height={18} rx={1} fill="none" stroke={RULE} />
            <Print x={keyX(first + (span - 1) / 2)} y={KEY_Y + KEY_H + 62.5} text={print} squeeze={0.86} />
          </g>
        ))}
      </ModulePanel>
    </div>
  );
};
