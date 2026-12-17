/**
 * Fm1AmbHardwareUI.tsx - AMB-1 Ambient Machine on the VIBE front panel (hardware UI alternative to Fm1AmbControls).
 * DSP and pieces: charlesvestal/fm1-amb (MPL-2.0, Charles Vestal). One page per four knobs of each section.
 * Edits the same instrument.fm1amb config as the knob panel; the transport keys share its lit state.
 */
import React, { useEffect, useRef, useState } from 'react';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { DEFAULT_FM1AMB, FM1AMB_SECTIONS } from '@/engine/fm1amb/fm1ambParams';
import { loadFm1AmbWasmData, type Fm1AmbWasmData } from '@/engine/fm1amb/fm1ambWasm';
import { resolveColor } from '@components/ui/controlColor';
import { CurveCanvas } from '../curves/CurveCanvas';
import { fm1ambPlots } from '../curves/fm1ambCurves';
import { useFm1AmbTransport } from '../controls/useFm1AmbTransport';
import { FM1Panel, type FM1Button, type FM1Knob, type FM1Page } from './FM1Panel';

const SECTION_BUTTON: Record<string, FM1Button> = {
  Layers: 'HOME', Motion: 'SEQ', Space: 'FX', Tone: 'EDIT', Setup: 'GLO', Bass: 'ENV', Pulse: 'ARP',
};
const PLOT_HUES = ['cyan', 'amber'] as const;
const noMarkerValue = () => 0;

export const Fm1AmbHardwareUI: React.FC<{ instrumentId?: number }> = ({ instrumentId }) => {
  const config = useInstrumentStore(s => s.instruments.find(i => i.id === instrumentId)?.fm1amb);
  const updateInstrument = useInstrumentStore(s => s.updateInstrument);
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; }, [config]);
  const { playing, frozen, send } = useFm1AmbTransport(instrumentId);

  const [data, setData] = useState<Fm1AmbWasmData | null>(null);
  useEffect(() => {
    let live = true;
    loadFm1AmbWasmData()
      .then(d => { if (live) setData(d); })
      .catch(err => console.error('AMB-1 data failed to load:', err));
    return () => { live = false; };
  }, []);

  if (!data) return null;   // the parameter table comes from the WASM; the panel draws once it is here

  const valueAt = (i: number) => config?.params?.[i] ?? data?.params[i]?.def ?? 0;
  const write = (params: number[]) => {
    if (instrumentId !== undefined) updateInstrument(instrumentId, { fm1amb: { ...DEFAULT_FM1AMB, ...configRef.current, params } });
  };
  const setParam = (index: number, value: number) => {
    if (!data) return;
    const cur = configRef.current?.params ?? [];
    const params = data.params.map((p, i) => cur[i] ?? p.def);
    params[index] = Math.round(value);
    write(params);
  };

  const knob = (index: number | undefined): FM1Knob | null => {
    const def = index === undefined ? undefined : data?.params[index];
    if (index === undefined || !def || !data) return null;
    const value = valueAt(index);
    return {
      label: def.name, value, min: def.min, max: def.max, paramKey: `fm1amb.${index}`,
      text: data.paramText(index, value), onChange: v => setParam(index, v),
    };
  };

  const plots = data ? fm1ambPlots(valueAt, PLOT_HUES.map(hue => resolveColor(`var(--hue-${hue})`))) : {};
  const pages: FM1Page[] = FM1AMB_SECTIONS.flatMap(([start, end, title]) => {
    const plot = plots[title]?.[0];
    const chunks: number[][] = [];
    for (let i = start; i < end; i += 4) chunks.push([0, 1, 2, 3].map(k => i + k).filter(k => k < end));
    return chunks.map((indices, c): FM1Page => ({
      button: SECTION_BUTTON[title] ?? 'HOME',
      name: chunks.length > 1 ? `${title} ${c + 1}` : title,
      knobs: [0, 1, 2, 3].map(k => knob(indices[k])),
      screen: plot && (
        <CurveCanvas curve={plot.curve} series={plot.series} readout={plot.readout}
          accent={plot.series[0]?.color ?? ''} get={noMarkerValue} fill darkScreen />
      ),
    }));
  });

  const pieces = data?.pieces ?? [];
  const params = data?.params.map((p, i) => config?.params?.[i] ?? p.def) ?? [];
  const piece = pieces.findIndex(p => p.params.every((v, i) => v === params[i]));
  const pieceKnob: FM1Knob | null = pieces.length ? {
    label: 'Piece', value: Math.max(0, piece), min: 0, max: pieces.length - 1,
    text: pieces[piece]?.name ?? 'Edited',
    onChange: v => { const p = pieces[Math.round(v)]; if (p) write([...p.params]); },
  } : null;

  return (
    <FM1Panel
      wordmark={['AMB', '-1', 'Ambient Machine']}
      patchName={pieces[piece]?.name ?? 'Edited'}
      pages={pages}
      presets={pieceKnob}
      algorithm={null}
      transport={[
        { name: frozen ? 'Freeze (on)' : 'Freeze', lit: frozen, onDown: () => send('freeze', !frozen) },
        { name: 'Stop the Piece', onDown: () => send('play', false) },
        { name: playing ? 'Play (running)' : 'Play', lit: playing, onDown: () => send('play', true) },
      ]}
      instrumentId={instrumentId}
    />
  );
};

export default Fm1AmbHardwareUI;
