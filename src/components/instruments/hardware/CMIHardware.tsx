/**
 * CMIHardware.tsx: the Fairlight CMI panel wired to the instrument. All state and every wave operation come from
 * useCMIPanel and cmiWaveMemory; this file only turns monitor commands, pen drags and faders into their calls.
 */
import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useCMIPanel, WAVE_NAMES } from '@engine/cmi/useCMIPanel';
import {
  CMI_LOOP_START_PARAM, CMI_SEGMENT_BYTES, cmiMerge, cmiSegment, cmiSegmentCommand, cmiSegmentCount, cmiShape, cmiWithSegment,
  type CmiSegmentCommand, type CmiSegmentShape,
} from '@engine/cmi/cmiWaveMemory';
import { CMIPanelFace, CMI_LAYOUTS, CMI_MONITOR_HEIGHT, type CmiLayout, type CmiFaderSpec, type CmiPenPhase, type CmiVoiceLamp } from './cmi/CMIPanelFace';
import { CMI_PAGES, type CmiDrag, type CmiMonitorState, type CmiPage } from './cmi/cmiMonitorPages';

interface CMIHardwareProps {
  parameters: Record<string, number>;
  onParamChange: (key: string, value: number) => void;
  onTextParamChange?: (key: string, value: string) => void;
  instrumentId?: number;
}

const ENVELOPE_MODES = ['Gate', 'Trigger', 'Loop'] as const;
const SHAPES: readonly string[] = ['TRIANGLE', 'SAWTOOTH', 'SQUARE'];
const SEGMENT_COMMANDS: readonly string[] = ['GAIN', 'INVERT', 'REVERSE', 'ZERO', 'NOISE'];
const padding = (el: Element): number => { const css = getComputedStyle(el); return (parseFloat(css.paddingTop) || 0) + (parseFloat(css.paddingBottom) || 0); };
/** Editor width in CSS pixels from which the monitor and the controls stand side by side; narrower, they are stacked. */
export const CMI_TWO_COLUMNS_FROM = 700;
/**
 * Two columns: the monitor left, everything else right, the whole panel inside the visible height of the editor.
 * Of the two control arrangements the one that shows the monitor larger is taken. Below CMI_TWO_COLUMNS_FROM the two
 * are stacked and only the monitor has to fit the height. The layout depends on the room alone, so no click can move a part.
 * `height` 0 = no editor room known, the width alone decides.
 */
export const cmiPanelFit = (width: number, height: number): { scale: number; width: number; layout: CmiLayout } => {
  if (!(width > 0)) return { scale: 1, width: CMI_LAYOUTS.stacked.width, layout: 'stacked' };
  const fit = (layout: CmiLayout): { scale: number; width: number; layout: CmiLayout } => {
    const two = layout !== 'stacked';
    const fromHeight = height > 0 ? height / (two ? CMI_LAYOUTS[layout].height : CMI_MONITOR_HEIGHT) : Infinity;
    // a low room does not shrink two columns below 0.6: from there the panel scrolls
    const scale = Math.max(0.3, Math.min(width / CMI_LAYOUTS[layout].width, two ? Math.max(0.6, fromHeight) : fromHeight));
    return { scale, width: Math.max(CMI_LAYOUTS[layout].width, width / scale), layout };
  };
  if (width < CMI_TWO_COLUMNS_FROM) return fit('stacked');
  const tall = fit('tall'), wide = fit('wide');
  return wide.scale > tall.scale ? wide : tall;
};

