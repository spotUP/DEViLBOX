/**
 * DUB-1 hardware UI: the device's own firmware screen (sbegueria/fm1-dub, GPL-3.0-only) in the panel of the VIBE FM
 * Mk1 web player's FM-1 view (Apache-2.0, see VibePanel.css), drawn by the shared VibePanel. The screen module (public/fm1dub-ui) runs the firmware pages silent; the sound stays on the fm1dub
 * engine, which gets every command the panel gives (Play, Next, mutes, throws, sirens, ...) once a frame. The instrument store is the single source of truth for the knob values: a firmware change (its own knobs,
 * a page, a set load) is written to instrument.fm1dub.params, and a store change (knob panel, MIDI) is written to
 * the firmware so its screen shows it. The keys play the engine and reach the firmware, where they set the scale.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { DEFAULT_FM1DUB, FM1DUB_VOICE } from '@/engine/fm1dub/fm1dubParams';
import {
  FM1DUB_BUTTONS, FM1DUB_ENC, FM1DUB_NKEYS, FM1DUB_SCREEN, FM1DUB_STOP_WORDS, fetchFm1DubReadySet, loadFm1DubReadySets, loadFm1DubUi,
  type Fm1DubButton, type Fm1DubReadySet, type Fm1DubUi,
} from '@/engine/fm1dub/fm1dubUiWasm';
import { Fm1DubSynth } from '@/engine/fm1dub/Fm1DubSynth';
import { getToneEngine } from '@engine/ToneEngine';
import { Button } from '@components/ui/Button';
import { CustomSelect } from '@components/common/CustomSelect';
import { notify } from '@stores/useNotificationStore';
import { FM1DUB_HELP } from './fm1dubHelp';
import { usePanelKeys } from './usePanelKeys';
import { useFirmwareScreen } from './useFirmwareScreen';
import { VibePanel, VIBE_BUTTON_NAME, VIBE_K_ROW, VIBE_KNOB, VIBE_REC_LED, type VibeButton } from './VibePanel';

// MASTER is not wired: the sound is the fm1dub engine's, its level the instrument's volume.
/** the firmware encoder behind each of the panel's knobs (VIBE_KNOB order) */
const ENC_ROLE = [FM1DUB_ENC.k1, FM1DUB_ENC.k2, FM1DUB_ENC.k3, FM1DUB_ENC.k4, FM1DUB_ENC.preset, FM1DUB_ENC.select, FM1DUB_ENC.algorithm];
const KNOBS = [
  ...[1, 2, 3, 4].map(i => ({ label: `KNOB ${i}`, name: `Knob ${i}` })),
  { label: 'PRESETS', name: 'Presets' }, { label: 'SELECT', name: 'Select' }, { label: 'ALGO', name: 'Algorithm' },
];

const bit = (b: Fm1DubButton) => 1 << FM1DUB_BUTTONS.indexOf(b);

