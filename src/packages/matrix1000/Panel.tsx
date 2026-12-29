/**
 * Panel.tsx - drawn front panel for the Matrix-1000. The real unit is a rack with a number pad and no knob for any part of
 * a sound: its patches are edited from a computer. So this is an own drawing, a programmer for the unit, with every
 * parameter the emulation has (panelLayout.ts): knobs, stepped selectors with display windows, lamp buttons, rockers and
 * the ten routes of the matrix. No brand marks and no copy of a maker's artwork. Not affiliated with Oberheim.
 */
import React, { useCallback, useMemo } from 'react';
import type { PackageConfig, PackagePanelProps } from '@engine/registry/SynthDescriptor';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { CurveCanvas } from '@components/instruments/curves/CurveCanvas';
import { EurorackKnob } from '@components/instruments/hardware/eurorack/EurorackKnob';
import { MODULE_PANEL_HOST, ModulePanel, PanelLabel, PushButton } from '@components/instruments/hardware/eurorack/ModulePanel';
import { RealDefs, RealGlass, RealLamp, RealRocker, RealScrew, RealSurface, realKnob } from '@components/instruments/hardware/realParts';
import { PLOT_SECTIONS, matrixPlots } from './curves';
import { MATRIX_SECTION, PARAMS, at, printValue } from './machine';
import { BUS_CELLS, BUS_WIDTH, LINE_HEIGHT, ROWS, TITLE_HEIGHT, blockWidth, cellWidth, type Cell } from './panelLayout';
import { useMatrixValues, useMatrixVoices } from './useMatrix';

const WIDTH = 1200;
const EDGE = 16;
const INNER = WIDTH - 2 * EDGE;
const TOP = 148;
const ROW_HEIGHT = TITLE_HEIGHT + 2 * LINE_HEIGHT + 8;
const HEIGHT = TOP + (ROWS.length + 1) * ROW_HEIGHT + 26;
const PRINT = '#e8e6df';
const LINE = '#3f7fb5';
const GLOW = '#7fd4ff';
const LAMP = '#ff5a3c';
const KNOB = realKnob({ cap: '#4a4d54' });
const VOICES = [0, 1, 2, 3, 4, 5];
const noMarkerValue = () => 0;

/** A long name on two lines: after "Oscillator 1", "Envelope 2", "LFO 1", else at the space nearest its middle */
function twoLines(name: string): string[] {
  if (name.length <= 13) return [name];
  const head = /^(?:Oscillator|Envelope|LFO) \d(?= )/.exec(name)?.[0].length;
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
      cx={x} cy={y} radius={radius} look={KNOB} label={p.name} paramKey={`matrix1000.${key}`}
      value={(value - p.min) / span} defaultValue={(p.def - p.min) / span} steps={p.continuous ? undefined : span}
      onChange={(turn) => set(index, stored(turn))} formatValue={(turn) => printValue(p, stored(turn))}
    />
  );
};

const Window: React.FC<{ x: number; y: number; width: number; text: string }> = ({ x, y, width, text }) => {
  const lines = twoLines(text);
  return (
    <RealGlass x={x - width / 2} y={y} width={width} height={30} tint="#07141c">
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

export const Matrix1000Panel: React.FC<PackagePanelProps> = ({ instrumentId }) => {
  const stored = useInstrumentStore((s) => s.instruments.find((i) => i.id === instrumentId)?.matrix1000);
  const write = useCallback((matrix1000: PackageConfig) => {
    if (instrumentId !== undefined) useInstrumentStore.getState().updateInstrumentRealtime(instrumentId, { matrix1000 });
  }, [instrumentId]);
  const { values, set } = useMatrixValues(stored, write);
  const voices = useMatrixVoices(instrumentId);
  const plots = useMemo(() => { const now = values; return matrixPlots((key) => now[at(key)], [GLOW, '#f0a04b']); }, [values]);
  const view = (cell: Cell, x: number, y: number) => <CellView key={cell.key} cell={cell} x={x} y={y} value={values[cell.index]} set={set} />;

  return (
    <div className={`${MODULE_PANEL_HOST} w-full p-2`}>
      <ModulePanel bare fill width={WIDTH} height={HEIGHT} title="Matrix-1000">
        <RealDefs />
        <RealSurface width={WIDTH} height={HEIGHT} rx={5} material="paint" color="#1f2227" />
        {[[9, 9], [WIDTH - 9, 9], [9, HEIGHT - 9], [WIDTH - 9, HEIGHT - 9]].map(([cx, cy]) => <RealScrew key={`${cx} ${cy}`} cx={cx} cy={cy} r={4} cross />)}
        <text x={EDGE + 6} y={30} fontSize={20} fontWeight={500} fill={PRINT}>Matrix-1000</text>
        <text x={EDGE + 134} y={30} fontSize={11} fill={PRINT} opacity={0.75}>Patch programmer, six voices</text>
        <text x={WIDTH - EDGE - 142} y={30} fontSize={11} textAnchor="end" fill={PRINT}>Voices</text>
        {VOICES.map((v) => <RealLamp key={v} cx={WIDTH - EDGE - 126 + v * 22} cy={26} r={4} color={LAMP} lit={((voices >> v) & 1) === 1} />)}
        <RealGlass x={EDGE} y={42} width={INNER} height={94} tint="#07141c">
          <foreignObject x={EDGE + 6} y={46} width={INNER - 12} height={86}>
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
            const width = blockWidth(b), x = left, y = TOP + r * ROW_HEIGHT;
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

        <g data-block={MATRIX_SECTION}>
          <Title x={EDGE + 2} y={TOP + ROWS.length * ROW_HEIGHT} width={INNER - 4} text={MATRIX_SECTION} />
          {BUS_CELLS.map(([source, amount, dest], i) => {
            const x = EDGE + (INNER / 5) * (i % 5 + 0.5), y = TOP + ROWS.length * ROW_HEIGHT + TITLE_HEIGHT + 6 + Math.floor(i / 5) * (LINE_HEIGHT + 4);
            const side = BUS_WIDTH / 4;
            const near = { y: y + 46, set, radius: 10 };
            return (
              <g key={source.key}>
                <Window x={x - side} y={y} width={2 * side - 8} text={printValue(PARAMS[source.index], values[source.index])} />
                <Window x={x + side} y={y} width={2 * side - 8} text={printValue(PARAMS[dest.index], values[dest.index])} />
                <text x={x} y={y + 74} fontSize={11} textAnchor="middle" fill={GLOW} style={{ pointerEvents: 'none' }}>{printValue(PARAMS[amount.index], values[amount.index])}</text>
                <Knob cell={source} x={x - side} value={values[source.index]} {...near} />
                <Knob cell={amount} x={x} value={values[amount.index]} {...near} y={y + 48} radius={12} />
                <Knob cell={dest} x={x + side} value={values[dest.index]} {...near} />
                <PanelLabel x={x - side} y={y + 73} text={`${i + 1} ${source.print}`} inverse />
                <PanelLabel x={x + side} y={y + 73} text={dest.print} inverse />
              </g>
            );
          })}
        </g>
      </ModulePanel>
    </div>
  );
};
