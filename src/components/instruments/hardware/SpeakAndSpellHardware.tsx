/**
 * SpeakAndSpellHardware.tsx - drawn front panel for the Texas Instruments Speak & Spell (synthType MAMETMS5220).
 * Original drawing after the 1978 toy: red case with the carrying handle, the black band with the speaker slots and
 * the blue fluorescent display of eight characters, the yellow face with the blue key field, round amber letter keys
 * in rows of ten and red command keys with their legends printed beside them. Drawn with the shared realistic parts
 * (realParts.tsx). Not a copy of the maker's artwork. A letter key says its letter and types it; Enter
 * says the word. All speech goes through the engine's own text path (ToneEngine.speakMAMEChipText), the one the
 * editor's Speak button uses. The band below the keys holds the speech chip's parameters (CHIP_SYNTH_DEFS).
 * Inventory: thoughts/shared/research/speak-and-spell-parameter-audit-2026-12-26.md.
 */
import React, { useState } from 'react';
import { getToneEngine } from '@engine/ToneEngine';
import { CHIP_SYNTH_DEFS } from '@/constants/chipParameters';
import { MODULE_PANEL_HOST, ModulePanel, PANEL_INK, PANEL_TEXT } from './eurorack/ModulePanel';
import { RealDefs, RealSurface, RealScrew, realKnob } from './realParts';
import { PanelRow, type PanelControl, type PanelGroup } from './keyboardPanelParts';

const DEF = CHIP_SYNTH_DEFS.MAMETMS5220;
const paramOf = (key: string) => {
  const p = DEF.parameters.find((q) => q.key === key);
  if (!p) throw new Error(`Speak & Spell panel: the chip has no parameter "${key}"`);
  return p;
};
/** Print for the switches, whose full names are wider than a switch. The full name stays the accessible name. */
const SHORT: Record<string, string> = { sing_mode: 'Sing', syllable_mode: 'Syllables', use_rom_words: 'Words', rom_knobs: 'Knobs', noise_mode: 'Noise', chirp_type: 'Chirp' };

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
  group('Speech', 'sing_mode', 'syllable_mode'),
  group('ROM', 'use_rom_words', 'rom_knobs'),
];

/** The display holds eight characters, as the toy's does. */
const DISPLAY_LENGTH = 8;
export const SPEAK_AND_SPELL_ROWS = ['ABCDEFGHIJ', 'KLMNOPQRST', "UVWXYZ'"] as const;
type KeySpot = { print: string; name: string; press: () => void; dark?: boolean };

