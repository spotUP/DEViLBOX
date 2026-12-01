/**
 * KlysControls - the klystrack instrument editor: glue only.
 *
 *  - The controls are the house declarative layout (constants/synthLayouts/klystrack.ts), rendered by the shared
 *    DOMSynthPanel. klysLayoutValues / applyKlysLayoutChange translate between the layout's record and the native
 *    instrument; every edit goes through klysInstrumentEdit, the one write path (store + engine + undo).
 *  - Below it, the 32-step program in the shared InstrumentTableEditor (klysProgramAdapter), the playing step
 *    marked from the engine's program status, the meaning of the step under the cursor, and the command list.
 *
 * Instrument index = InstrumentConfig.id - 1 (klysInstrumentIndex).
 *
 * Two homes, one editor (klysInstrumentEdit.ts): a SONG instrument is read from the loaded klystrack song; a
 * STANDALONE one (config.klystrack, or any KlysSynth entry no klystrack song has a slot for) from its own config,
 * with no wavetables and no undo buttons (the undo stack belongs to the song). Same layout, tabs, curves and markers.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { InstrumentConfig } from '@/types';
import { useFormatStore } from '@stores/useFormatStore';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { klysInitInstrument } from '@constants/klysPresets';
import { KlysEngine } from '@/engine/klystrack/KlysEngine';
import { KLYS_EMPTY_STEP, KLYS_PREVIEW_INSTRUMENT_INDEX, klysInstrumentIndex } from '@/engine/klystrack/klysInstrumentFields';
import { KLYS_PROGRAM_COMMANDS, describeKlysStep } from '@/engine/klystrack/klysProgramCommands';
import { getDevilboxAudioContext } from '@/utils/audio-context';
import { voiceMarkerFor } from '@/engine/klystrack/klysVoiceStatus';
import { buildKlystrackLayout, type KlysCurveContext } from '@/constants/synthLayouts/klystrack';
import { applyKlysLayoutChange, klysLayoutValues, type KlysLayoutValues } from '@/components/klystrack/klysLayoutAdapter';
import {
  KLYS_PROGRAM_COLUMNS, klysProgramCellChange, klysProgramToRows,
} from '@/components/klystrack/klysProgramAdapter';
import {
  deleteKlysProgramStep, insertKlysProgramStep, redoKlysInstrumentEdit, undoKlysInstrumentEdit,
} from '@/components/klystrack/klysInstrumentEdit';
import { DOMSynthPanel } from './DOMSynthPanel';
import { InstrumentTableEditor } from '@components/instruments/shared/InstrumentTableEditor';
import { SectionLabel } from '@components/instruments/shared/SectionLabel';
import { Button } from '@components/ui/Button';
import { TabStrip } from '@components/ui/TabStrip';
import { CustomSelect } from '@components/common/CustomSelect';
import { Knob } from '@components/controls/Knob';
import { Toggle } from '@components/controls/Toggle';
import { WavetableEditor, type WavetableData } from '@components/instruments/editors/WavetableEditor';
import { editKlysWavetable, klysAllWavetables } from '@/components/klystrack/klysInstrumentEdit';
import type { KlysNativeWavetable } from '@/types/tracker';

type KlysTab = 'main' | 'program' | 'wavetable';
const KLYS_TABS: ReadonlyArray<{ id: KlysTab; label: string }> = [
  { id: 'main', label: 'Main' },
  { id: 'program', label: 'Program and Commands' },
];
const KLYS_SONG_TABS: ReadonlyArray<{ id: KlysTab; label: string }> = [...KLYS_TABS, { id: 'wavetable', label: 'Wavetable' }];

const WAVE_LOOP = 1;
const WAVE_PINGPONG = 2;
/** An empty entry opens as a flat wave this long, so there is something to draw on. */
const EMPTY_WAVE_LENGTH = 32;

/**
 * Song wavetable editor: the shared WavetableEditor (studio layout) on entry `entry` of the song's wavetable, plus
 * its loop points and loop flags. Every edit goes through editKlysWavetable (store + running engine).
 */
