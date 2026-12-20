/**
 * AProSysSynth.ts - the keyboard voice of an AProSys (.aps) instrument that makes its own sound.
 *
 * Such an instrument has no plain sample to hand to a sampler: every tick the player builds a wave from four
 * envelopes, or moves a window over a sample (aprosys.c, ApsSampleKind 3, 4 and 5). A key therefore starts the
 * instrument on a second AProSys player that the nuade worklet holds on the song's module with every voice parked
 * (nuade-wasm patch 0009). The key order and the output hold are MedleySynth's.
 */
import { useFormatStore } from '@/stores/useFormatStore';
import { NuadeEngine } from '@/engine/nuade/NuadeEngine';
import { MedleySynth } from '@/engine/medley/MedleySynth';
import { isAProSysModule } from '@/lib/import/formats/AProSysParser';

/** The player's period table starts at 1710, so period 428 (C-2, MIDI 36) is its entry 24. */
const PERIOD_INDEX_OF_MIDI_0 = -12;

export class AProSysSynth extends MedleySynth {
  override readonly name: string = 'AProSysSynth';

  /** The loaded song's module: AProSys plays on UADE unless the user picked nuade. Null when the song is another format. */
  protected override async loadKeyModule(): Promise<ArrayBuffer | null> {
    const { uadeEditableFileData, nuadeFileData } = useFormatStore.getState();
    const module = [uadeEditableFileData, nuadeFileData].find((b) => b && isAProSysModule(new Uint8Array(b)));
    if (!module) return null;
    await NuadeEngine.getInstance().keyLoad(module, 'aprosys', 'song.aps');
    return module;
  }

  protected override startKey(_module: ArrayBuffer, midi: number): void {
    NuadeEngine.getInstance().keyOn(this.instrumentNumber - 1, midi + PERIOD_INDEX_OF_MIDI_0);
  }
}
