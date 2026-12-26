/**
 * SpeakAndSpellHardware.tsx - drawn front panel for the Texas Instruments Speak & Spell (synthType MAMETMS5220).
 * Original drawing in the manner of the 1978 toy: orange case, green fluorescent display of eight characters, the
 * alphabet keys in rows of ten. Not a copy of the maker's artwork. A letter key says its letter and types it; Enter
 * says the word. All speech goes through the engine's own text path (ToneEngine.speakMAMEChipText), the one the
 * editor's Speak button uses. The band below the keys holds the speech chip's parameters (CHIP_SYNTH_DEFS).
 * Inventory: thoughts/shared/research/speak-and-spell-parameter-audit-2026-12-26.md.
 */
import React, { useState } from 'react';
import { getToneEngine } from '@engine/ToneEngine';
import { CHIP_SYNTH_DEFS } from '@/constants/chipParameters';
import { MODULE_PANEL_HOST, ModulePanel, PANEL_INK, PANEL_TEXT } from './eurorack/ModulePanel';
import { PanelRow, type PanelControl, type PanelGroup } from './keyboardPanelParts';

const DEF = CHIP_SYNTH_DEFS.MAMETMS5220;
const paramOf = (key: string) => {
  const p = DEF.parameters.find((q) => q.key === key);
  if (!p) throw new Error(`Speak & Spell panel: the chip has no parameter "${key}"`);
  return p;
};
/** Print for the switches, whose full names are wider than a switch. The full name stays the accessible name. */
const SHORT: Record<string, string> = { sing_mode: 'Sing', use_rom_words: 'Words', rom_knobs: 'Knobs', noise_mode: 'Noise', chirp_type: 'Chirp' };

/** A chip parameter as a panel control: range, default and names from the chip's own table. */
function control(key: string): PanelControl {
  const p = paramOf(key);
  const min = p.min ?? 0;
  const max = p.max ?? 1;
  if (p.type === 'knob') {
    return {
      kind: 'knob', key, name: p.label, label: p.label, min, max, default: p.default,
      options: p.step === 1 ? Array.from({ length: max - min + 1 }, (_, i) => String(min + i)) : undefined,
    };
  }
  return {
    kind: 'tablet', key, name: p.label, label: SHORT[key] ?? p.label, default: p.default,
    states: p.options ? [p.options[0].label.replace(' & ', ' &\n'), p.options[1].label] : ['Off', 'On'],
  };
}
const group = (title: string, ...keys: string[]): PanelGroup => ({ title, controls: keys.map(control) });

// eslint-disable-next-line react-refresh/only-export-components
export const SPEAK_AND_SPELL_GROUPS: PanelGroup[] = [
  group('Output', 'volume', 'cabinet', 'stereo_width'),
  group('Formants', 'brightness', 'k1_index', 'k2_index', 'k3_index'),
  group('Excitation', 'energy_index', 'pitch_index', 'noise_mode', 'chirp_type'),
  group('Speech', 'sing_mode'),
  group('ROM', 'use_rom_words', 'rom_knobs'),
];

/** The display holds eight characters, as the toy's does. */
const DISPLAY_LENGTH = 8;
export const SPEAK_AND_SPELL_ROWS = ['ABCDEFGHIJ', 'KLMNOPQRST', "UVWXYZ'"] as const;
type KeySpot = { print: string; name: string; press: () => void; dark?: boolean };

const WIDTH = 1000;
const HEIGHT = 556;
const KEY_STEP = 78;
const KEY_W = 66;
const KEY_H = 52;
const KEY_X = (WIDTH - 9 * KEY_STEP) / 2;
const ROW_Y = [170, 236, 302] as const;
const ORANGE = '#e8641b';

interface SpeakAndSpellProps {
  parameters: Record<string, number>;
  onParamChange: (key: string, value: number) => void;
  onTextParamChange?: (key: string, value: string) => void;
  instrumentId?: number;
}

