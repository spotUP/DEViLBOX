/**
 * K-WASUB hardware UI: the firmware's own screen (guizmoh/k-wasub_firmware_for_fm1, GPL-3.0) in the FM-1 panel drawn
 * by the shared VibePanel, the same way as DUB-1. The screen module (public/kwasub-ui) is upstream's own browser host
 * (upstream/web/wasm_host.c) running the firmware's pages silent; the sound stays on the KWasub engine, which gets what
 * the panel does (PLAY, patterns, drums, ARP, FX LIVE) once a frame. The instrument
 * store is the single source of truth for the parameters: a firmware change (its knobs, a page) is written to
 * instrument.kwasub.params, and a store change (knob panel, preset, MIDI) is written to the firmware so its screen
 * shows it. The keys play the engine at the firmware's octave (OCT- / OCT+) and light the firmware's keybed.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { DEFAULT_KWASUB } from '@/engine/kwasub/kwasubParams';
import { loadKWasubWasmData, type KWasubWasmData } from '@/engine/kwasub/kwasubWasm';
import {
  KWASUB_BUTTONS, KWASUB_CLOSE_WORDS, KWASUB_STOP_WORD, KWASUB_ENC, KWASUB_SCREEN, loadKWasubUi, type KWasubButton, type KWasubUi,
} from '@/engine/kwasub/kwasubUiWasm';
import { KWasubSynth } from '@/engine/kwasub/KWasubSynth';
import { getToneEngine } from '@engine/ToneEngine';
import { CustomSelect } from '@components/common/CustomSelect';
import { usePanelKeys } from './usePanelKeys';
import { useFirmwareScreen } from './useFirmwareScreen';
import { VibePanel, VIBE_BUTTON_NAME, VIBE_K_ROW, VIBE_KNOB, VIBE_REC_LED, type VibeButton } from './VibePanel';

/** the firmware encoder behind each of the panel's knobs (VIBE_KNOB order) */
const ENC_ROLE = [KWASUB_ENC.k1, KWASUB_ENC.k2, KWASUB_ENC.k3, KWASUB_ENC.k4, KWASUB_ENC.preset, KWASUB_ENC.select, KWASUB_ENC.algorithm];
const KNOBS = [
  ...[1, 2, 3, 4].map(i => ({ label: `KNOB ${i}`, name: `Knob ${i}` })),
  { label: 'PRESETS', name: 'Presets' }, { label: 'SELECT', name: 'Select' }, { label: 'ALGO', name: 'Algorithm' },
];

const bit = (b: KWasubButton) => 1 << KWASUB_BUTTONS.indexOf(b);

