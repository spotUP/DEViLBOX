/**
 * Panel.tsx - drawn front panel for the firmware-free DX7. The real unit has one data slider and 32 membrane buttons that
 * call up one parameter at a time. So this is an own drawing, a programmer for the unit, with every parameter of a voice
 * and of the function mode at once (panelLayout.ts): knobs, stepped selectors with display windows, lamp buttons and
 * rockers, six operator blocks, and a display with the voice name, the algorithm number and the plots. No brand marks and no copy
 * of a maker's artwork. Not affiliated with Yamaha.
 */
import React, { useCallback, useMemo } from 'react';
import type { PackageConfig, PackagePanelProps } from '@engine/registry/SynthDescriptor';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { CurveCanvas } from '@components/instruments/curves/CurveCanvas';
import { EurorackKnob } from '@components/instruments/hardware/eurorack/EurorackKnob';
import { MODULE_PANEL_HOST, ModulePanel, PanelLabel, PushButton } from '@components/instruments/hardware/eurorack/ModulePanel';
import { RealDefs, RealGlass, RealLamp, RealRocker, RealScrew, RealSurface, realKnob } from '@components/instruments/hardware/realParts';
import { PLOT_SECTIONS, dx7Plots } from './curves';
import { OPERATORS, PARAMS, at, printValue, stateToName } from './machine';
import { LINE_HEIGHT, ROWS, TITLE_HEIGHT, blockWidth, cellWidth, rowHeight, type Cell } from './panelLayout';
import { useDx7Values } from './useDx7';

const WIDTH = 1200;
const EDGE = 16;
const INNER = WIDTH - 2 * EDGE;
const TOP = 148;
const ROW_TOPS = ROWS.reduce<number[]>((tops, blocks) => [...tops, tops[tops.length - 1] + rowHeight(blocks)], [TOP]);
const HEIGHT = ROW_TOPS[ROWS.length] + 26;
const PRINT = '#e8e6df';
const LINE = '#2f9a8c';
const GLOW = '#8ff0c8';
const LAMP = '#ff5a3c';
const KNOB = realKnob({ cap: '#3d4248' });
const DISPLAY = 190;
const noMarkerValue = () => 0;

/** A long name on two lines: after "Oscillator 1", "Envelope 2", "LFO 1", else at the space nearest its middle */
function twoLines(name: string): string[] {
  if (name.length <= 13) return [name];
  const head = /^(?:Operator) \d(?= )/.exec(name)?.[0].length;
  const spaces = [...name].flatMap((c, i) => (c === ' ' ? [i] : []));
  const cut = head ?? spaces.sort((a, b) => Math.abs(a - name.length / 2) - Math.abs(b - name.length / 2))[0];
  return cut === undefined ? [name] : [name.slice(0, cut), name.slice(cut + 1)];
}

interface CellProps { cell: Cell; x: number; y: number; value: number; set: (index: number, value: number) => void }

const Knob: React.FC<CellProps & { radius: number }> = ({ cell: { index, key }, x, y, value, set, radius }) => {
  const p = PARAMS[index];
  const span = p.max - p.min;
  const stored = (turn: number): number => (p.continuous ? p.min + turn * span : Math.round(p.min + turn * span));
  return (
    <EurorackKnob
      cx={x} cy={y} radius={radius} look={KNOB} label={p.name} paramKey={`retroDx7.${key}`}
      value={(value - p.min) / span} defaultValue={(p.def - p.min) / span} steps={p.continuous ? undefined : span}
      onChange={(turn) => set(index, stored(turn))} formatValue={(turn) => printValue(p, stored(turn))}
    />
  );
};

const Window: React.FC<{ x: number; y: number; width: number; text: string }> = ({ x, y, width, text }) => {
  const lines = twoLines(text);
  return (
    <RealGlass x={x - width / 2} y={y} width={width} height={30} tint="#06140f">
      <text x={x} y={y + (lines.length > 1 ? 12.5 : 19)} fontSize={11} textAnchor="middle" fill={GLOW} style={{ pointerEvents: 'none' }}>
        {lines.map((line, i) => <tspan key={line} x={x} dy={i * 12}>{line}</tspan>)}
      </text>
    </RealGlass>
  );
};

/** One control; `x`, `y`: the middle of its top edge */
const CellView: React.FC<CellProps> = ({ cell, x, y, value, set }) => {
  const p = PARAMS[cell.index];
  const { choices = [] } = p;
  const put = (v: number) => set(cell.index, v);
  if (cell.kind === 'knob') {
    return <g><Knob cell={cell} x={x} y={y + 24} value={value} set={set} radius={14} /><PanelLabel x={x} y={y + 56} text={cell.print} inverse /></g>;
  }
  if (cell.kind === 'window') {
    return (
      <g>
        <Window x={x} y={y} width={90} text={printValue(p, value)} />
        <Knob cell={cell} x={x} y={y + 47} value={value} set={set} radius={10} />
        <PanelLabel x={x} y={y + 74} text={cell.print} inverse />
      </g>
    );
  }
  if (cell.kind === 'switch') {
    const flip = () => put(value > 0.5 ? 0 : 1);
    return (
      <g>
        <g
          transform={`translate(${x} ${y + 24})`} role="button" tabIndex={0} aria-label={p.name} aria-pressed={value > 0.5} onClick={flip}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); flip(); } }}
          className="group text-accent-primary focus:outline-none" style={{ cursor: 'pointer' }}
        >
          <title>{`${p.name}: ${printValue(p, value)}`}</title>
          <rect x={-15} y={-21} width={30} height={42} rx={4} fill="none" stroke="currentColor" strokeWidth={2} className="opacity-0 group-focus-visible:opacity-100" />
          <RealRocker x={-12} y={-18} width={24} height={36} on={value > 0.5} color="#c9ccd2" />
        </g>
        <PanelLabel x={x} y={y + 60} text={cell.print} inverse />
      </g>
    );
  }
  const left = x - cellWidth(cell) / 2;
  const next = () => put(value >= p.max ? p.min : value + 1);
  return (
    <g>
      <PushButton cx={left + 13} cy={y + 26} label={p.name} detail={`${p.name}: ${printValue(p, value)}`} onClick={next} />
      {choices.map((name, i) => (
        // A lamp's name chooses it at once; the button and the keyboard step through them
        <g key={name} data-choice={`${cell.key}:${i}`} onClick={() => put(i)} style={{ cursor: 'pointer' }}>
          <rect x={left + 25} y={y + i * 14} width={cellWidth(cell) - 26} height={14} fill="transparent" />
          <RealLamp cx={left + 31} cy={y + 7 + i * 14} r={3} color={LAMP} lit={value === i} />
          <text x={left + 38} y={y + 11 + i * 14} fontSize={11} fill={PRINT}>{name}</text>
        </g>
      ))}
      <PanelLabel x={x} y={y + 70} text={cell.print} inverse />
    </g>
  );
};