const KlysWavetablePanel: React.FC<{ wavetables: KlysNativeWavetable[]; initialEntry: number }> = ({ wavetables, initialEntry }) => {
  const [entry, setEntry] = useState(Math.max(0, Math.min(initialEntry, wavetables.length - 1)));
  const wt = wavetables[entry];
  const entryRef = useRef(entry);
  useEffect(() => { entryRef.current = entry; }, [entry]);
  // shortcut: the shared editor draws 8-bit values, so an edited wave keeps only each sample's high byte; upgrade when WavetableEditor takes a 16-bit target.
  const view = useMemo<WavetableData>(() => {
    const data = wt && wt.data.length ? wt.data.map((v) => (v >> 8) + 128) : new Array<number>(EMPTY_WAVE_LENGTH).fill(128);
    return { id: entry, data, len: data.length, max: 255 };
  }, [entry, wt]);
  const onWave = useCallback((w: WavetableData) => {
    editKlysWavetable(entryRef.current, { data: w.data.map((v) => (Math.round(v) - 128) << 8) });
  }, []);
  const onLoopBegin = useCallback((v: number) => editKlysWavetable(entryRef.current, { loopBegin: Math.round(v) }), []);
  const onLoopEnd = useCallback((v: number) => editKlysWavetable(entryRef.current, { loopEnd: Math.round(v) }), []);
  const flagsRef = useRef(wt?.flags ?? 0);
  useEffect(() => { flagsRef.current = wt?.flags ?? 0; }, [wt?.flags]);
  const setFlag = useCallback((bit: number, on: boolean) => {
    editKlysWavetable(entryRef.current, { flags: on ? flagsRef.current | bit : flagsRef.current & ~bit });
  }, []);
  const options = useMemo(() => wavetables.map((w, i) => ({
    value: String(i),
    label: `${i.toString(16).toUpperCase().padStart(2, '0')} ${w.samples ? `${w.name || 'Unnamed'} (${w.samples} samples)` : 'Empty'}`,
  })), [wavetables]);
  if (!wt) return null;
  return (
    <div className="flex flex-col gap-3 flex-1 min-h-0">
      <div className="flex flex-wrap items-center gap-4">
        <div className="w-72">
          <CustomSelect value={String(entry)} onChange={(v) => setEntry(Number(v))} options={options} />
        </div>
        <Knob label="Loop Begin" value={wt.loopBegin} min={0} max={Math.max(1, wt.samples)} onChange={onLoopBegin} />
        <Knob label="Loop End" value={wt.loopEnd} min={0} max={Math.max(1, wt.samples)} onChange={onLoopEnd} />
        <Toggle label="Loop" value={(wt.flags & WAVE_LOOP) !== 0} onChange={(on) => setFlag(WAVE_LOOP, on)} />
        <Toggle label="Ping-pong" value={(wt.flags & WAVE_PINGPONG) !== 0} onChange={(on) => setFlag(WAVE_PINGPONG, on)} />
        <span className="text-[10px] font-mono text-text-secondary">Base note {wt.baseNote >> 8}</span>
      </div>
      <WavetableEditor key={entry} wavetable={view} onChange={onWave} height={320} initialLayout="studio" />
    </div>
  );
};

const hex4 = (v: number): string => v.toString(16).toUpperCase().padStart(4, '0');

/** The command list of the program: word (argument bits as X), name and argument range. */
const KlysProgramCommandHelp: React.FC = () => (
  <div className="flex flex-col gap-1">
    <SectionLabel color="var(--color-accent-secondary)" label="Program Commands" />
    <div className="grid grid-cols-[repeat(2,max-content)] gap-x-6 gap-y-0.5 text-[10px] font-mono">
      {KLYS_PROGRAM_COMMANDS.map((cmd) => {
        const digits = hex4(cmd.word).split('').map((d, i) => ((cmd.mask >> (12 - 4 * i)) & 0xF) === 0xF ? d : 'X').join('');
        return (
          <div key={cmd.word + ':' + cmd.mask} className="flex gap-2 text-text-secondary">
            <span className="text-accent-primary">{digits}</span>
            <span className="truncate">{cmd.name}</span>
          </div>
        );
      })}
    </div>
  </div>
);

/** The audio context's rate for the curves; the editor can open before audio is initialised, then 48 kHz stands in. */
function audioSampleRate(): number {
  try { return getDevilboxAudioContext().sampleRate; } catch { return 48000; }
}

/** The live voice playing instrument `index`, from the engine's voice status (watched only while a curve subscribes). */
function klysVoiceSource(index: number): NonNullable<KlysCurveContext['voice']> {
  return {
    subscribe: (onVoice) => {
      if (!KlysEngine.hasInstance()) return () => {};
      return KlysEngine.getInstance().subscribeVoiceStatus((channels) => onVoice(voiceMarkerFor(channels, index)));
    },
  };
}

/** The step the first channel playing instrument `index` has its program running at, or undefined. */
function usePlayingProgramStep(index: number): number | undefined {
  const [step, setStep] = useState<number | undefined>(undefined);
  useEffect(() => {
    if (!KlysEngine.hasInstance()) return undefined;
    const unsubscribe = KlysEngine.getInstance().subscribeProgramStatus((channels) => {
      const playing = channels.find((c) => c.instrument === index && c.running);
      setStep(playing?.step);
    });
    return () => { unsubscribe(); setStep(undefined); };
  }, [index]);
  return step;
}