export const SpeakAndSpellHardware: React.FC<SpeakAndSpellProps> = ({ parameters, onParamChange, onTextParamChange, instrumentId }) => {
  const [shown, setShown] = useState('');
  const [lastSaid, setLastSaid] = useState('');
  const storedText = (parameters as Record<string, unknown>).speechText;
  const text = typeof storedText === 'string' && storedText ? storedText : paramOf('speechText').defaultText ?? '';

  const say = (words: string) => {
    if (!words || instrumentId === undefined) return;
    setLastSaid(words);
    void getToneEngine().speakMAMEChipText(instrumentId, words);
  };
  const type = (letter: string) => {
    setShown((s) => (s.length < DISPLAY_LENGTH ? s + letter : s));
    // The apostrophe is typed, not said.
    if (letter !== "'") say(letter);
  };
  // Enter says the typed word and keeps it as the instrument's Speech Text; with nothing typed it says the stored text.
  const enter = () => {
    if (shown) onTextParamChange?.('speechText', shown);
    say(shown || text);
  };

  const keys: KeySpot[][] = SPEAK_AND_SPELL_ROWS.map((row) => [...row].map((letter) => ({
    print: letter, name: letter === "'" ? 'Apostrophe' : `Letter ${letter}`, press: () => type(letter),
  })));
  keys[2].push(
    { print: 'Erase', name: 'Erase', press: () => setShown(''), dark: true },
    { print: 'Repeat', name: 'Repeat', press: () => say(lastSaid || text), dark: true },
    { print: 'Enter', name: 'Enter', press: enter, dark: true },
  );

  return (
    <div className={`${MODULE_PANEL_HOST} w-full p-2`}>
      <ModulePanel width={WIDTH} height={HEIGHT} title="Speak & Spell" subtitle="Texas Instruments speech chip: press a letter, then Enter">
        <rect x={16} y={64} width={WIDTH - 32} height={HEIGHT - 76} rx={22} fill={ORANGE} stroke="#b9430f" />
        {/* The fluorescent display. */}
        <rect x={244} y={80} width={512} height={66} rx={8} fill="#b9430f" />
        <rect x={252} y={86} width={496} height={54} rx={4} fill="#07120d" />
        <text
          data-display x={WIDTH / 2} y={124} fontSize={32} textAnchor="middle" fill="#5dffb4" className="font-mono"
          letterSpacing={10} aria-label="Display" style={{ pointerEvents: 'none' }}
        >
          {shown}
        </text>

        {keys.map((row, r) => row.map((key, i) => {
          const x = KEY_X + i * KEY_STEP - KEY_W / 2;
          const y = ROW_Y[r];
          return (
            <g
              key={key.name} role="button" tabIndex={0} aria-label={key.name}
              onPointerDown={key.press}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); key.press(); } }}
              className="group text-accent-primary focus:outline-none" style={{ cursor: 'pointer' }}
            >
              <title>{key.name}</title>
              <rect x={x - 3} y={y - 3} width={KEY_W + 6} height={KEY_H + 6} rx={9} fill="none" stroke="currentColor" strokeWidth={2} className="opacity-0 group-focus-visible:opacity-100" />
              <rect x={x} y={y} width={KEY_W} height={KEY_H} rx={7} fill={key.dark ? '#3b2416' : '#f6e7c1'} stroke="#b9430f" className="group-active:opacity-70" />
              <text
                x={x + KEY_W / 2} y={y + KEY_H / 2 + (key.dark ? 5 : 7)} fontSize={key.dark ? PANEL_TEXT.section : 20} textAnchor="middle"
                fill={key.dark ? '#f6e7c1' : PANEL_INK} style={{ pointerEvents: 'none' }}
              >
                {key.print}
              </text>
            </g>
          );
        }))}

        {/* The speech chip's own parameters: no part of the toy, so they sit in a service band under the keys. */}
        <rect x={16} y={376} width={WIDTH - 32} height={HEIGHT - 388} rx={22} fill="#2a1a12" />
        <PanelRow groups={SPEAK_AND_SPELL_GROUPS} x={27} y={468} titleRise={62} prefix="tms5220" inverse parameters={parameters} onParamChange={onParamChange} />
      </ModulePanel>
    </div>
  );
};
