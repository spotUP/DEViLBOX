/**
 * Panel.tsx - drawn front panel of the DMX, after the places of MAME's layout (src/mame/layout/oberheim_dmx.lay, CC0,
 * m1macrophage): the tuning trimmers of the voice cards, ten faders, 24 drum buttons, keypad, display and sequencer
 * buttons, and a strip with what sits on the back. No brand marks and no copy of the maker's artwork.
 */
import React, { useCallback } from 'react';
import type { PackageConfig, PackagePanelProps } from '@engine/registry/SynthDescriptor';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { EurorackKnob } from '@components/instruments/hardware/eurorack/EurorackKnob';
import { Jack, MODULE_PANEL_HOST, ModulePanel, PanelLabel } from '@components/instruments/hardware/eurorack/ModulePanel';
import { usePanelDrag } from '@components/instruments/hardware/eurorack/usePanelDrag';
import { RealDefs, RealGlass, RealKey, RealRocker, RealScrew, RealSurface, realKnob } from '@components/instruments/hardware/realParts';
import { COLUMNS, PARAMS, at } from './machine';
import { RomNotice } from './RomNotice';
import { holdHandlers, useDmxMachine, useDmxValues } from './useDmx';

const WIDTH = 960, HEIGHT = 662;
const CASE = '#262926', PRINT = '#e9ebe6', RULE = '#4f8fc4', GLOW = '#ff4b3a';
const TRIMMER = realKnob({ cap: '#3b3e44' });
const TRACK = 176, CAP = 20, FADER_TOP = 134;
/** The middle of a column of the layout: faders, trimmers and drum buttons stand below one another */
const columnX = (i: number) => 84 + 65 * i;
const MASTER_X = 688;
const SHORT: Record<string, string> = {
  'Hi-Hat Closed': 'Closed', 'Hi-Hat Accent': 'Accent', 'Hi-Hat Open': 'Open', 'Tambourine 1': 'Tamb 1', 'Tambourine 2': 'Tamb 2',
};

interface CellProps { index: number; value: number; set: (index: number, value: number) => void }

// shortcut: no MIDI fast path (useKnobImperative turns a knob, not a cap; same as the ESQ-1 sliders); a controller moves the cap through the store. Add one if that lags.
const Fader: React.FC<CellProps & { x: number }> = ({ index, value, set, x }) => {
  const p = PARAMS[index];
  const { shown, handlers } = usePanelDrag({
    turn: value / 100, onTurn: (turn) => set(index, turn * 100), defaultTurn: p.def / 100, keyStep: 0.01, shiftStep: 0.1, paramKey: `oberheimDmx.${p.key}`,
    travel: (el) => ((el.getBoundingClientRect().height || TRACK + 12) * (TRACK - CAP)) / (TRACK + 12),
  });
  const text = String(Math.round(shown * 100)), capY = FADER_TOP + (1 - shown) * (TRACK - CAP);
  return (
    <g
      role="slider" tabIndex={0} aria-label={p.name} aria-orientation="vertical" aria-valuemin={0} aria-valuemax={1} aria-valuenow={shown} aria-valuetext={text}
      className="group text-accent-primary focus:outline-none" style={{ cursor: 'ns-resize', touchAction: 'none' }} {...handlers}
    >
      <title>{`${p.name}: ${text}`}</title>
      <rect x={x - 22} y={FADER_TOP - 6} width={44} height={TRACK + 12} rx={3} fill="#1c1e1c" stroke="currentColor" strokeWidth={2} className="[stroke-opacity:0] group-focus-visible:[stroke-opacity:1]" />
      {Array.from({ length: 11 }, (_, i) => (
        <rect key={i} x={x - (i % 5 ? 14 : 19)} y={FADER_TOP + CAP / 2 + (i / 10) * (TRACK - CAP) - 0.5} width={i % 5 ? 28 : 38} height={1} fill={PRINT} opacity={0.5} />
      ))}
      <rect x={x - 4} y={FADER_TOP - 2} width={8} height={TRACK + 4} rx={2} fill="#050506" />
      <rect x={x - 4} y={FADER_TOP - 2} width={8} height={TRACK + 4} rx={2} fill="url(#rp-recess)" />
      <rect x={x - 13} y={capY + 3} width={30} height={CAP} rx={2} fill="#000" opacity={0.5} />
      <rect x={x - 15} y={capY} width={30} height={CAP} rx={2} fill="#17181a" />
      <rect x={x - 15} y={capY} width={30} height={CAP} rx={2} fill="url(#rp-sheen)" />
      <rect x={x - 15} y={capY + CAP / 2 - 1} width={30} height={2} fill="#f4f4f1" />
      <rect x={x - 14.5} y={capY + 0.5} width={29} height={CAP - 1} rx={2} fill="none" stroke="#000" strokeOpacity={0.6} />
    </g>
  );
};

