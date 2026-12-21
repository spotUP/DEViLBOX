/**
 * FM1Panel.tsx - the paged FM-1 panel of the open-firmware synths whose WASM holds the sound engine only (Chordism,
 * Braids). The device is the shared VibePanel (the look DUB-1 has); the upstream firmware draws its own screen, so
 * the screen here is ours: page name, the four knob names and values, and one optional plot.
 * HOME and the F/K row keys open pages, SELECT turns through all of them, KNOB 1..4 are the page's parameters.
 */
import React, { useEffect, useRef, useState } from 'react';
import { getToneEngine } from '../../../engine/ToneEngine';
import { noteToFrequency } from '@/utils/audio-context';
import { VibePanel, VIBE_BUTTON_NAME, VIBE_K_ROW, VIBE_KNOB, type VibeButton, type VibeFm1Button } from './VibePanel';

export type FM1Button = 'FX' | 'SEL' | 'ENV' | 'LFO' | 'EDIT' | 'GLO' | 'HOME' | 'SAVE' | 'ARP' | 'SEQ';

export interface FM1Knob {
  label: string;
  value: number;
  min: number;
  max: number;
  /** One detent of the encoder. Default: a hundredth of the range, at least 1 */
  step?: number;
  /** The value as the screen shows it */
  text: string;
  /** parameterRouter key of the parameter (MIDI CC turns the knob) */
  paramKey?: string;
  /** Turning past max comes back at min and past min at max (a list of named values, such as samples) */
  wrap?: boolean;
  onChange: (value: number) => void;
}

export interface FM1Page {
  button: FM1Button;
  name: string;
  /** Knob 1..4 of the page; null = the knob does nothing on this page */
  knobs: (FM1Knob | null)[];
  /** Drawn on the screen between the page name and the knob values */
  screen?: React.ReactNode;
}

export interface FM1PanelProps {
  /** The panel's wordmark: name, its accent-coloured tail, the line under it */
  wordmark: [string, string, string];
  /** Second screen line (preset or piece name) */
  patchName: string;
  pages: FM1Page[];
  /** The PRESETS jog; null = no presets */
  presets: FM1Knob | null;
  /** The ALGO encoder and its two F-row keys */
  algorithm: FM1Knob | null;
  /** Record, Stop and Play keys of the transport row; left out = drawn, not used */
  transport?: [VibeButton, VibeButton, VibeButton];
  /** Decoration drawn over the panel (the 303 panels' stickers) */
  overlay?: React.ReactNode;
  instrumentId?: number;
}

// The screen's own colours (a device display, not theme colours)
const LCD = { ground: '#060a1a', card: '#141e3c', rule: '#2c3c68', ink: '#e8f2ff', muted: '#92a4ce', hot: '#50ffaa' } as const;
const LCD_PX = 232;          // the screen is laid out at this size and scaled to the panel's 354 px glass
const FIRST_KEY_NOTE = 53;   // the keybed: 27 keys from F3
const KNOB_LABELS = [
  ...[1, 2, 3, 4].map(i => ({ label: `KNOB ${i}`, name: `Knob ${i}` })),
  { label: 'PRESETS', name: 'Presets' }, { label: 'SELECT', name: 'Select' }, { label: 'ALGO', name: 'Algorithm' },
];

/** Same route as the other hardware panels' keyboards: the live synth of this instrument.
 *  `note` is MIDI; the synths' triggerAttack takes a number as Hz (Tone convention), so it goes over as Hz. */
// eslint-disable-next-line react-refresh/only-export-components -- one key route for every FM-1 panel (FM1Panel, K-WASUB)
export function playNote(instrumentId: number | undefined, note: number, on: boolean): void {
  if (instrumentId === undefined) return;
  try {
    const synth = getToneEngine().instruments.get((instrumentId << 16) | 0xFFFF) as unknown as {
      triggerAttack?: (note: number, time?: number, velocity?: number) => void;
      triggerRelease?: (note: number) => void;
    } | undefined;
    const hz = noteToFrequency(note);
    if (on) synth?.triggerAttack?.(hz, undefined, 100 / 127);
    else synth?.triggerRelease?.(hz);
  } catch { /* engine not ready */ }
}

