/**
 * LMESynth.ts - the keyboard voice of a Leggless Music Editor instrument: the player makes its pulse wave every tick.
 * See NuadeSongKeySynth (nuade-wasm patch 0011).
 */
import { NuadeEngine } from '@/engine/nuade/NuadeEngine';
import { NuadeSongKeySynth, instrumentInModule, type NuadeKeyFormat } from '@/engine/nuade/NuadeSongKeySynth';
import { isLMEFormat, readLMEInstrument } from '@/lib/import/formats/LMEParser';

/** The player's period table starts at 856 (C-1, MIDI 24). */
const PERIOD_INDEX_OF_MIDI_0 = -24;

export class LMESynth extends NuadeSongKeySynth {
  override readonly name: string = 'LMESynth';
  protected readonly format: NuadeKeyFormat = {
    playerId: 'legglessmusiceditor', fileName: 'song.lme', isModule: isLMEFormat,
    standaloneUrl: '/data/songs/leggless-music-editor/the punisher gameover.lme',
  };

  protected override startKey(module: ArrayBuffer, midi: number): void {
    const index = instrumentInModule(this.instrumentNumber - 1, (i) => readLMEInstrument(new Uint8Array(module), i) !== null);
    if (index !== null) NuadeEngine.getInstance().keyOn(index, midi + PERIOD_INDEX_OF_MIDI_0, this);
  }
}
