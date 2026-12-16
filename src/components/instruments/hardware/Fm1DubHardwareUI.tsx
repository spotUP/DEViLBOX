/**
 * Fm1DubHardwareUI.tsx - DUB-1 Dub Techno Machine on the FM-1 front panel (hardware UI alternative to Fm1DubControls).
 * Pages and knob assignments follow sbegueria/fm1-dub firmware/src/app/ui.c (GPL-3.0-only); numbers are the
 * parameter indexes of fm1dub-wasm/upstream/amb.h. Edits the same instrument.fm1dub config as the knob panel.
 */
import React, { useEffect, useRef, useState } from 'react';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { DEFAULT_FM1DUB, FM1DUB_VOICES } from '@/engine/fm1dub/fm1dubParams';
import { loadFm1DubWasmData, type Fm1DubWasmData } from '@/engine/fm1dub/fm1dubWasm';
import { FM1Panel, type FM1Button, type FM1Knob, type FM1Page } from './FM1Panel';

/**
 * [button, page name, parameter index of knob 1..4]; null = upstream knob is a firmware-only control.
 * EDIT differs from upstream (chord slot editor): it holds the four layer levels, which the hardware sets
 * with a key gesture this panel does not have.
 */
// eslint-disable-next-line react-refresh/only-export-components
export const FM1DUB_HW_PAGES: [FM1Button, string, (number | null)[]][] = [
  ['HOME', 'Form', [null, 5, 15, 165]],
  ['HOME', 'Song', [159, 160, 161, 162]],
  ['HOME', 'Key', [18, 19, 20, 26]],
  ['ENV', 'Chord', [28, 111, 6, 133]],
  ['ENV', 'Chord Voice', [36, 13, 37, null]],
  ['ENV', 'Chord Filter', [139, 38, 39, 63]],
  ['ENV', 'Chord Frequency Modulation', [52, 53, 54, 37]],
  ['ENV', 'Chord Modulation', [166, 129, 127, 134]],
  ['ENV', 'Chord Glide', [227, 228, 229, 230]],
  ['ARP', 'Pings', [4, 135, null, null]],
  ['ARP', 'Pings Voice', [21, 40, 42, 43]],
  ['ARP', 'Pings Frequency Modulation', [56, 41, 58, 57]],
  ['LFO', 'Bass', [24, 136, 113, 25]],
  ['LFO', 'Bass Voice', [23, 45, 46, 47]],
  ['LFO', 'Bass Frequency Modulation', [60, 61, 62, 44]],
  ['SEQ', 'Drums', [null, 7, 137, null]],
  ['SEQ', 'Kick', [48, 49, 50, 126]],
  ['SEQ', 'Hats', [114, 51, 124, null]],
  ['FX', 'Dub', [8, 9, 11, 10]],
  ['FX', 'Echo', [117, 118, 31, 32]],
  ['SAVE', 'Noise', [107, 138, null, null]],
  ['SAVE', 'Noise Voice', [108, 106, 120, 121]],
  ['SAVE', 'Noise Modulation', [167, 130, 128, 157]],
  ['SAVE', 'Noise Glide', [231, 232, 233, 234]],
  ['SEL', 'Arrangement', [119, null, null, 30]],
  ['GLO', 'Setup', [16, 17, null, null]],
  ['EDIT', 'Layers', [0, 1, 2, 3]],
];

const DJ_FILTER = 226;

export const Fm1DubHardwareUI: React.FC<{ instrumentId?: number }> = ({ instrumentId }) => {
  const config = useInstrumentStore(s => s.instruments.find(i => i.id === instrumentId)?.fm1dub);
  const updateInstrument = useInstrumentStore(s => s.updateInstrument);
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; }, [config]);

  const [data, setData] = useState<Fm1DubWasmData | null>(null);
  useEffect(() => {
    let live = true;
    loadFm1DubWasmData()
      .then(d => { if (live) setData(d); })
      .catch(err => console.error('DUB-1 parameter table failed to load:', err));
    return () => { live = false; };
  }, []);
  // The config does not record which piece it came from, so the name shows only after the knob picked one
  const [piece, setPiece] = useState(-1);

  const write = (updates: Partial<typeof DEFAULT_FM1DUB>) => {
    if (instrumentId !== undefined) updateInstrument(instrumentId, { fm1dub: { ...DEFAULT_FM1DUB, ...configRef.current, ...updates } });
  };

  const knob = (index: number | null): FM1Knob | null => {
    const def = index === null ? undefined : data?.params[index];
    if (!data || !def || index === null) return null;
    const value = config?.params?.[index] ?? def.def;
    return {
      label: def.name, value, min: def.min, max: def.max, defaultValue: def.def,
      text: data.paramText(index, value),
      onChange: v => {
        const cur = configRef.current?.params ?? [];
        const params = data.params.map((p, i) => cur[i] ?? p.def);
        params[index] = Math.round(v);
        write({ params });
      },
      paramKey: `fm1dub.${index}`,
    };
  };

  const pages: FM1Page[] = FM1DUB_HW_PAGES.map(([button, name, indexes]) => ({ button, name, knobs: indexes.map(knob) }));

  const voice = config?.voice ?? DEFAULT_FM1DUB.voice;
  const voiceKnob: FM1Knob = {
    label: 'Layer Voice', value: voice, min: 0, max: FM1DUB_VOICES.length - 1, text: FM1DUB_VOICES[voice] ?? '',
    onChange: v => write({ voice: Math.round(v) }),
  };
  const pieceKnob: FM1Knob | null = data?.pieces.length ? {
    label: 'Piece', value: Math.max(0, piece), min: 0, max: data.pieces.length - 1, text: data.pieces[piece]?.name ?? 'None',
    onChange: v => {
      const i = Math.round(v);
      const p = data.pieces[i];
      if (!p) return;
      setPiece(i);
      write({ params: [...p.params], pool: p.pool });
    },
  } : null;

  return (
    <FM1Panel
      model="DUB-1"
      patchName={`${FM1DUB_VOICES[voice] ?? ''}${piece >= 0 && data ? ` - ${data.pieces[piece]?.name ?? ''}` : ''}`}
      pages={pages}
      // MASTER is an analog volume on the hardware, no engine parameter
      left={[null, knob(DJ_FILTER), pieceKnob, voiceKnob]}
      instrumentId={instrumentId}
    />
  );
};

export default Fm1DubHardwareUI;
