/**
 * VL1FrontPanel.tsx - drawn front of the VL-1 (1981): a long pale plastic case with the speaker at the left, the liquid
 * crystal display beside it, slide switches and a row of rhythm keys. No maker's logo.
 * All 15 engine values are on it (thoughts/shared/research/panel-parts-audit-2026-12-27.md): the real unit takes the
 * envelope, vibrato and tremolo as digits of the calculator memory; here each digit is a slide, 0 to 9.
 * Not drawn: the calculator keys (no sound function) and the 29 note buttons (open owner question): the strip
 * along the bottom is their place and stays empty.
 * Tune is no digit: it stands in the middle at normal pitch and moves a half tone either way.
 */
import React from 'react';
import { DEFAULT_VL1, VL1_RHYTHM_NAMES, VL1_SOUND_NAMES, vl1TuneText } from '@/engine/vl1/VL1Synth';
import { MODULE_PANEL_HOST, ModulePanel, PanelLabel } from './eurorack/ModulePanel';
import { usePanelDrag } from './eurorack/usePanelDrag';
import type { KeyboardPanelProps } from './keyboardPanelParts';
import { RealDefs, RealGlass, RealKey, RealSlide, RealSurface } from './realParts';

const WIDTH = 1000;
const HEIGHT = 476;
const INK = '#2a2b2f';
const LCD_INK = '#27301c';
const ORANGE = '#e0672a';
const SLOT = { width: 16, height: 84 };
const DEFAULTS = DEFAULT_VL1 as Record<string, number | undefined>;

/** The eleven slides, in the order they stand on the case. Every value is 0..1 and shows as the digit 0..9, Tune in cents. */
export const VL1_SLIDES: ReadonlyArray<{ key: string; name: string; text?: (value: number) => string; scale?: readonly [low: string, high: string] }> = [
  { key: 'attack', name: 'Attack' }, { key: 'decay', name: 'Decay' }, { key: 'sustainLevel', name: 'Sustain Level' },
  { key: 'sustainTime', name: 'Sustain Time' }, { key: 'release', name: 'Release' }, { key: 'vibrato', name: 'Vibrato' },
  { key: 'tremolo', name: 'Tremolo' }, { key: 'tune', name: 'Tune', text: vl1TuneText, scale: ['-100', '+100'] }, { key: 'volume', name: 'Volume' },
  { key: 'balance', name: 'Balance' }, { key: 'tempo', name: 'Tempo' },
];
export const VL1_OCTAVES = ['Low', 'Middle', 'High'] as const;

const digit = (value: number): string => String(Math.round(value * 9));
const press = (fn: () => void) => (e: React.KeyboardEvent) => {
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); }
};
const FOCUS = 'group text-accent-primary focus:outline-none';
const RING = 'opacity-0 group-focus-visible:opacity-100';

/** An upright slide: the cap follows the pointer 1:1, arrow keys move it, a double click puts it back. */
// shortcut: no MIDI fast path (useKnobImperative turns a knob, not a cap; same as the ESQ-1 slider); a controller moves the cap through the store. Add one if that lags.
const Slide: React.FC<{ cx: number; y: number; name: string; paramKey: string; value: number; start: number; text?: (value: number) => string; scale?: readonly [low: string, high: string]; onChange: (v: number) => void }> = ({ cx, y, name, paramKey, value, start, text = digit, scale = ['0', '9'], onChange }) => {
  const { shown, handlers } = usePanelDrag({
    turn: value, onTurn: onChange, defaultTurn: start, paramKey, keyStep: 0.01, shiftStep: 1 / 9,
    // RealSlide's cap is 42% of the slot; the group is the slot plus its 2 px rim
    travel: (el) => ((el.getBoundingClientRect().height || SLOT.height + 4) * SLOT.height * 0.58) / (SLOT.height + 4),
  });
  return (
    <g>
      <PanelLabel x={cx} y={y - 12} text={name} />
      <g
        role="slider" tabIndex={0} aria-label={name} aria-orientation="vertical"
        aria-valuemin={0} aria-valuemax={1} aria-valuenow={shown} aria-valuetext={text(shown)}
        {...handlers} className={FOCUS} style={{ cursor: 'ns-resize', touchAction: 'none' }}
      >
        <title>{`${name}: ${text(shown)}`}</title>
        <rect x={cx - 14} y={y - 5} width={28} height={SLOT.height + 10} rx={4} fill="none" stroke="currentColor" strokeWidth={2} className={RING} />
        <RealSlide x={cx - SLOT.width / 2} y={y} width={SLOT.width} height={SLOT.height} position={1 - shown} color={ORANGE} />
      </g>
      {/* the printed scale beside the slot */}
      {scale.map((n, i) => (
        <text key={n} x={cx + (n.length > 1 ? 26 : 22)} y={y + (i ? 14 : SLOT.height - 4)} fontSize={11} textAnchor="middle" fill={INK} opacity={0.7} style={{ pointerEvents: 'none' }}>{n}</text>
      ))}
    </g>
  );
};

