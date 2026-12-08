import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Keys of a replayer synth made in an empty song must reach the master (measured 2026-12-08, get_audio_level):
 * - Steve Turner: the engine output went straight to ctx.destination and the synth output was gain 0, so the
 *   master never saw a key (rms 0). Fixed: the first SteveTurnerSynth takes the engine output, as FuturePlayerSynth.
 * - Medley: the nuade engine output is routed to the master only by song playback; with no nuade song nothing
 *   routed it (rms 0.000012). Fixed: one MedleySynth takes it while no nuade song is loaded.
 * - FC / FutureComposerWasm: a key before the async player setup finished was dropped (first key rms 0.0007).
 *   Fixed: the key waits for the setup, as FredSynth.
 */
const src = (p: string): string => readFileSync(join(process.cwd(), p), 'utf-8');

describe('standalone replayer keys reach the master', () => {
  it('Steve Turner: the synth takes the engine output, the engine no longer feeds the destination', () => {
    expect(src('src/engine/steveturner/SteveTurnerSynth.ts')).toContain('holdEngineOutput(SteveTurnerEngine.getInstance().output, this.output)');
    expect(src('src/engine/steveturner/SteveTurnerSynth.ts')).not.toContain('this.output.gain.value = 0');
    expect(src('src/engine/steveturner/SteveTurnerEngine.ts')).not.toContain('this.output.connect(this.audioContext.destination)');
  });

  it('Medley: the synth takes the nuade output only while no nuade song is loaded', () => {
    const medley = src('src/engine/medley/MedleySynth.ts');
    expect(medley).toContain('!useFormatStore.getState().nuadeFileData');
    expect(medley).toContain('NuadeEngine.getInstance().output.connect(this.output)');
    expect(medley).toContain('NuadeEngine.getInstance().output.disconnect(this.output)');
  });

  it('FC: a key before the player exists waits for the setup instead of being dropped', () => {
    const fc = src('src/engine/fc/FCSynth.ts');
    expect(fc).toContain('afterVoiceSetup(this._setup, () => this._playerHandle >= 0, () => this.triggerAttack(note, time, velocity))');
    expect(fc).not.toContain('if (this._disposed || this._playerHandle < 0) return;\n\n    let midiNote');
  });
});