const Title: React.FC<{ x: number; y: number; width: number; text: string }> = ({ x, y, width, text }) => (
  <g aria-hidden="true" style={{ pointerEvents: 'none' }}>
    <rect x={x} y={y + 17} width={width} height={1.5} fill={LINE} />
    <text x={x + 2} y={y + 12} fontSize={13} fontWeight={500} fill={PRINT}>{text}</text>
  </g>
);

export const RetroDX7Panel: React.FC<PackagePanelProps> = ({ instrumentId }) => {
  const stored = useInstrumentStore((s) => s.instruments.find((i) => i.id === instrumentId)?.retroDx7);
  const write = useCallback((retroDx7: PackageConfig) => {
    if (instrumentId !== undefined) useInstrumentStore.getState().updateInstrumentRealtime(instrumentId, { retroDx7 });
  }, [instrumentId]);
  const { values, state, set } = useDx7Values(stored, write);
  const plots = useMemo(() => { const now = values; return dx7Plots((key) => now[at(key)], [GLOW]); }, [values]);
  const view = (cell: Cell, x: number, y: number) => <CellView key={cell.key} cell={cell} x={x} y={y} value={values[cell.index]} set={set} />;
  const algorithm = values[at('algorithm')];

  return (
    <div className={`${MODULE_PANEL_HOST} w-full p-2`}>
      <ModulePanel bare fill width={WIDTH} height={HEIGHT} title="DX7 without ROM">
        <RealDefs />
        <RealSurface width={WIDTH} height={HEIGHT} rx={5} material="paint" color="#2a2420" />
        {[[9, 9], [WIDTH - 9, 9], [9, HEIGHT - 9], [WIDTH - 9, HEIGHT - 9]].map(([cx, cy]) => <RealScrew key={`${cx} ${cy}`} cx={cx} cy={cy} r={4} cross />)}
        <text x={EDGE + 6} y={30} fontSize={20} fontWeight={500} fill={PRINT}>DX7 without ROM</text>
        <text x={EDGE + 178} y={30} fontSize={11} fill={PRINT} opacity={0.75}>Voice programmer, six operators, sixteen voices</text>
        <RealGlass x={EDGE} y={42} width={DISPLAY} height={94} tint="#06140f">
          <text x={EDGE + 10} y={62} fontSize={15} fontFamily="monospace" fill={GLOW} data-voice-name>{stateToName(state) || 'INIT VOICE'}</text>
          <text x={EDGE + 10} y={88} fontSize={11} fill={GLOW}>{`Algorithm ${algorithm}`}</text>
          <text x={EDGE + 10} y={106} fontSize={11} fill={GLOW}>{`Feedback ${values[at('feedback')]}`}</text>
          <text x={EDGE + 10} y={124} fontSize={11} fill={GLOW}>{`Operators on: ${OPERATORS.filter((o) => values[at(`op${o}_on`)] > 0.5).join(' ') || 'none'}`}</text>
        </RealGlass>
        <RealGlass x={EDGE + DISPLAY + 8} y={42} width={INNER - DISPLAY - 8} height={94} tint="#06140f">
          <foreignObject x={EDGE + DISPLAY + 14} y={46} width={INNER - DISPLAY - 20} height={86}>
            <div className="grid grid-flow-col auto-cols-fr gap-2 h-full">
              {PLOT_SECTIONS.map((section) => (
                <CurveCanvas key={section} curve={plots[section].curve} series={plots[section].series} accent={GLOW} get={noMarkerValue} fill darkScreen />
              ))}
            </div>
          </foreignObject>
        </RealGlass>

        {ROWS.map((blocks, r) => {
          const gap = (INNER - blocks.reduce((w, b) => w + blockWidth(b), 0)) / blocks.length;
          let left = EDGE + gap / 2;
          return blocks.map((b) => {
            const width = blockWidth(b), x = left, y = ROW_TOPS[r];
            left += width + gap;
            return (
              <g key={b.title} data-block={b.title}>
                <Title x={x - 2} y={y} width={width + 4} text={b.title} />
                {b.lines.map((line, l) => {
                  let at0 = x;
                  return line.map((cell) => {
                    const middle = at0 + cellWidth(cell) / 2;
                    at0 += cellWidth(cell);
                    return view(cell, middle, y + TITLE_HEIGHT + 6 + l * LINE_HEIGHT);
                  });
                })}
              </g>
            );
          });
        })}
      </ModulePanel>
    </div>
  );
};
