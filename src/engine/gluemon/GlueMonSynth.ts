/**
 * GlueMonSynth.ts - the keyboard voice of a GlueMon instrument: a voice's looped wave, or one of the player's drums.
 * See NuadeSongKeySynth (nuade-wasm patch 0012).
 */
import { NuadeEngine } from '@/engine/nuade/NuadeEngine';
import { NuadeSongKeySynth, instrumentInModule, type NuadeKeyFormat } from '@/engine/nuade/NuadeSongKeySynth';
import { GLUE_FIRST_DRUM_INSTRUMENT, GLUE_NOTE_SHIFT } from '@/engine/uade/encoders/GlueMonEncoder';
import { isGlueMonFormat, isGlueMonPercussion, readGlueMonInstrument } from '@/lib/import/formats/GlueMonParser';

/** The pattern command of the first drum (gluemon.c). */
const FIRST_DRUM_COMMAND = 0xc8;

export class GlueMonSynth extends NuadeSongKeySynth {
  override readonly name: string = 'GlueMonSynth';
  protected readonly format: NuadeKeyFormat = {
    playerId: 'gluemon', fileName: 'song.glue', isModule: isGlueMonFormat,
    standaloneUrl: '/data/songs/gluemon/memphis.glue',
  };

  /** The C key routine takes the player's table index, which is the MIDI number of the period's name; a drum has one pitch. */
  protected override startKey(module: ArrayBuffer, midi: number): void {
    const bytes = new Uint8Array(module);
    const index = instrumentInModule(this.instrumentNumber - 1, (i) => readGlueMonInstrument(bytes, i) !== null);
    if (index === null) return;
    const drum = index + 1 - GLUE_FIRST_DRUM_INSTRUMENT;
    NuadeEngine.getInstance().keyOn(drum >= 0 && isGlueMonPercussion(bytes) ? FIRST_DRUM_COMMAND + drum : index, midi - GLUE_NOTE_SHIFT, this);
  }
}
