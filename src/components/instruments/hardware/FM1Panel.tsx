/**
 * FM1Panel.tsx - M-VAVE FM-1 front panel, shared by the open-firmware synths (Chordism, DUB-1).
 * Geometry and skin colours follow fm1-base web/fm1panel.js (MPL-2.0, Copyright (C) 2026 Charles Vestal).
 * The upstream web pages run the whole firmware and let it draw the screen. Our WASM modules hold the sound
 * engine only, so the screen here is ours: page name, the four knob names and values, and one optional plot.
 */
import React, { useState } from 'react';
import { Knob } from '@components/controls/Knob';
import { getToneEngine } from '../../../engine/ToneEngine';

export type FM1Button = 'FX' | 'SEL' | 'ENV' | 'LFO' | 'EDIT' | 'GLO' | 'HOME' | 'SAVE' | 'ARP' | 'SEQ' | 'PLAY' | 'REC';

export interface FM1Knob {
  label: string;
  value: number;
  min: number;
  max: number;
  defaultValue?: number;
  /** The value as the screen shows it */
  text: string;
  onChange: (value: number) => void;
  paramKey?: string;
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
  model: string;
  /** Second screen line (preset or piece name) */
  patchName: string;
  pages: FM1Page[];
  /** MASTER, SELECT, PRESETS, ALGORITHM. 'pages' = the knob turns the pages; null = no engine parameter */
  left: (FM1Knob | 'pages' | null)[];
  instrumentId?: number;
}

// Hardware skin (upstream panel art), not theme colours
const SKIN = {
  body: '#3a3d42', tray: '#26282c', keyWhite: '#d9dadc', keyBlack: '#c9cacd', button: '#2e3135',
  buttonEdge: '#4a4d52', label: '#e8e8ea', bezel: '#111214', lit: '#f28a5a', litInk: '#2a140a',
  litWhite: '#f6b48e', litBlack: '#4cc3b6',
  lcdGround: '#060a1a', lcdCard: '#141e3c', lcdRule: '#2c3c68', lcdInk: '#e8f2ff', lcdMuted: '#92a4ce', lcdHot: '#50ffaa',
} as const;

const LEFT_KNOBS: [string, number, number][] = [['MASTER', 105, 100], ['SELECT', 215, 100], ['PRESETS', 105, 205], ['ALGORITHM', 215, 205]];
const BUTTON_ROWS: FM1Button[][] = [['FX', 'SEL', 'ENV', 'LFO', 'EDIT', 'GLO'], ['HOME', 'SAVE', 'ARP', 'SEQ', 'PLAY', 'REC']];

// Keybed: 27 keys from F3. Key index (semitone from F3) of the white and black keys, left to right.
const WHITE_KEYS = [0, 2, 4, 6, 7, 9, 11, 12, 14, 16, 18, 19, 21, 23, 24, 26];
const BLACK_KEYS = [1, 3, 5, 8, 10, 13, 15, 17, 20, 22, 25];
const BLACK_AFTER_WHITE = [0, 1, 2, 4, 5, 7, 8, 9, 11, 12, 14];
const KEY_PITCH = (928 - 24) / 16;
const KEY_WIDTH = KEY_PITCH * 0.78;
const FIRST_KEY_NOTE = 53;

const box = (left: number, top: number, width: number, height: number, radius: number, background: string): React.CSSProperties =>
  ({ position: 'absolute', left, top, width, height, borderRadius: radius, background });

/** Same route as the other hardware panels' keyboards: the live synth of this instrument */
function playNote(instrumentId: number | undefined, note: number, on: boolean): void {
  if (instrumentId === undefined) return;
  try {
    const synth = getToneEngine().instruments.get((instrumentId << 16) | 0xFFFF) as unknown as {
      triggerAttack?: (note: number, time?: number, velocity?: number) => void;
      triggerRelease?: (note: number) => void;
    } | undefined;
    if (on) synth?.triggerAttack?.(note, undefined, 100 / 127);
    else synth?.triggerRelease?.(note);
  } catch { /* engine not ready */ }
}

