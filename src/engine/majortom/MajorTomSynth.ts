/**
 * MajorTomSynth.ts - the keyboard voice of a Major Tom instrument, on the format's own player.
 * See NuadeSongKeySynth (nuade-wasm patch 0019).
 */
import { NuadeEngine } from '@/engine/nuade/NuadeEngine';
import { NuadeSongKeySynth, instrumentInModule, type NuadeKeyFormat } from '@/engine/nuade/NuadeSongKeySynth';
import { encodeMajorTomCell } from '@/engine/uade/encoders/MajorTomEncoder';
import { isMajorTomFormat } from '@/lib/import/formats/MajorTomParser';

/** MIDI key of grid note 0. */
const MIDI_OF_GRID_0 = 11;
/** Four sequence numbers per instrument (mt_module.c mt_instrument); all 0 = an empty slot. */
const INSTRUMENT_TABLE = 0x340;
/** The table ends where the 64-byte volume sequences begin; an instrument's first number names its sequence. */
const VOLUME_SEQUENCES = 0x440;
const INSTRUMENTS = 64;
const SEQUENCE_BYTES = 64;

export class MajorTomSynth extends NuadeSongKeySynth {
  override readonly name: string = 'MajorTomSynth';
  protected readonly format: NuadeKeyFormat = {
    playerId: 'majortom', fileName: 'song.arp', isModule: isMajorTomFormat,
    standaloneUrl: '/data/songs/major-tom/pseudofever.arp',
  };

  /** The C key routine takes what a pattern cell stores: the instrument number and the note byte. */
  protected override startKey(module: ArrayBuffer, midi: number): void {
    const bytes = new Uint8Array(module);
    const record = (i: number): Uint8Array => bytes.subarray(INSTRUMENT_TABLE + (i + 1) * 4, INSTRUMENT_TABLE + (i + 2) * 4);
    const exists = (i: number): boolean => i + 1 < INSTRUMENTS && record(i).some((b) => b !== 0);
    const own = this.instrumentNumber - 1;
    let index = exists(own) ? own : instrumentInModule(own, exists);
    // The standalone module's instrument 1 is a cut (its volume sequence holds only zeros), and a new instrument got that
    // number: it plays the next record that sounds. A song's own cut stays one.
    if (index !== null && !this.songModule()) {
      const sounds = (i: number): boolean => {
        const at = VOLUME_SEQUENCES + record(i)[0] * SEQUENCE_BYTES;
        return bytes.subarray(at, at + SEQUENCE_BYTES).some((b) => b !== 0);
      };
      for (let tries = 0; tries < INSTRUMENTS && !sounds(index ?? 0); tries++) index = instrumentInModule((index ?? 0) + 1, exists);
    }
    if (index === null) return;
    const [note] = encodeMajorTomCell({ note: midi - MIDI_OF_GRID_0, instrument: index + 1, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 });
    if (note) NuadeEngine.getInstance().keyOn(index + 1, note, this);
  }
}
