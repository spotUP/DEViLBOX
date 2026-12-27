/**
 * SteveTurnerSynth.ts — DevilboxSynth wrapper for Steve Turner WASM engine.
 *
 * Eagerly initializes the engine on first instance creation so instrument
 * preview works immediately without playing the song first.
 */

import { holdEngineOutput, releaseEngineOutput } from '../wasm/engineKeyHold';
import { singleLoad } from '@engine/audio/loadOnce';
import { releaseAfterAttack } from '@engine/wasm/afterVoiceSetup';
import type { DevilboxSynth } from '@/types/synth';
import { getDevilboxAudioContext, noteToMidi } from '@/utils/audio-context';
import { SteveTurnerEngine } from './SteveTurnerEngine';
import type { SteveTurnerConfig } from '@/types/instrument/exotic';
import { ST_PARAM_IDS, ST_TEMPLATE_URL } from './stParams';

let templateLoad: Promise<ArrayBuffer | null> | null = null;
function templateImage(): Promise<ArrayBuffer | null> {
  templateLoad ??= fetch(ST_TEMPLATE_URL)
    .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.arrayBuffer(); })
    .catch((err) => { templateLoad = null; console.error('[SteveTurnerSynth] template load failed:', err); return null; });
  return templateLoad;
}

// Shared engine init — runs once across all SteveTurnerSynth instances
const engineInit = singleLoad<void>();
let engineLoaded = false;

function ensureEngineLoaded(): Promise<SteveTurnerEngine> {
  const engine = SteveTurnerEngine.getInstance();
  if (engineLoaded) return Promise.resolve(engine);

  return engineInit(async () => {
    await engine.ready();
    // Engine may already be loaded and playing via startNativeEngines.
    // Don't re-load or pause — just mark as ready for note preview.
    engineLoaded = true;
  }).then(() => engine);
}

/** The standalone instrument whose parameters fill the shared template slot: only its edits may reach the held key. */
let slotOwner: SteveTurnerSynth | null = null;

export class SteveTurnerSynth implements DevilboxSynth {
  readonly name = 'SteveTurnerSynth';
  readonly output: GainNode;
  private instrumentIndex = 0;
  private config: SteveTurnerConfig | null = null;
  /** The attack still on its way to the engine: a release waits for it (null = sent at once). */
  private _attack: Promise<unknown> | null = null;


  constructor() {
    const ctx = getDevilboxAudioContext();
    this.output = ctx.createGain();
    // One engine for every instrument's synth: the first holds its output while no song routes it (engineKeyHold).
    holdEngineOutput(SteveTurnerEngine.getInstance().output, this.output);

    // Eagerly start engine init so it's ready when user presses a key
    ensureEngineLoaded().catch(() => {});
  }

  async ensureInitialized(): Promise<void> {
    await ensureEngineLoaded();
  }

  /** The instrument's own parameters: with no song loaded they are written into the template's slot 0 per key. */
  setConfig(config: SteveTurnerConfig | undefined): void { this.config = config ?? null; }
  /** A held key follows the edit where the replayer reads the field while it plays. A song gets its edits from the panel. */
  updateConfig(config: SteveTurnerConfig): void {
    this.config = config;
    if (slotOwner !== this) return;
    void import('@/stores/useFormatStore').then(({ useFormatStore }) => {
      if (slotOwner === this && !useFormatStore.getState().steveTurnerFileData) this.writeTemplateSlot(SteveTurnerEngine.getInstance());
    });
  }

  private writeTemplateSlot(engine: SteveTurnerEngine): void {
    const config = this.config;
    if (!config) return;
    for (const [key, id] of Object.entries(ST_PARAM_IDS) as Array<[keyof SteveTurnerConfig, number]>) engine.setInstrumentParam(0, id, config[key]);
  }

  setInstrumentIndex(index: number): void {
    this.instrumentIndex = index;
  }

  triggerAttack(note: string | number, time?: number, velocity = 1): void {
    let midi: number;
    if (typeof note === 'string') {
      midi = noteToMidi(note);
    } else {
      midi = note;
    }
    const stNote = Math.max(0, Math.min(83, midi - 24));
    const vel = Math.round(velocity * 127);

    this._attack = ensureEngineLoaded().then(async engine => {
      // No song running: the replayer needs the module to play the instrument (the song stays paused).
      const { useFormatStore } = await import('@/stores/useFormatStore');
      const song = useFormatStore.getState().steveTurnerFileData as ArrayBuffer | null;
      const module = song ?? await templateImage();
      if (module) await engine.loadPreviewModule(module);
      if (song || !this.config) { engine.noteOn(this.instrumentIndex, stNote, vel, time); return; }
      // Standalone: the template is shared by every standalone instrument, so each key writes its own parameters
      slotOwner = this;
      this.writeTemplateSlot(engine);
      engine.noteOn(0, stNote, vel, time);
    }).catch(() => {});
  }

  triggerRelease(_note?: string | number, time?: number): void {
    releaseAfterAttack(this._attack, () => {
      if (SteveTurnerEngine.hasInstance()) SteveTurnerEngine.getInstance().noteOff(time);
    });
  }

  triggerAttackRelease(note: string | number, _duration: number, _time?: number, velocity?: number): void {
    this.triggerAttack(note, undefined, velocity);
  }

  dispose(): void {
    if (slotOwner === this) slotOwner = null;
    if (SteveTurnerEngine.hasInstance()) releaseEngineOutput(SteveTurnerEngine.getInstance().output, this.output);
    this.output.disconnect();
  }
}