export const Fm1DubHardwareUI: React.FC<{ instrumentId?: number }> = ({ instrumentId }) => {
  const [cpu, setCpu] = useState(0);
  const [sets, setSets] = useState<Fm1DubReadySet[]>([]);
  const [chosen, setChosen] = useState<{ name: string; bytes: Uint8Array } | null>(null);
  const [resetArmed, setResetArmed] = useState(false);
  const config = useInstrumentStore(s => s.instruments.find(i => i.id === instrumentId)?.fm1dub);
  const updateInstrument = useInstrumentStore(s => s.updateInstrument);
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; }, [config]);

  const keyNotes = useRef(new Map<number, number>());   // key -> the note it started, so a page change between press and release still releases it

  // One engine plays the panel's music: the instrument's own, not its copies on the tracker's channels
  const soundRef = useRef<Fm1DubSynth | null>(null);
  const waitingRef = useRef<number[] | null>(null);   // the words given while the instrument is being made
  const forward = useCallback((ui: Fm1DubUi) => {
    const words = ui.commands();
    if (instrumentId === undefined || !words.length) return;
    if (waitingRef.current) { for (const w of words) waitingRef.current.push(w); return; }
    const engine = getToneEngine();
    const send = (batch: number[]) => {
      const synth = engine.instruments.get(engine.getInstrumentKey(instrumentId, -1));
      if (!(synth instanceof Fm1DubSynth)) return false;
      soundRef.current = synth;
      synth.onPanelStopped = () => { soundRef.current = null; if (uiRef.current === ui) ui.stop(); };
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
  const silence = useCallback(() => {
    if (soundRef.current) { soundRef.current.onPanelStopped = null; soundRef.current.panelCommands(FM1DUB_STOP_WORDS); }
    soundRef.current = null;
  }, []);
  useEffect(() => silence, [silence, instrumentId]);

  const writeStore = useCallback((changes: Array<[number, number]>) => {
    if (uiRef.current) forward(uiRef.current);   // the words first: a value they bring is not applied twice
    if (instrumentId === undefined || !changes.length) return;
    const params = [...(configRef.current?.params ?? [])];
    for (const [k, v] of changes) params[k] = v;
    updateInstrument(instrumentId, { fm1dub: { ...DEFAULT_FM1DUB, ...configRef.current, params } });
  }, [instrumentId, updateInstrument, forward]);

  const { canvasRef, uiRef, lit, held, shift, setShift, buttonDown: down, buttonUp: up, onKey: firmwareKey, error } = useFirmwareScreen<Fm1DubUi>({
    start: () => loadFm1DubUi().then(ui => { ui.boot(); return ui; }),
    size: FM1DUB_SCREEN, params: config?.params, writeParams: writeStore,
    onFrame: ui => { forward(ui); setCpu(ui.cpu()); },
  });
  const buttonDown = (b: Fm1DubButton, latch: boolean) => down(bit(b), latch);
  const buttonUp = (b: Fm1DubButton) => up(bit(b));

  const { play } = usePanelKeys(instrumentId, 100 / 127);
  const onKey = (k: number, on: boolean) => {
    const note = on ? uiRef.current?.keyNote(k) ?? -1 : keyNotes.current.get(k);
    firmwareKey(k, on);
    if (!on) {
      keyNotes.current.delete(k);
      if (note !== undefined) play(note, false);
    } else if (note !== undefined && note >= 0) {
      // the drum kit answers to General MIDI notes 36 to 46: the same key names, two octaves down
      const sounding = configRef.current?.voice === FM1DUB_VOICE.kit ? note - 24 : note;
      keyNotes.current.set(k, sounding);
      play(sounding, true);
    }
  };

  useEffect(() => {
    let alive = true;
    loadFm1DubReadySets().then(s => { if (alive) setSets(s); }).catch(() => { /* ready-made sets are optional */ });
    return () => { alive = false; };
  }, []);

  const loadSet = (set: { name: string; bytes: Uint8Array }) => {
    const ui = uiRef.current;
    if (!ui) return;
    const rc = ui.loadSet(set.bytes);
    if (rc < 0) notify.error(`Not loaded: not a set this DUB-1 takes (${rc}).`);
    else notify.success(`Set loaded into the pieces: ${set.name}.`);
  };

  /** a set chosen from the list or from a file goes into the pieces at once; of two quick choices only the last */
  const choiceRef = useRef(0);
  useEffect(() => () => { choiceRef.current++; }, []);
  const choose = (name: string, bytes: Promise<Uint8Array>, failed: string) => {
    const choice = ++choiceRef.current;
    bytes.then(b => {
      if (choice !== choiceRef.current) return;
      const set = { name, bytes: b };
      setChosen(set);
      loadSet(set);
    }).catch(() => { if (choice === choiceRef.current) notify.error(failed); });
  };

  const factoryReset = () => {
    if (!resetArmed) { setResetArmed(true); return; }
    setResetArmed(false);
    const ui = uiRef.current;
    if (!ui) return;
    silence();
    ui.boot();   // shortcut: storage lives in memory per mount, so a re-boot is the factory state; persist it when sets must survive a reload
    writeStore(Array.from({ length: ui.numParams }, (_, k): [number, number] => [k, ui.parGet(k)]));
    ui.changed();
  };

  /** a panel button wired to an FM-1 button: lit from the firmware's lights, held and latched from the pointer */
  const fm1 = (b: Fm1DubButton, color?: string): VibeButton => ({
    name: VIBE_BUTTON_NAME[b as keyof typeof VIBE_BUTTON_NAME], label: b, color, lit: !!(lit.buttons & bit(b)),
    down: !!((held.buttons | held.latched) & bit(b)), latched: !!(held.latched & bit(b)),
    onDown: (latch) => buttonDown(b, latch), onUp: () => buttonUp(b),
  });


  if (error) return <div className="p-4 text-[10px] font-mono text-accent-error">DUB-1 screen did not start: {error}</div>;

  return (
    <div className="flex gap-4 p-3 w-full h-full min-h-0 bg-dark-bg text-text-primary">
      <div className="flex flex-col gap-2 flex-1 min-w-0 min-h-0">
        <VibePanel
          wordmark={['DUB-', '1', 'Dub Techno Machine']}
          screen={(
            <canvas
              ref={canvasRef} width={FM1DUB_SCREEN} height={FM1DUB_SCREEN} data-testid="fm1dub-screen" className="screen"
              aria-label="The FM-1's screen: the DUB-1 firmware's own pages."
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
            { name: 'F6 (not used by DUB-1)', label: 'F6' },
          ]}
          kRow={VIBE_K_ROW.map(({ b, led }) => fm1(b, led))}
          transport={[
            fm1('OCT-'), fm1('OCT+'), fm1('REC', VIBE_REC_LED),
            // the FM-1 has one PLAY/STOP key: STOP presses it only while the firmware plays (its PLAY lamp may blink)
            { name: 'Stop', down: !!(held.buttons & bit('PLAY')), onDown: (latch) => { if (uiRef.current?.playing()) buttonDown('PLAY', latch); }, onUp: () => buttonUp('PLAY') },
            fm1('PLAY'),
          ]}
          litKeys={lit.keys} onKey={onKey}
        />
        <div className="flex items-center gap-3 text-[10px] font-mono text-text-secondary">
          <span>DUB-1 uses {cpu}% of this computer&apos;s time</span>
          <Button variant={resetArmed ? 'danger' : 'ghost'} onClick={factoryReset}>
            {resetArmed ? 'Click again to forget everything' : 'Factory Reset'}
          </Button>
        </div>
      </div>

      <div className="flex flex-col gap-3 w-80 shrink-0 min-h-0 text-[10px] font-mono">
        <section aria-label="Hear a set" className="flex flex-col gap-2 p-3 rounded bg-dark-bgSecondary border border-dark-border">
          <h3 className="text-text-primary">Hear a Set</h3>
          <span className="text-text-secondary">The set: {chosen ? chosen.name : 'none chosen'}</span>
          <CustomSelect
            value="" placeholder="Ready-made sets"
            options={sets.map(s => ({ value: s.file, label: `${s.name}: ${s.pieces.length} pieces` }))}
            onChange={(file: string) => {
              const s = sets.find(x => x.file === file);
              if (s) choose(s.name, fetchFm1DubReadySet(file), 'That set did not download.');
            }}
          />
          <input
            type="file" accept=".dub1" aria-label="A .dub1 file"
            className="text-text-secondary"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) choose(f.name, f.arrayBuffer().then(b => new Uint8Array(b)), 'That file could not be read.');
            }}
          />
          <Button variant="primary" disabled={!chosen} onClick={() => { if (chosen) loadSet(chosen); }}>Load into the Pieces</Button>
        </section>

        <section aria-label="How to play it" className="flex flex-col gap-1 p-3 rounded bg-dark-bgSecondary border border-dark-border flex-1 min-h-0 overflow-y-auto">
          {FM1DUB_HELP.map((h, i) => h.kind === 'heading'
            ? <h4 key={i} className="mt-2 text-text-primary">{h.text}</h4>
            : h.kind === 'term'
              ? <p key={i} className="text-text-secondary"><span className="text-accent-primary">{h.term}: </span>{h.text}</p>
              : <p key={i} className="text-text-secondary">{h.kind === 'item' ? '- ' : ''}{h.text}</p>)}
        </section>
      </div>
    </div>
  );
};

/** keys the panel uses, for the tests: one bit a key */
export const FM1DUB_KEY_COUNT = FM1DUB_NKEYS;