/** A key of the unit: down as long as it is held. `x`, `y`: the middle of its top edge. */
const Held: React.FC<{ index: number; x: number; y: number; width: number; height: number; color: string; lit: boolean; press: (index: number, on: boolean) => void; children?: React.ReactNode }> = ({
  index, x, y, width, height, color, lit, press, children,
}) => (
  <g
    role="button" tabIndex={0} aria-label={PARAMS[index].name} aria-pressed={lit}
    className="group text-accent-primary focus:outline-none" style={{ cursor: 'pointer', touchAction: 'none' }} {...holdHandlers((on) => press(index, on))}
  >
    <title>{PARAMS[index].name}</title>
    <rect x={x - width / 2 - 4} y={y - 4} width={width + 8} height={height + 8} rx={4} fill="none" stroke="currentColor" strokeWidth={2} className="opacity-0 group-focus-visible:opacity-100" />
    <g transform={lit ? 'translate(0 1.5)' : undefined}>
      <RealKey x={x - width / 2} y={y} width={width} height={height} color={color} well="#0c0d0c" />
      {lit && <rect x={x - width / 2} y={y} width={width} height={height} rx={2} fill="#000" opacity={0.22} />}
      {children}
    </g>
  </g>
);

const Rocker: React.FC<CellProps & { x: number; y: number }> = ({ index, value, set, x, y }) => {
  const p = PARAMS[index];
  const flip = () => set(index, value > 0.5 ? 0 : 1);
  return (
    <g
      role="button" tabIndex={0} aria-label={p.name} aria-pressed={value > 0.5} onClick={flip}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); flip(); } }}
      className="group text-accent-primary focus:outline-none" style={{ cursor: 'pointer' }}
    >
      <title>{`${p.name}: ${p.choices?.[Math.round(value)]}`}</title>
      <rect x={x - 15} y={y - 4} width={30} height={42} rx={4} fill="none" stroke="currentColor" strokeWidth={2} className="opacity-0 group-focus-visible:opacity-100" />
      <RealRocker x={x - 11} y={y} width={22} height={34} on={value > 0.5} color="#3a3d3a" />
    </g>
  );
};

const KEY_COLOR = '#c9cbc4';
/** Keypad as in the layout: 7 8 9, 4 5 6, 1 2 3, then the arrows around 0 */
const KEYPAD = [['key_7', 'key_8', 'key_9'], ['key_4', 'key_5', 'key_6'], ['key_1', 'key_2', 'key_3'], ['left', 'key_0', 'right']];
const KEY_PRINT: Record<string, string> = { left: '<', right: '>' };
const RIGHT = [752, 798, 844, 890];
const EDIT_KEYS: ReadonlyArray<{ key: string; print: string; x: number; y: number; color?: string }> = [
  { key: 'tempo', print: 'Tempo', x: 604, y: 332 }, { key: 'signature', print: 'Sign', x: 652, y: 332 }, { key: 'quantize', print: 'Quantize', x: 700, y: 332 },
  { key: 'swing', print: 'Swing', x: RIGHT[0], y: 404 }, { key: 'song', print: 'Song', x: RIGHT[1], y: 404 }, { key: 'edit', print: 'Edit', x: RIGHT[2], y: 404 }, { key: 'step', print: 'Step', x: RIGHT[3], y: 404 },
  { key: 'record', print: 'Record', x: RIGHT[0], y: 462, color: '#b8322a' }, { key: 'erase', print: 'Erase', x: RIGHT[1], y: 462 }, { key: 'copy', print: 'Copy', x: RIGHT[2], y: 462 }, { key: 'length', print: 'Length', x: RIGHT[3], y: 462 },
];
const BACK_Y = 584;
const BACK_ROCKERS: ReadonlyArray<[string, string]> = [['output', 'Stereo\nOutput'], ['velocity', 'Velocity\nVariation'], ['protect', 'Memory\nProtect'], ['cassette', 'Cassette\nEnable']];
const BACK_CONTACTS: ReadonlyArray<[string, string]> = [
  ['foot_start', 'Start\nSwitch'], ['foot_next', 'Next\nSwitch'], ['trig_bass', 'Bass\nTrigger'], ['trig_snare', 'Snare\nTrigger'], ['trig_hihat', 'Hi-Hat\nTrigger'],
  ['trig_tom1', 'Tom 1\nTrigger'], ['trig_tom2', 'Tom 2\nTrigger'], ['trig_cymbal', 'Cymbal\nTrigger'], ['trig_perc1', 'Perc 1\nTrigger'], ['trig_perc2', 'Perc 2\nTrigger'],
];
const CLOCK_PRINT = ['Clock\nIn', 'Clock\n24', 'Clock\n48', 'Clock\n96'];