/** A slide switch with one printed stop for each option: a press on a stop moves the cap there. */
const Switch: React.FC<{ x: number; y: number; width: number; name: string; options: readonly string[]; current: number; onPick: (index: number) => void }> = ({ x, y, width, name, options, current, onPick }) => {
  const step = width / options.length;
  const at = Math.max(0, Math.min(options.length - 1, current));
  return (
    <g>
      <g aria-hidden="true" style={{ pointerEvents: 'none' }}>
        <rect x={x} y={y} width={width} height={16} rx={2} fill="#070708" />
        <rect x={x} y={y} width={width} height={16} rx={2} fill="url(#rp-recess)" />
        <RealKey x={x + (at + 0.5) * step - 15} y={y + 2} width={30} height={12} color={ORANGE} well="#070708" />
      </g>
      {options.map((option, i) => (
        <g
          key={option} role="button" tabIndex={0} aria-label={`${name}: ${option}`} aria-pressed={at === i}
          onClick={() => onPick(i)} onKeyDown={press(() => onPick(i))} className={FOCUS} style={{ cursor: 'pointer' }}
        >
          <title>{`${name}: ${option}`}</title>
          <rect x={x + i * step} y={y - 3} width={step} height={46} fill="transparent" />
          <rect x={x + i * step + 2} y={y - 3} width={step - 4} height={46} rx={4} fill="none" stroke="currentColor" strokeWidth={2} className={RING} />
          <line x1={x + (i + 0.5) * step} y1={y + 20} x2={x + (i + 0.5) * step} y2={y + 25} stroke={INK} />
          <text x={x + (i + 0.5) * step} y={y + 38} fontSize={11} textAnchor="middle" fill={INK} fontWeight={at === i ? 500 : undefined}>{option}</text>
        </g>
      ))}
    </g>
  );
};