export const KWasubHardwareUI: React.FC<{ instrumentId?: number }> = ({ instrumentId }) => {
  const [data, setData] = useState<KWasubWasmData | null>(null);
  const config = useInstrumentStore(s => s.instruments.find(i => i.id === instrumentId)?.kwasub);
  const updateInstrument = useInstrumentStore(s => s.updateInstrument);
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; }, [config]);
  const keyNotes = useRef(new Map<number, number>());   // key -> the note it started, so OCT between press and release still releases it

  // One engine plays the panel's music: the instrument's own, not its copies on the tracker's channels
  const soundRef = useRef<KWasubSynth | null>(null);
  const waitingRef = useRef<number[] | null>(null);   // the words given while the instrument is being made
  const forward = useCallback((ui: KWasubUi, stop = false) => {
    const words = ui.commands();
    if (stop) { words.push(KWASUB_STOP_WORD); ui.stop(); }   // ui.stop() rests the screen only and reports no word
    if (instrumentId === undefined || !words.length) return;
    if (waitingRef.current) { for (const w of words) waitingRef.current.push(w); return; }
    const engine = getToneEngine();
    const send = (batch: number[]) => {
      const synth = engine.instruments.get(engine.getInstrumentKey(instrumentId, -1));
      if (!(synth instanceof KWasubSynth)) return false;
      soundRef.current = synth;
      synth.onPanelStopped = () => { if (uiRef.current === ui) ui.stop(); };
      synth.panelCommands(batch);
      return true;
    };
    if (send(words)) return;
    const instrument = useInstrumentStore.getState().instruments.find(i => i.id === instrumentId);
    if (!instrument) return;
    waitingRef.current = words;
    void engine.ensureInstrumentReady(instrument).catch(() => undefined).then(() => {
      const batch = waitingRef.current ?? [];
      waitingRef.current = null;
      if (uiRef.current === ui && !send(batch)) ui.stop();
    });
  }, [instrumentId]);
  useEffect(() => () => {
    if (soundRef.current) { soundRef.current.onPanelStopped = null; soundRef.current.panelCommands(KWASUB_CLOSE_WORDS); }
    soundRef.current = null;
  }, [instrumentId]);

  const writeStore = useCallback((changes: Array<[number, number]>) => {
    if (uiRef.current) forward(uiRef.current);   // the words first, as they were given
    if (instrumentId === undefined || !changes.length) return;
    const params = [...(configRef.current?.params ?? [])];
    for (const [k, v] of changes) params[k] = v;
    updateInstrument(instrumentId, { kwasub: { ...DEFAULT_KWASUB, ...configRef.current, params } });
  }, [instrumentId, updateInstrument, forward]);

  const { canvasRef, uiRef, pushStore, lit, held, shift, setShift, buttonDown: down, buttonUp: up, onKey: firmwareKey, error } = useFirmwareScreen<KWasubUi>({
    start: () => loadKWasubUi().then(ui => { ui.boot(); return ui; }),
    size: KWASUB_SCREEN, params: config?.params, writeParams: writeStore, onFrame: forward,
    // the store's params are sparse over its preset: load the preset first, the hook then pushes the params
    onReady: ui => ui.loadPreset(configRef.current?.preset ?? DEFAULT_KWASUB.preset),
  });
  const [stopDown, setStopDown] = useState(false);
  const buttonDown = (b: KWasubButton, latch: boolean) => down(bit(b), latch);
  const buttonUp = (b: KWasubButton) => up(bit(b));

  // a preset chosen here or in the knob panel: the firmware loads it, then takes the store's params over it
  const preset = config?.preset ?? DEFAULT_KWASUB.preset;
  useEffect(() => {
    const ui = uiRef.current;
    if (!ui) return;
    ui.loadPreset(preset);
    pushStore(configRef.current?.params);
  }, [preset, uiRef, pushStore]);

  useEffect(() => {
    let alive = true;
    loadKWasubWasmData().then(d => { if (alive) setData(d); }).catch(err => console.error('K-WASUB presets failed to load:', err));
    return () => { alive = false; };
  }, []);

  const choosePreset = (v: string) => {
    const p = data?.presets[Number(v)];
    if (p && instrumentId !== undefined) updateInstrument(instrumentId, { kwasub: { ...DEFAULT_KWASUB, ...configRef.current, preset: Number(v), params: [...p.params] } });
  };

  const { play } = usePanelKeys(instrumentId, 100 / 127);
  const onKey = (k: number, on: boolean) => {
    firmwareKey(k, on);
    const ui = uiRef.current;
    if (on) {
      if (!ui) return;
      const note = ui.keyNote(k);
      keyNotes.current.set(k, note);
      play(note, true);
    } else {
      const note = keyNotes.current.get(k);
      keyNotes.current.delete(k);
      if (note !== undefined) play(note, false);
    }
  };

  /** a panel button wired to an FM-1 button: lit from the firmware's lights, held and latched from the pointer */
  const fm1 = (b: KWasubButton, color?: string): VibeButton => ({
    name: VIBE_BUTTON_NAME[b], label: b, color, lit: !!(lit.buttons & bit(b)),
    down: !!((held.buttons | held.latched) & bit(b)), latched: !!(held.latched & bit(b)),
    onDown: (latch) => buttonDown(b, latch), onUp: () => buttonUp(b),
  });

  if (error) return <div className="p-4 text-[10px] font-mono text-accent-error">K-WASUB screen did not start: {error}</div>;

  return (
    <div className="flex gap-4 p-3 w-full h-full min-h-0 bg-dark-bg text-text-primary">
      <div className="flex flex-col gap-2 flex-1 min-w-0 min-h-0">
        <VibePanel
          wordmark={['K-', 'WASUB', 'Bass Synthesizer']}
          screen={(
            <canvas
              ref={canvasRef} width={KWASUB_SCREEN} height={KWASUB_SCREEN} data-testid="kwasub-screen" className="screen"
              aria-label="The FM-1's screen: the K-WASUB firmware's own pages."
            />
          )}
          knobs={KNOBS} onTurn={(i, n) => uiRef.current?.enc(ENC_ROLE[i], n)}
          home={fm1('HOME')}
          shift={{ name: 'Shift: the next button stays held', lit: shift, onDown: () => setShift(v => !v) }}
          // the F row: three FM-1 buttons, the algorithm encoder as two keys, and the player's spare F6
          fRow={[
            fm1('SEQ'), fm1('GLO'), fm1('SAVE'),
            { name: 'Algorithm Down', label: 'ALGO -', turn: [VIBE_KNOB.encoderB, -1] },
            { name: 'Algorithm Up', label: 'ALGO +', turn: [VIBE_KNOB.encoderB, 1] },
            { name: 'F6 (not used by K-WASUB)', label: 'F6' },
          ]}
          kRow={VIBE_K_ROW.map(({ b, led }) => fm1(b, led))}
          transport={[
            fm1('OCT-'), fm1('OCT+'), fm1('REC', VIBE_REC_LED),
            // the FM-1 has one PLAY/STOP key, and in the MORPH A/B window it moves the morph: STOP asks the sequencer itself
            {
              name: 'Stop', down: stopDown, onUp: () => setStopDown(false),
              onDown: () => { setStopDown(true); const ui = uiRef.current; if (ui?.playing()) forward(ui, true); },
            },
            fm1('PLAY'),
          ]}
          litKeys={lit.keys} onKey={onKey}
        />
      </div>

      <div className="flex flex-col gap-3 w-80 shrink-0 min-h-0 text-[10px] font-mono">
        <section aria-label="Factory preset" className="flex flex-col gap-2 p-3 rounded bg-dark-bgSecondary border border-dark-border">
          <h3 className="text-text-primary">Factory Preset</h3>
          <CustomSelect
            value={data ? String(preset) : ''}
            onChange={choosePreset}
            options={(data?.presets ?? []).map((p, i) => ({ value: String(i), label: `${i + 1}. ${p.name}` }))}
            placeholder={data ? 'Choose a preset' : 'Loading presets'}
          />
          <span className="text-text-secondary">The firmware&apos;s pages and knobs change the same parameters as the Editor view.</span>
        </section>
      </div>
    </div>
  );
};

