/**
 * TR909Hardware.tsx - drawn front panel for the TR-909 (synthType TR909, engine src/engine/tr909).
 * Original drawing in the manner of the Roland TR-909: nine voice sections of small knobs over sixteen keys,
 * each key under the voice it plays. Not a copy of the maker's artwork, and nothing taken from the ReBirth port.
 * Every knob is a control of TR909_LAYOUT (range and default have one source) and is stored at
 * instrument.tr909.<drum>.<param>, the block the engine reads on each hit.
 * Inventory: thoughts/shared/research/tr909-parameter-audit-2026-12-26.md.
 *
 * The panel edits the instrument through the store, not through `parameters`: the editor, the pop-out window and
 * the tracker all hand a drawn panel instrument.parameters, and the 909 keeps its knobs in instrument.tr909.
 */
import React, { useEffect, useRef, useState } from 'react';
import * as Tone from 'tone';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { getToneEngine } from '@engine/ToneEngine';
import { TR909_KIT } from '@engine/drumNoteMap';
import type { TR909DrumType, TR909KitConfig } from '@engine/tr909/TR909Synth';
import { TR909_LAYOUT } from '@/constants/synthLayouts/tr909';
import { MODULE_PANEL_HOST, ModulePanel, PanelLabel, Led, PANEL_INK, PANEL_TEXT } from './eurorack/ModulePanel';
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
  { title: 'Rim Shot', col: 10, knobs: [['rimshot', 'level', 0, 0, 'Level']], keys: [['rimshot', 1, 'Play Rim Shot', 'Rim\nShot']] },
  { title: 'Hand Clap', col: 11, knobs: [['clap', 'level', 0, 0, 'Level']], keys: [['clap', 1, 'Play Hand Clap', 'Hand\nClap']] },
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

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
/** The note that plays `drum` in kit mode (drumNoteMap: one drum per note name, octave 4 = untransposed). */
const noteOf = (drum: TR909DrumType): string => `${NOTE_NAMES[TR909_KIT.indexOf(drum)]}4`;

const WIDTH = 1180;
const HEIGHT = 440;
const COL_X = 80;
const COL_STEP = 68;
const ROW_Y = [146, 222] as const;
const KEY_Y = 304;
const KEY_W = 54;
const KEY_H = 62;
const ORANGE = '#e8762c';
const colX = (col: number): number => COL_X + col * COL_STEP;

export const TR909Hardware: React.FC<TR909HardwareProps> = ({ instrumentId }) => {
  const kit: TR909KitConfig = useInstrumentStore((s) => s.instruments.find((i) => i.id === instrumentId)?.tr909) ?? {};
  // The key pressed last keeps its lamp, as the instrument-select lamp of the machine does.
  const [lastKey, setLastKey] = useState(-1);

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

  return (
    <div className={`${MODULE_PANEL_HOST} w-full p-2`}>
      <ModulePanel width={WIDTH} height={HEIGHT} title="TR-909" subtitle="Rhythm Composer" credit="Sound engine after the TR-909 by André Michelle (MIT)">
        <rect x={150} y={22} width={WIDTH - 196} height={22} rx={2} fill={ORANGE} />

        {TR909_SECTIONS.map((section) => {
          const span = section.keys.length;
          const left = colX(section.col) - COL_STEP / 2;
          const middle = left + (span * COL_STEP) / 2;
          return (
            <g key={section.title}>
              {section.col > 0 && <line x1={left} y1={78} x2={left} y2={KEY_Y + KEY_H + 34} stroke="#9a9ca2" />}
              <rect x={left + 6} y={82} width={span * COL_STEP - 12} height={22} rx={2} fill={PANEL_INK} />
              <PanelLabel x={middle} y={98} text={section.title} size={span > 1 ? 'section' : 'label'} inverse />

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
                      cx={cx} cy={ROW_Y[row]} radius={15} variant="trimmer"
                      value={((kit[drum]?.[param] ?? fallback) - min) / range}
                      onChange={(n) => store(drum, param, Math.round(min + n * range))}
                      label={name ?? `${section.title} ${print}`}
                      paramKey={`tr909.${drum}.${param}`}
                      defaultValue={(fallback - min) / range}
                    />
                    <PanelLabel x={cx} y={ROW_Y[row] + 34} text={print} />
                  </g>
                );
              })}

              {section.keys.map(([drum, velocity, name, print], i) => {
                const key = section.col + i;
                const cx = colX(key);
                const press = () => play(key, drum, velocity);
                return (
                  <g key={name}>
                    <Led cx={cx} cy={KEY_Y - 12} r={3.5} color={lastKey === key ? ORANGE : undefined} />
                    <g
                      role="button" tabIndex={0} aria-label={name}
                      onPointerDown={press}
                      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); press(); } }}
                      className="group text-accent-primary focus:outline-none" style={{ cursor: 'pointer' }}
                    >
                      <title>{name}</title>
                      <rect x={cx - KEY_W / 2 - 3} y={KEY_Y - 3} width={KEY_W + 6} height={KEY_H + 6} rx={5} fill="none" stroke="currentColor" strokeWidth={2} className="opacity-0 group-focus-visible:opacity-100" />
                      <rect x={cx - KEY_W / 2} y={KEY_Y} width={KEY_W} height={KEY_H} rx={3} fill="#f3f1ec" stroke="#8d9096" className="group-active:opacity-70" />
                      <rect x={cx - KEY_W / 2} y={KEY_Y + KEY_H - 8} width={KEY_W} height={8} rx={3} fill="#cfccc4" />
                      <text x={cx} y={KEY_Y + 36} fontSize={PANEL_TEXT.section} textAnchor="middle" fill={PANEL_INK} style={{ pointerEvents: 'none' }}>{key + 1}</text>
                    </g>
                    <PanelLabel x={cx} y={KEY_Y + KEY_H + 16} text={print} />
                  </g>
                );
              })}
            </g>
          );
        })}
      </ModulePanel>
    </div>
  );
};