export const OberheimDmxPanel: React.FC<PackagePanelProps> = ({ instrumentId }) => {
  const stored = useInstrumentStore((s) => s.instruments.find((i) => i.id === instrumentId)?.oberheimDmx);
  const write = useCallback((oberheimDmx: PackageConfig) => {
    if (instrumentId !== undefined) useInstrumentStore.getState().updateInstrumentRealtime(instrumentId, { oberheimDmx });
  }, [instrumentId]);
  const { values, set } = useDmxValues(stored, write);
  const { status, down, press } = useDmxMachine(instrumentId);
  const cell = (key: string) => ({ index: at(key), value: values[at(key)], set });
  const held = (key: string) => ({ index: at(key), lit: down.has(at(key)) || values[at(key)] > 0.5, press });
  const clock = Math.round(values[at('clock_in')]), sync = values[at('sync_in')] > 0.5;
  const backX = (i: number) => 60 + i * 56;

  return (
    <div className={`${MODULE_PANEL_HOST} w-full p-2 flex flex-col gap-2`}>
      <RomNotice status={status} instrumentId={instrumentId} />
      <ModulePanel bare fill width={WIDTH} height={HEIGHT} title="DMX">
        <RealDefs />
        <RealSurface width={WIDTH} height={HEIGHT} rx={5} material="paint" color="#17191a" />

        {/* The open top: the trimmer of each voice card */}
        <text x={34} y={32} fontSize={13} fontWeight={500} fill={PRINT}>Tune</text>
        {COLUMNS.map((c, i) => {
          const knob = cell(`${c.key}_tune`);
          return (
            <g key={c.key}>
              <EurorackKnob
                cx={columnX(i)} cy={24} radius={11} look={TRIMMER} label={PARAMS[knob.index].name} paramKey={`oberheimDmx.${c.key}_tune`}
                value={knob.value / 100} defaultValue={0.5} onChange={(turn) => set(knob.index, turn * 100)} formatValue={(turn) => String(Math.round(turn * 100))}
              />
              <PanelLabel x={columnX(i)} y={54} text={`Card ${i + 1}`} inverse />
            </g>
          );
        })}

        <RealSurface x={10} y={64} width={30} height={472} material="wood" rx={3} />
        <RealSurface x={WIDTH - 40} y={64} width={30} height={472} material="wood" rx={3} />
        <RealSurface x={40} y={64} width={WIDTH - 80} height={472} material="paint" color={CASE} rx={2} />
        <g aria-hidden="true" style={{ pointerEvents: 'none' }}>
          {Array.from({ length: 35 }, (_, i) => <rect key={i} x={42} y={78 + 13 * i} width={WIDTH - 84} height={1} fill={RULE} opacity={0.38} />)}
        </g>

        {COLUMNS.map((c, i) => (
          <g key={c.key} data-column={c.key}>
            <PanelLabel x={columnX(i)} y={118} text={['Bass', 'Snare', 'Hi-Hat', 'Toms', 'Toms', 'Cymbal', 'Perc 1', 'Perc 2'][i]} inverse />
            <Fader {...cell(`${c.key}_volume`)} x={columnX(i)} />
            {c.sounds.map((sound, v) => (
              <g key={sound}>
                <Held {...held(`${c.key}_${v + 1}`)} x={columnX(i)} y={330 + 66 * v} width={44} height={36} color={KEY_COLOR} />
                <PanelLabel x={columnX(i)} y={382 + 66 * v} text={SHORT[sound] ?? sound} inverse />
              </g>
            ))}
          </g>
        ))}
        <PanelLabel x={columnX(8)} y={118} text="Metronome" inverse />
        <Fader {...cell('metronome_volume')} x={columnX(8)} />
        <PanelLabel x={MASTER_X} y={118} text="Volume" inverse />
        <Fader {...cell('master_volume')} x={MASTER_X} />

        <text x={732} y={108} fontSize={24} fontWeight={500} fill={PRINT}>DMX</text>
        <text x={908} y={108} fontSize={11} textAnchor="end" fill={PRINT}>Drum machine</text>
        <RealGlass x={732} y={122} width={176} height={36} tint="#1a0504">
          <g data-dmx-display role="img" aria-label={`Display: ${status.display}`} className="font-mono" style={{ pointerEvents: 'none' }}>
            {Array.from({ length: 16 }, (_, i) => (
              <text key={i} x={742 + i * 10.4} y={146} fontSize={16} textAnchor="middle" fill={GLOW}>{status.display[i] ?? ''}</text>
            ))}
          </g>
        </RealGlass>
        {KEYPAD.map((row, r) => row.map((key, c) => (
          <Held key={key} {...held(key)} x={774 + c * 46} y={178 + r * 46} width={38} height={36} color={KEY_COLOR}>
            <text x={774 + c * 46} y={202 + r * 46} fontSize={16} textAnchor="middle" fill="#1b1c1b" style={{ pointerEvents: 'none' }}>{KEY_PRINT[key] ?? key.slice(4)}</text>
          </Held>
        )))}

        {EDIT_KEYS.map(({ key, print, x, y, color = KEY_COLOR }) => (
          <g key={key}>
            <Held {...held(key)} x={x} y={y} width={38} height={34} color={color} />
            <PanelLabel x={x} y={y + 49} text={print} inverse />
          </g>
        ))}
        <Held {...held('play')} x={652} y={428} width={62} height={48} color="#f1f1ec" />
        <PanelLabel x={652} y={491} text="Play/Stop" inverse />

        {/* What sits on the back of the unit */}
        <RealSurface x={10} y={546} width={WIDTH - 20} height={106} material="paint" color="#34373a" rx={3} />
        <text x={24} y={564} fontSize={11} fill={PRINT}>Back of the unit</text>
        {BACK_ROCKERS.map(([key, print], i) => (
          <g key={key}><Rocker {...cell(key)} x={backX(i)} y={BACK_Y - 12} /><PanelLabel x={backX(i)} y={BACK_Y + 38} text={print} inverse /></g>
        ))}
        <Jack
          cx={backX(4)} cy={BACK_Y + 5} label="Clock In" patched={clock > 0} detail={PARAMS[at('clock_in')].choices?.[clock]}
          onClick={() => set(at('clock_in'), (clock + 1) % 4)}
        />
        <PanelLabel x={backX(4)} y={BACK_Y + 38} text={CLOCK_PRINT[clock]} inverse />
        <Jack cx={backX(5)} cy={BACK_Y + 5} label="Sync In Plug" patched={sync} detail={sync ? 'On' : 'Off'} onClick={() => set(at('sync_in'), sync ? 0 : 1)} />
        <PanelLabel x={backX(5)} y={BACK_Y + 38} text={'Sync In\nPlug'} inverse />
        {BACK_CONTACTS.map(([key, print], i) => (
          <g key={key}>
            <Held {...held(key)} x={backX(6 + i)} y={BACK_Y - 5} width={24} height={20} color="#8f9296" />
            <PanelLabel x={backX(6 + i)} y={BACK_Y + 38} text={print} inverse />
          </g>
        ))}
        {[[18, 554], [WIDTH - 18, 554], [18, HEIGHT - 18], [WIDTH - 18, HEIGHT - 18]].map(([cx, cy]) => <RealScrew key={`${cx} ${cy}`} cx={cx} cy={cy} r={3} cross />)}
      </ModulePanel>
    </div>
  );
};