export const KlysControls: React.FC<{ instrument: InstrumentConfig }> = ({ instrument }) => {
  const index = klysInstrumentIndex(instrument.id);
  const songInst = useFormatStore((s) => s.klysNative?.instruments[index]);
  const songWavetables = useFormatStore((s) => s.klysNative?.wavetables);
  const ownInst = useInstrumentStore((s) => s.instruments.find((c) => c.id === instrument.id)?.klystrack) ?? instrument.klystrack;
  const standalone = ownInst !== undefined || !songInst;
  const initInst = useMemo(klysInitInstrument, []);
  const inst = standalone ? (ownInst ?? initInst) : songInst;
  const wavetables = standalone ? undefined : songWavetables;
  // The tab lists every entry the song can hold, empty ones as empty slots (native klystrack edits any of them).
  const allWavetables = useMemo(() => klysAllWavetables(wavetables ?? []), [wavetables]);
  // The engine reports a standalone instrument's voice and program under its own preview index.
  const reportIndex = standalone ? KLYS_PREVIEW_INSTRUMENT_INDEX : index;
  const layout = useMemo(
    () => buildKlystrackLayout(wavetables ?? [], { sampleRate: audioSampleRate(), voice: klysVoiceSource(reportIndex) }),
    [wavetables, reportIndex],
  );
  const values = useMemo(() => (inst ? klysLayoutValues(inst) : null), [inst]);
  const config = useMemo(() => ({ klys: values }), [values]);

  // configRef pattern (docs/CONTROL_PATTERNS.md): the change handler reads the latest values, its identity never changes.
  const valuesRef = useRef<KlysLayoutValues | null>(values);
  useEffect(() => { valuesRef.current = values; }, [values]);
  const onChange = useCallback((updates: Record<string, unknown>) => {
    const before = valuesRef.current;
    const after = updates.klys as KlysLayoutValues | undefined;
    if (before && after) applyKlysLayoutChange(index, before, after);
  }, [index]);

  const playingRow = usePlayingProgramStep(reportIndex);
  const [cursorRow, setCursorRow] = useState(0);
  const [tab, setTab] = useState<KlysTab>('main');
  const columns = useMemo(
    // The pattern renderers draw hex cells only, so the meaning column is not drawn: its text is shown below.
    () => KLYS_PROGRAM_COLUMNS(inst?.baseNote ?? 0).filter((c) => c.key !== 'meaning'),
    [inst?.baseNote],
  );
  const rows = useMemo(() => klysProgramToRows(inst?.program ?? []), [inst?.program]);
  const onCellChange = useMemo(() => klysProgramCellChange(index), [index]);

  if (!inst) return null;

  const word = inst.program[cursorRow] ?? KLYS_EMPTY_STEP;
  return (
    <div className="flex flex-col gap-3 p-3 flex-1 min-h-0 overflow-y-auto scrollbar-modern">
      <TabStrip tabs={standalone ? KLYS_TABS : KLYS_SONG_TABS} active={tab} onChange={setTab} ariaLabel="Klystrack instrument sections" />
      {tab === 'wavetable' && !standalone ? (
        <KlysWavetablePanel wavetables={allWavetables} initialEntry={inst.wavetableEntry} />
      ) : null}
      {tab === 'main' && <DOMSynthPanel layout={layout} config={config} onChange={onChange} />}
      {tab === 'program' && (
        <div className="flex flex-1 min-h-0 items-stretch justify-center gap-8">
          {/* The table is five hex digits wide: it keeps a table's width at the full height of the tab and the legend takes the rest of the row. */}
          <div className="flex flex-col gap-2 w-[13rem] shrink-0 min-h-0">
            <InstrumentTableEditor
              label="Program"
              columns={columns}
              rows={rows}
              playingRow={playingRow}
              onCellChange={onCellChange}
              onCursorRow={setCursorRow}
              onInsertRow={(row) => insertKlysProgramStep(index, row)}
              onDeleteRow={(row) => deleteKlysProgramStep(index, row)}
              height="fill"
            />
            {!standalone && (
              <div className="flex items-center gap-2">
                <Button size="sm" onClick={undoKlysInstrumentEdit}>Undo</Button>
                <Button size="sm" onClick={redoKlysInstrumentEdit}>Redo</Button>
              </div>
            )}
            <span className="text-[10px] font-mono text-text-secondary">
              Step {String(cursorRow).padStart(2, '0')}: {describeKlysStep(word, inst.baseNote) || 'Empty step'}
            </span>
          </div>
          <div className="shrink-0">
            <KlysProgramCommandHelp />
          </div>
        </div>
      )}
    </div>
  );
};