export const CMIHardware: React.FC<CMIHardwareProps> = ({ parameters, onParamChange, onTextParamChange, instrumentId }) => {
  const panel = useCMIPanel({ externalParams: parameters, externalOnChange: onParamChange, externalOnTextChange: onTextParamChange, instrumentId });

  const hostRef = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    // The scrolling area of the editor. shortcut: what stands above the panel in it is not subtracted, upgrade when an editor puts something there
    const scroller = host.closest<HTMLElement>('[data-panel-room], [data-hardware-popout], .synth-editor-content');
    const measure = (): void => {
      const width = host.clientWidth, height = scroller ? Math.max(0, scroller.clientHeight - padding(scroller)) : 0;
      setRoom((was) => (was.width === width && was.height === height ? was : { width, height }));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(host);
    if (scroller) observer.observe(scroller);
    return () => observer.disconnect();
  }, []);
  const fit = cmiPanelFit(room.width, room.height);

  const [page, setPage] = useState<CmiPage>('5');
  const [segmentChoice, setSegment] = useState(1);
  const [display, setDisplay] = useState<CmiMonitorState['display']>({ format: 'A', from: 1, to: 32, step: 1 });
  const [message, setMessage] = useState('READY');
  /** The segment under the pen while it draws; stored with the song when the pen lifts. */
  const [draft, setDraft] = useState<Float32Array | null>(null);
  const draftRef = useRef<{ data: Float32Array; last: number } | null>(null);
  const [pen, setPen] = useState<CmiMonitorState['pen']>(null);

  const segments = cmiSegmentCount(panel.waveMemory);
  const segment = Math.min(segments, segmentChoice);
  const memory = useMemo(() => (draft ? cmiWithSegment(panel.waveMemory, segment, draft) : panel.waveMemory), [panel.waveMemory, segment, draft]);
  const loopMax = Math.max(1, panel.waveMemory.length - 1);

  const values: Record<string, number> = {
    volume: panel.volume, filter_cutoff: panel.cutoff, filter_track: panel.filterTrack,
    attack_time: panel.attackTime, release_time: panel.releaseTime, envelope_rate: panel.envRate,
  };
  const faders: CmiFaderSpec[] = [
    ['volume', 'Level'], ['filter_cutoff', 'Filter'], ['filter_track', 'Key Track'],
    ['attack_time', 'Attack'], ['release_time', 'Release'], ['envelope_rate', 'Envelope Rate'],
  ].map(([key, label]) => ({ key, label, value: Math.round(values[key]), max: 255, readout: String(Math.round(values[key])) }));
  const faderKey = faders.map((f) => f.value).join(',');

  const monitor = useMemo<Omit<CmiMonitorState, 'entry'>>(() => ({
    page, waveNames: WAVE_NAMES, wave: panel.waveBank, memory, harmonics: panel.harmonics,
    params: [
      ...faders.map((f) => ({ key: f.key, title: f.label, value: f.value, max: f.max, readout: f.readout })),
      { key: CMI_LOOP_START_PARAM, title: 'Loop Start', value: Math.min(loopMax, panel.loopStart), max: loopMax, readout: String(panel.loopStart) },
    ],
    modes: ENVELOPE_MODES, mode: Math.round(panel.envMode), envelope: panel.envelopeCurve,
    segment, pen, display,
    library: { category: panel.libraryCategories[panel.libraryCategoryIndex] ?? '', sample: panel.librarySamples[panel.librarySampleIndex]?.name ?? '' },
    sampleName: panel.sampleName, message,
    // faderKey stands for the fader values
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [page, panel.waveBank, memory, panel.harmonics, faderKey, loopMax, panel.loopStart, panel.envMode, panel.envelopeCurve, segment, pen, display,
    panel.libraryCategories, panel.libraryCategoryIndex, panel.librarySamples, panel.librarySampleIndex, panel.sampleName, message]);

  const voices = useMemo<CmiVoiceLamp[]>(
    () => Array.from({ length: 16 }, (_, i) => (!panel.voiceStatus[i * 4] ? 'off' : panel.voiceStatus[i * 4 + 3] ? 'releasing' : 'on')),
    [panel.voiceStatus],
  );

  const storeSegment = (at: number, data: Float32Array): void =>
    panel.storeWaveMemory(cmiWithSegment(panel.waveMemory, at, data), 'Drawn', panel.loopStart);
  const selectWave = (bank: number): void => panel.selectWavePreset(((bank % WAVE_NAMES.length) + WAVE_NAMES.length) % WAVE_NAMES.length);

  /** One command of the monitor: typed, or a reverse-video word touched with the pen. Returns the answer line. */
  const answer = (text: string): string => {
    const [word = '', ...rest] = text.trim().toUpperCase().split(/[\s,]+/);
    const numbers = rest.map(Number).filter((n) => Number.isFinite(n));
    const n = numbers[0];
    const pageId = /^P(.)$/.exec(word)?.[1] ?? (word === 'P' ? rest[0] : undefined);
    if (pageId !== undefined) {
      const next = CMI_PAGES.find((p) => p.id === pageId);
      if (!next) return `NO PAGE ${pageId}`;
      setPage(next.id);
      return `PAGE ${next.id}`;
    }
    if (word === 'WAVE' && n !== undefined) {
      if (n < 0 || n >= WAVE_NAMES.length) return `WAVE 0 TO ${WAVE_NAMES.length - 1}`;
      selectWave(Math.round(n));
    } else if (word === 'NEXT') selectWave(panel.waveBank + 1);
    else if (word === 'PREVIOUS') selectWave(panel.waveBank - 1);
    else if (word === 'MODE' && n !== undefined && n >= 0 && n < ENVELOPE_MODES.length) panel.handleParamChange('env_mode', Math.round(n));
    else if (word === 'SEGMENT' && n !== undefined) setSegment(Math.max(1, Math.min(segments, Math.round(n))));
    else if (SHAPES.includes(word)) storeSegment(segment, cmiShape(word.toLowerCase() as CmiSegmentShape, n ?? 50));
    else if (SEGMENT_COMMANDS.includes(word)) storeSegment(segment, cmiSegmentCommand(cmiSegment(panel.waveMemory, segment), word as CmiSegmentCommand, n ?? 100));
    else if (word === 'MERGE') {
      const from = Math.round(n ?? 1), to = Math.round(numbers[1] ?? segments);
      if (from < 1 || to > segments || to - from < 2) return 'MERGE NEEDS 3 SEGMENTS OR MORE';
      panel.storeWaveMemory(cmiMerge(panel.waveMemory, from, to), 'Drawn', panel.loopStart);
    } else if (word === 'FORMAT' && (rest[0] === 'A' || rest[0] === 'B')) setDisplay((d) => ({ ...d, format: rest[0] as 'A' | 'B' }));
    else if ((word === 'FROM' || word === 'TO' || word === 'STEP') && n !== undefined) {
      const value = Math.max(1, Math.min(word === 'STEP' ? 16 : segments, Math.round(n)));
      setDisplay((d) => ({ ...d, [word.toLowerCase()]: value }));
    } else if (word === 'CATEGORY') {
      if (!panel.libraryCategories.length) return 'NO LIBRARY';
      panel.setLibraryCategoryIndex((panel.libraryCategoryIndex + 1) % panel.libraryCategories.length);
    } else if (word === 'LIBRARY' && rest[0] === 'NEXT') panel.nextLibrarySample();
    else if (word === 'LIBRARY' && rest[0] === 'PREVIOUS') panel.prevLibrarySample();
    else if (word === 'PREVIEW') panel.previewLibrarySample();
    else return `UNKNOWN COMMAND ${word}`.slice(0, 40);
    return 'OK';
  };

  const onPenDrag = (drag: CmiDrag, fx: number, fy: number, phase: CmiPenPhase): void => {
    const x = Math.max(0, Math.min(1, fx)), y = Math.max(0, Math.min(1, fy));
    if (drag === 'harmonics') {
      if (phase === 'start') panel.startHarmonicDrag(x, y);
      else if (phase === 'move') panel.updateHarmonicAt(x, y);
      else panel.endHarmonicDrag();
    } else if (drag === 'wave') {
      if (phase === 'start') draftRef.current = { data: cmiSegment(panel.waveMemory, segment).slice(), last: -1 };
      const drawn = draftRef.current;
      if (!drawn) return;
      if (phase !== 'end') {
        // The pen sets every point it passes, so a fast stroke leaves no holes
        const point = Math.min(CMI_SEGMENT_BYTES - 1, Math.floor(x * CMI_SEGMENT_BYTES)), level = 1 - 2 * y;
        const from = drawn.last < 0 ? point : drawn.last, before = drawn.data[from];
        for (let i = Math.min(from, point); i <= Math.max(from, point); i++) {
          drawn.data[i] = from === point || drawn.last < 0 ? level : before + ((level - before) * (i - from)) / (point - from);
        }
        drawn.last = point;
        setDraft(drawn.data.slice());
        setPen({ point: point + 1, level: Math.round(level * 127) });
      } else {
        storeSegment(segment, drawn.data);
        draftRef.current = null;
        setDraft(null);
      }
    } else if (drag === 'segment') setSegment(Math.min(segments, 1 + Math.floor(x * segments)));
    else if (phase !== 'end') {
      const key = drag.slice('param:'.length);
      panel.handleParamChange(key, Math.round(x * (key === CMI_LOOP_START_PARAM ? loopMax : 255)));
    }
  };

  return (
    // Across both columns of the editor content (.synth-editor-content): inside one column the panel was half as wide,
    // and a panel higher than the column was cut, its lower part going to the second column.
    // The panel's own two columns are a fixed grid (CMIPanel.css), not that flow
    <div ref={hostRef} className="w-full flex justify-center [column-span:all]">
      <CMIPanelFace
        width={fit.width} scale={fit.scale} layout={fit.layout} monitor={monitor} faders={faders} voices={voices}
        sounding={voices.some((lamp) => lamp !== 'off')} signal={panel.readOutput}
        onCommand={(command) => setMessage(answer(command))}
        onPenDrag={onPenDrag}
        onFader={panel.handleParamChange}
        onFile={(file) => { void panel.loadSampleFromFile(file); }}
      />
    </div>
  );
};

export default CMIHardware;