export const FM1Panel: React.FC<FM1PanelProps> = ({ wordmark, patchName, pages, presets, algorithm, transport, instrumentId, overlay }) => {
  const [pageIndex, setPageIndex] = useState(0);
  const [octave, setOctave] = useState(0);

  const current = Math.min(pageIndex, pages.length - 1);
  const page = pages[current];
  const pagesOfButton = pages.filter(p => p.button === page.button);

  const pressButton = (button: FM1Button) => {
    // First press opens the button's first page; pressing the lit button again steps through its pages
    const mine = pages.map((p, i) => (p.button === button ? i : -1)).filter(i => i >= 0);
    if (mine.length) setPageIndex(mine[(mine.indexOf(current) + 1) % mine.length]);
  };

  const pageKnob: FM1Knob = {
    label: 'Page', value: current, min: 0, max: pages.length - 1, step: 1, text: page.name,
    onChange: v => setPageIndex(Math.round(v)),
  };
  // VIBE_KNOB order. A drag keeps the handler of the render it started in, so a turn reads the knobs of the latest
  // render, and `sent` holds the values written since: several detents before the next render add up.
  const knobsRef = useRef<(FM1Knob | null)[]>([]);
  const sentRef = useRef(new Map<number, number>());
  const knobs = [...[0, 1, 2, 3].map(i => page.knobs[i] ?? null), presets, pageKnob, algorithm];
  useEffect(() => { knobsRef.current = knobs; sentRef.current.clear(); });
  const onTurn = (i: number, detents: number) => {
    const knob = knobsRef.current[i];
    if (!knob) return;
    const step = knob.step ?? Math.max(1, Math.round((knob.max - knob.min) / 100));
    const raw = (sentRef.current.get(i) ?? knob.value) + detents * step;
    const span = knob.max - knob.min + step;
    const next = knob.wrap
      ? knob.min + (((raw - knob.min) % span) + span) % span
      : Math.max(knob.min, Math.min(knob.max, raw));
    sentRef.current.set(i, next);
    knob.onChange(next);
  };

  const pageButton = (b: FM1Button, color?: string): VibeButton => {
    const used = pages.some(p => p.button === b);
    return {
      name: VIBE_BUTTON_NAME[b], label: b, color, lit: page.button === b,
      onDown: used ? () => pressButton(b) : undefined,
    };
  };
  const octaveButton = (b: VibeFm1Button, step: number): VibeButton => ({
    name: VIBE_BUTTON_NAME[b], lit: octave * step > 0, onDown: () => setOctave(o => Math.max(-3, Math.min(3, o + step))),
  });
  const algoKey = (label: string, name: string, detents: number): VibeButton =>
    ({ name, label, turn: algorithm ? [VIBE_KNOB.encoderB, detents] : undefined });

  return (
    <div className="relative flex p-3 w-full h-full min-h-0 bg-dark-bg" data-testid="fm1-panel">
      <VibePanel
        wordmark={wordmark}
        screen={(
          <div className="screen" data-testid="fm1-screen">
            <div
              className="font-mono flex flex-col px-3 py-2 gap-1"
              style={{ width: LCD_PX, height: LCD_PX, transform: `scale(${354 / LCD_PX})`, transformOrigin: '0 0', background: LCD.ground, color: LCD.ink }}
            >
              <div className="flex justify-between text-[10px]" style={{ color: LCD.muted }}>
                <span>{wordmark[0]}{wordmark[1]}</span>
                <span>{octave ? `Octave ${octave > 0 ? '+' : ''}${octave}` : ''}</span>
              </div>
              <div className="text-[11px] truncate" style={{ color: LCD.hot }}>{patchName}</div>
              <div className="flex justify-between text-[12px] pb-0.5" style={{ borderBottom: `1px solid ${LCD.rule}` }}>
                <span className="truncate">{page.name}</span>
                <span style={{ color: LCD.muted }}>{pagesOfButton.indexOf(page) + 1}/{pagesOfButton.length}</span>
              </div>
              <div className="flex-1 min-h-0 overflow-hidden flex flex-col">{page.screen}</div>
              <div className="grid grid-cols-2 gap-1">
                {[0, 1, 2, 3].map(i => {
                  const knob = page.knobs[i];
                  return (
                    <div key={i} className="px-1.5 py-0.5 rounded min-w-0" style={{ background: LCD.card }}>
                      <div className="text-[9px] truncate" style={{ color: LCD.muted }}>{knob ? knob.label : '-'}</div>
                      <div className="text-[11px] truncate">{knob ? knob.text : ''}</div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
        knobs={KNOB_LABELS.map((k, i) => ({ ...k, paramKey: knobs[i]?.paramKey }))} onTurn={onTurn}
        home={pageButton('HOME')}
        shift={{ name: 'Shift (not used)' }}
        fRow={[
          pageButton('SEQ'), pageButton('GLO'), pageButton('SAVE'),
          algoKey('ALGO -', 'Algorithm Down', -1), algoKey('ALGO +', 'Algorithm Up', 1),
          { name: 'F6 (not used)', label: 'F6' },
        ]}
        kRow={VIBE_K_ROW.map(({ b, led }) => pageButton(b as FM1Button, led))}
        transport={[
          octaveButton('OCT-', -1), octaveButton('OCT+', 1),
          ...(transport ?? [{ name: 'Record (not used)' }, { name: 'Stop (not used)' }, { name: 'Play (not used)' }]),
        ]}
        litKeys={0}
        onKey={(k, on) => playNote(instrumentId, FIRST_KEY_NOTE + k + 12 * octave, on)}
      />
      {overlay}
    </div>
  );
};