const PanelKnob: React.FC<{ knob: FM1Knob | null; caption: string; x: number; y: number; radius: number }> = ({ knob, caption, x, y, radius }) => (
  <>
    <div style={{ position: 'absolute', left: x - 60, top: y - radius - 30, width: 120, textAlign: 'center', color: SKIN.label }}
      className="font-mono text-[13px]">{caption}</div>
    <div style={box(x - radius - 5, y - radius - 5, 2 * radius + 10, 2 * radius + 10, radius + 5, SKIN.tray)} />
    <div className="absolute -translate-x-1/2 -translate-y-1/2" style={{ left: x, top: y }}>
      <Knob
        size="sm" hideValue
        value={knob?.value ?? 0} min={knob?.min ?? 0} max={knob?.max ?? 1}
        defaultValue={knob?.defaultValue}
        bipolar={(knob?.min ?? 0) < 0}
        disabled={!knob}
        onChange={knob?.onChange ?? (() => undefined)}
        paramKey={knob?.paramKey}
        title={knob ? `${knob.label}: ${knob.text}` : `${caption}: no function on this page`}
      />
    </div>
  </>
);

export const FM1Panel: React.FC<FM1PanelProps> = ({ model, patchName, pages, left, instrumentId }) => {
  const [pageIndex, setPageIndex] = useState(0);
  const [octave, setOctave] = useState(0);
  const [heldKey, setHeldKey] = useState<number | null>(null);

  const current = Math.min(pageIndex, pages.length - 1);
  const page = pages[current];
  const pagesOfButton = pages.filter(p => p.button === page.button);

  const pressButton = (button: FM1Button) => {
    // First press opens the button's first page; pressing the lit button again steps through its pages
    const mine = pages.map((p, i) => (p.button === button ? i : -1)).filter(i => i >= 0);
    if (!mine.length) return;
    setPageIndex(mine[(mine.indexOf(current) + 1) % mine.length]);
  };

  const pageKnob: FM1Knob = {
    label: 'Page', value: current, min: 0, max: pages.length - 1, text: page.name,
    onChange: v => setPageIndex(Math.round(v)),
  };

  const key = (index: number, on: boolean) => {
    playNote(instrumentId, FIRST_KEY_NOTE + index + 12 * octave, on);
    setHeldKey(on ? index : null);
  };
  const keyHandlers = (index: number) => ({
    onPointerDown: () => key(index, true),
    onPointerUp: () => { if (heldKey === index) key(index, false); },
    onPointerLeave: () => { if (heldKey === index) key(index, false); },
  });

  return (
    <div className="overflow-auto w-full">
      <div className="relative mx-auto select-none" style={{ width: 1000, height: 640 }} data-testid="fm1-panel">
        <div style={box(4, 4, 992, 632, 44, SKIN.body)} />

        {LEFT_KNOBS.map(([caption, x, y], i) => {
          const spec = left[i];
          return <PanelKnob key={caption} caption={caption} x={x} y={y} radius={24} knob={spec === 'pages' ? pageKnob : spec} />;
        })}
        {[0, 1, 2, 3].map(i => (
          <PanelKnob key={i} caption={`KNOB ${i + 1}`} x={610 + i * 104} y={100} radius={22} knob={page.knobs[i] ?? null} />
        ))}

        {/* Octave keys */}
        <div style={box(58, 258, 210, 58, 14, SKIN.tray)} />
        {([['OCT-', 72, -1], ['OCT+', 170, 1]] as const).map(([caption, x, step]) => (
          <button key={caption} type="button" title={`Keyboard octave ${octave + step > 0 ? '+' : ''}${octave + step}`}
            onClick={() => setOctave(o => Math.max(-3, Math.min(3, o + step)))}
            style={{ ...box(x, 268, 82, 38, 9, SKIN.button), border: `1px solid ${SKIN.buttonEdge}`, color: SKIN.label }}
            className="font-mono text-[13px]">{caption}</button>
        ))}

        {/* Screen */}
        <div style={box(300, 44, 236, 236, 26, SKIN.bezel)} />
        <div style={{ ...box(302, 46, 232, 232, 24, SKIN.lcdGround), color: SKIN.lcdInk }}
          className="font-mono overflow-hidden flex flex-col px-3 py-2 gap-1" data-testid="fm1-screen">
          <div className="flex justify-between text-[10px]" style={{ color: SKIN.lcdMuted }}>
            <span>{model}</span>
            <span>{octave ? `Octave ${octave > 0 ? '+' : ''}${octave}` : ''}</span>
          </div>
          <div className="text-[11px] truncate" style={{ color: SKIN.lcdHot }}>{patchName}</div>
          <div className="flex justify-between text-[12px] pb-0.5" style={{ borderBottom: `1px solid ${SKIN.lcdRule}` }}>
            <span className="truncate">{page.name}</span>
            <span style={{ color: SKIN.lcdMuted }}>{pagesOfButton.indexOf(page) + 1}/{pagesOfButton.length}</span>
          </div>
          <div className="flex-1 min-h-0 overflow-hidden">{page.screen}</div>
          <div className="grid grid-cols-2 gap-1">
            {[0, 1, 2, 3].map(i => {
              const knob = page.knobs[i];
              return (
                <div key={i} className="px-1.5 py-0.5 rounded min-w-0" style={{ background: SKIN.lcdCard }}>
                  <div className="text-[9px] truncate" style={{ color: SKIN.lcdMuted }}>{knob ? knob.label : '-'}</div>
                  <div className="text-[11px] truncate">{knob ? knob.text : ''}</div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Page buttons */}
        <div style={box(568, 160, 400, 140, 18, SKIN.tray)} />
        {BUTTON_ROWS.map((row, r) => row.map((button, i) => {
          const lit = page.button === button;
          const used = pages.some(p => p.button === button);
          return (
            <button key={button} type="button" disabled={!used} aria-pressed={lit}
              title={used ? pages.filter(p => p.button === button).map(p => p.name).join(', ') : `${button}: not part of this port`}
              onClick={() => pressButton(button)}
              style={{
                ...box(582 + i * 63, 174 + r * 62, 54, 48, 9, lit ? SKIN.lit : SKIN.button),
                border: `1px solid ${SKIN.buttonEdge}`, color: lit ? SKIN.litInk : SKIN.label, opacity: used ? 1 : 0.35,
              }}
              className="font-mono text-[12px]">{button}</button>
          );
        }))}

        {/* Keybed */}
        <div style={box(36, 340, 928, 270, 18, SKIN.tray)} />
        {WHITE_KEYS.map((index, i) => (
          <div key={index} {...keyHandlers(index)} data-key={index}
            style={{ ...box(48 + i * KEY_PITCH + (KEY_PITCH - KEY_WIDTH) / 2, 340 + 270 * 0.43, KEY_WIDTH, 270 * 0.52, 8,
              heldKey === index ? SKIN.litWhite : SKIN.keyWhite), cursor: 'pointer' }} />
        ))}
        {BLACK_KEYS.map((index, i) => (
          <div key={index} {...keyHandlers(index)} data-key={index}
            style={{ ...box(48 + (BLACK_AFTER_WHITE[i] + 1) * KEY_PITCH - KEY_WIDTH / 2, 340 + 270 * 0.06, KEY_WIDTH, 270 * 0.33, KEY_WIDTH / 2,
              heldKey === index ? SKIN.litBlack : SKIN.keyBlack), cursor: 'pointer' }} />
        ))}
      </div>
    </div>
  );
};