const WIDTH = 1000;
const HEIGHT = 640;
const KEY_STEP = 84;
const KEY_R = 23;
const KEY_X = (WIDTH - 9 * KEY_STEP) / 2;
const ROW_Y = [230, 286, 342] as const;
const RED = '#dd3219';
const YELLOW = '#f3d021';
const BLUE = '#2f9be0';
const AMBER = '#f0a62c';
const GLOW = '#58dcff';
const KNOB = realKnob({ cap: AMBER, pointer: '#1b1b1d' });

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
      <ModulePanel bare fill width={WIDTH} height={HEIGHT} title="Speak & Spell">
        <RealDefs />
        <RealSurface width={WIDTH} height={HEIGHT} rx={44} material="plastic" color={RED} />
        {/* The carrying handle: a hole through the case. */}
        <rect x={270} y={18} width={460} height={46} rx={23} className="fill-dark-bg" />
        <rect x={270} y={18} width={460} height={46} rx={23} fill="url(#rp-recess)" />
        <rect x={270.5} y={18.5} width={459} height={45} rx={22.5} fill="none" stroke="#000" strokeOpacity={0.5} />
        {/* The black band: speaker slots at the left, the fluorescent display behind its smoked window at the right. */}
        <rect x={0} y={82} width={WIDTH} height={82} fill="#151516" />
        <rect x={0} y={82} width={WIDTH} height={82} fill="url(#rp-sheen-soft)" />
        <rect x={0} y={82} width={WIDTH} height={1.5} fill="#000" opacity={0.6} />
        <rect x={0} y={162.5} width={WIDTH} height={1.5} fill="#000" opacity={0.5} />
        {Array.from({ length: 8 }, (_, i) => (
          <g key={i}>
            <rect x={26} y={90 + i * 9} width={300} height={5} rx={1.5} fill="#000" />
            <rect x={26} y={95 + i * 9} width={300} height={1} fill="#fff" opacity={0.14} />
          </g>
        ))}
        <rect x={420} y={94} width={540} height={46} rx={3} fill="#05080a" />
        <rect x={420} y={94} width={540} height={46} rx={3} fill="url(#rp-glass)" />
        <text
          data-display x={690} y={128} fontSize={30} textAnchor="middle" fill={GLOW} className="font-mono"
          letterSpacing={10} aria-label="Display" style={{ pointerEvents: 'none' }}
        >
          {shown}
        </text>
        <text x={960} y={156} fontSize={PANEL_TEXT.label} textAnchor="end" fill="#c9c9c4">Texas Instruments speech chip: press a letter, then Enter</text>

        {/* The yellow face, and on it the blue key field in its red frame. */}
        <RealSurface x={28} y={178} width={WIDTH - 56} height={284} rx={30} material="plastic" color={YELLOW} raised={false} />
        <rect x={52} y={192} width={WIDTH - 104} height={206} rx={26} fill={RED} />
        <rect x={59} y={199} width={WIDTH - 118} height={192} rx={20} fill={BLUE} />
        <rect x={59} y={199} width={WIDTH - 118} height={192} rx={20} fill="url(#rp-sheen-soft)" />
        <text x={66} y={444} fontSize={34} fontWeight={800} fill={RED} aria-hidden="true">Speak <tspan fill={YELLOW} stroke="#c9a80f" strokeWidth={1}>&amp;</tspan> <tspan fill={BLUE}>Spell</tspan></text>

        {keys.map((row, r) => row.map((key, i) => {
          const x = KEY_X + i * KEY_STEP;
          const y = ROW_Y[r];
          return (
            <g
              key={key.name} role="button" tabIndex={0} aria-label={key.name}
              onPointerDown={key.press}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); key.press(); } }}
              className="group text-accent-primary focus:outline-none" style={{ cursor: 'pointer' }}
            >
              <title>{key.name}</title>
              <circle cx={x} cy={y} r={KEY_R + 4} fill="none" stroke="currentColor" strokeWidth={2} className="opacity-0 group-focus-visible:opacity-100" />
              {/* a round key standing out of the field: shadow, rim, domed top */}
              <circle data-key-cap cx={x + 2} cy={y + 3} r={KEY_R} fill="#000" opacity={0.35} />
              <circle cx={x} cy={y} r={KEY_R} fill={key.dark ? '#a81c10' : '#d9821a'} />
              <circle cx={x} cy={y} r={KEY_R - 4} fill={key.dark ? RED : AMBER} />
              <circle cx={x} cy={y} r={KEY_R - 4} fill="url(#rp-sheen)" />
              <path d={`M${x - KEY_R * 0.9} ${y - KEY_R * 0.3} A${KEY_R} ${KEY_R} 0 0 1 ${x + KEY_R * 0.3} ${y - KEY_R * 0.9}`} fill="none" stroke="#fff" strokeOpacity={0.6} strokeWidth={1.2} strokeLinecap="round" />
              <circle cx={x} cy={y} r={KEY_R} fill="#000" className="opacity-0 group-active:opacity-25" />
              {key.dark
                // A command key carries no letter: its legend is printed in yellow under it, as on the toy.
                ? <text x={x} y={y + KEY_R + 17} fontSize={PANEL_TEXT.section} fontWeight={500} textAnchor="middle" fill={YELLOW} style={{ pointerEvents: 'none' }}>{key.print}</text>
                : <text x={x} y={y + 7} fontSize={20} fontWeight={500} textAnchor="middle" fill={PANEL_INK} style={{ pointerEvents: 'none' }}>{key.print}</text>}
            </g>
          );
        }))}

        {/* The speech chip's own parameters: no part of the toy, so they sit on a black service plate under the face. */}
        <RealSurface x={16} y={474} width={WIDTH - 32} height={150} rx={12} material="plastic" color="#1b1b1d" />
        {[[30, 488], [WIDTH - 30, 488], [30, 610], [WIDTH - 30, 610]].map(([cx, cy], i) => <RealScrew key={i} cx={cx} cy={cy} r={4} turn={15 + i * 50} cross />)}
        <PanelRow groups={SPEAK_AND_SPELL_GROUPS} x={27} y={560} titleRise={62} prefix="tms5220" inverse look={KNOB} parameters={parameters} onParamChange={onParamChange} />
      </ModulePanel>
    </div>
  );
};
