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

export class MajorTomSynth extends NuadeSongKeySynth {
  override readonly name: string = 'MajorTomSynth';
  protected readonly format: NuadeKeyFormat = {
    playerId: 'majortom', fileName: 'song.arp', isModule: isMajorTomFormat,
    standaloneUrl: '/data/songs/major-tom/pseudofever.arp',
  };

  /** The C key routine takes what a pattern cell stores: the instrument number and the note byte. */
  protected override startKey(module: ArrayBuffer, midi: number): void {
    const bytes = new Uint8Array(module);
    const exists = (i: number): boolean => bytes.subarray(INSTRUMENT_TABLE + (i + 1) * 4, INSTRUMENT_TABLE + (i + 2) * 4).some((b) => b !== 0);
    const own = this.instrumentNumber - 1;
    const index = exists(own) ? own : instrumentInModule(own, exists);
    if (index === null) return;
    const [note] = encodeMajorTomCell({ note: midi - MIDI_OF_GRID_0, instrument: index + 1, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 });
    if (note) NuadeEngine.getInstance().keyOn(index + 1, note, this);
  }
}