export const VL1FrontPanel: React.FC<KeyboardPanelProps> = ({ parameters, onParamChange }) => {
  const get = (key: string): number => parameters[key] ?? DEFAULTS[key] ?? 0;
  const sound = Math.min(9, Math.round(get('sound') * 10));
  const rhythm = Math.min(9, Math.round(get('rhythm') * 9));
  const rhythmOn = get('rhythmOn') > 0.5;
  const toggleRhythm = () => onParamChange('rhythmOn', rhythmOn ? 0 : 1);
  const slideStep = (WIDTH - 56) / VL1_SLIDES.length;
  return (
    <div className={`${MODULE_PANEL_HOST} w-full p-2`}>
      <ModulePanel bare fill width={WIDTH} height={HEIGHT} title="VL-1">
        <RealDefs />
        <RealSurface width={WIDTH} height={HEIGHT} rx={16} material="plastic" color="#e9e6dc" />

        {/* the speaker: slots in the case */}
        <g data-speaker aria-hidden="true" style={{ pointerEvents: 'none' }}>
          <RealSurface x={28} y={24} width={168} height={80} rx={6} material="plastic" color="#d6d2c6" />
          {Array.from({ length: 9 }, (_, i) => (
            <rect key={i} x={40} y={32 + i * 8} width={144} height={3} rx={1.5} fill="#1c1c1e" opacity={0.85} />
          ))}
        </g>

        {/* the display: what is chosen, and the seven digits the real unit keeps in its memory */}
        <RealGlass x={216} y={30} width={384} height={68} tint="#b9c79a">
          <g data-display style={{ pointerEvents: 'none' }} fill={LCD_INK}>
            <text x={228} y={47} fontSize={11} opacity={0.7}>Sound</text>
            <text x={228} y={66} fontSize={16} fontWeight={500}>{VL1_SOUND_NAMES[sound]}</text>
            <text x={588} y={47} fontSize={11} opacity={0.7} textAnchor="end">Rhythm</text>
            <text x={588} y={66} fontSize={16} fontWeight={500} textAnchor="end">{rhythmOn ? VL1_RHYTHM_NAMES[rhythm] : 'Stopped'}</text>
            <text x={228} y={88} fontSize={11} opacity={0.7}>Envelope, vibrato, tremolo</text>
            <text x={588} y={88} fontSize={13} textAnchor="end" className="font-mono">
              {VL1_SLIDES.slice(0, 7).map((s) => digit(get(s.key))).join(' ')}
            </text>
          </g>
        </RealGlass>

        <g aria-hidden="true" style={{ pointerEvents: 'none' }}>
          <text x={624} y={58} fontSize={24} fontWeight={500} fill={INK}>VL-1</text>
          <text x={624} y={78} fontSize={11} fill={INK} opacity={0.75}>Electronic musical instrument</text>
        </g>
        <PanelLabel x={880} y={40} text="Octave" size="section" />
        <Switch x={805} y={50} width={150} name="Octave" options={VL1_OCTAVES} current={Math.round(get('octave') * 2)} onPick={(i) => onParamChange('octave', i / 2)} />

        <PanelLabel x={WIDTH / 2} y={132} text="Sound" size="section" />
        <Switch x={40} y={142} width={WIDTH - 80} name="Sound" options={VL1_SOUND_NAMES} current={sound} onPick={(i) => onParamChange('sound', i / 10)} />

        {VL1_SLIDES.map((s, i) => (
          <Slide
            key={s.key} cx={28 + (i + 0.5) * slideStep} y={226} name={s.name} paramKey={`vl1.${s.key}`}
            value={get(s.key)} start={DEFAULTS[s.key] ?? 0} text={s.text} scale={s.scale} onChange={(v) => onParamChange(s.key, v)}
          />
        ))}

        <PanelLabel x={388} y={348} text="Rhythm" size="section" />
        {VL1_RHYTHM_NAMES.map((name, i) => {
          // a rhythm key also starts the rhythm, as the panel did before it was drawn
          const pick = () => { onParamChange('rhythm', i / 9); if (!rhythmOn) onParamChange('rhythmOn', 1); };
          const lit = rhythmOn && rhythm === i;
          return (
            <g key={name} role="button" tabIndex={0} aria-label={`Rhythm: ${name}`} aria-pressed={lit} onClick={pick} onKeyDown={press(pick)} className={FOCUS} style={{ cursor: 'pointer' }}>
              <title>{`Rhythm: ${name}`}</title>
              <rect x={24 + i * 73} y={354} width={72} height={48} rx={6} fill="none" stroke="currentColor" strokeWidth={2} className={RING} />
              <RealKey x={28 + i * 73} y={358} width={64} height={40} color="#f4f2ea" material="rubber" well="#bdb9ac" lamp="#ff3b2f" lit={lit} />
              <text x={60 + i * 73} y={391} fontSize={11} textAnchor="middle" fill={INK}>{name}</text>
            </g>
          );
        })}
        <g role="button" tabIndex={0} aria-label="Rhythm Start / Stop" aria-pressed={rhythmOn} onClick={toggleRhythm} onKeyDown={press(toggleRhythm)} className={FOCUS} style={{ cursor: 'pointer' }}>
          <title>{rhythmOn ? 'Stop the rhythm' : 'Start the rhythm'}</title>
          <rect x={776} y={354} width={104} height={48} rx={6} fill="none" stroke="currentColor" strokeWidth={2} className={RING} />
          <RealKey x={780} y={358} width={96} height={40} color={ORANGE} material="rubber" well="#bdb9ac" />
          <text x={828} y={383} fontSize={13} textAnchor="middle" fill="#fff">{rhythmOn ? 'Stop' : 'Start'}</text>
        </g>

        {/* the place of the 29 note buttons: empty until the owner decides (see the head of this file) */}
        <g data-note-buttons-place aria-hidden="true" style={{ pointerEvents: 'none' }}>
          <rect x={28} y={418} width={WIDTH - 56} height={38} rx={4} fill="#d6d2c6" />
          <rect x={28} y={418} width={WIDTH - 56} height={38} rx={4} fill="url(#rp-recess)" opacity={0.5} />
        </g>
      </ModulePanel>
    </div>
  );
};
