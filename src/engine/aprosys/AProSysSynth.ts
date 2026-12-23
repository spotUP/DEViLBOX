/**
 * AProSysSynth.ts - the keyboard voice of an AProSys (.aps) instrument that makes its own sound.
 *
 * Such an instrument has no plain sample to hand to a sampler: every tick the player builds a wave from four
 * envelopes, or moves a window over a sample (aprosys.c, ApsSampleKind 3, 4 and 5). See NuadeSongKeySynth
 * (nuade-wasm patch 0009).
 *
 * As in SynTrackerSynth, a key writes the instruments' edited configs into a copy of the module and plays that copy.
 */
import type { InstrumentConfig } from '@/types/instrument';
import { getInstrumentStoreRef } from '@/stores/storeAccess';
import { NuadeEngine } from '@/engine/nuade/NuadeEngine';
import { NuadeSongKeySynth, instrumentInModule, type NuadeKeyFormat } from '@/engine/nuade/NuadeSongKeySynth';
import { aProSysWaveShift, decodeAProSysInstrument, isAProSysModule, writeAProSysInstruments } from '@/lib/import/formats/AProSysParser';

/** The player's period table starts at 1710, so period 428 (C-2, MIDI 36) is its entry 24. */
const PERIOD_INDEX_OF_MIDI_0 = -12;

/** The last edited copy: the engine skips a module it has already opened by buffer identity. */
let lastEdited: ArrayBuffer | null = null;

const sameBytes = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((v, i) => v === b[i]);

export class AProSysSynth extends NuadeSongKeySynth {
  override readonly name: string = 'AProSysSynth';
  protected readonly format: NuadeKeyFormat = {
    playerId: 'aprosys',
    fileName: 'song.aps',
    isModule: isAProSysModule,
    standaloneUrl: '/data/songs/aprosys/action.aps',
  };

  protected override keyBytes(module: ArrayBuffer): ArrayBuffer {
    const original = new Uint8Array(module);
    const edited = original.slice();
    writeAProSysInstruments(original, edited, (getInstrumentStoreRef().getState() as { instruments: InstrumentConfig[] }).instruments);
    if (sameBytes(edited, original)) return module;
    if (!lastEdited || !sameBytes(edited, new Uint8Array(lastEdited))) lastEdited = edited.buffer;
    return lastEdited;
  }

  /** The key plays the pitch of its name, as the grid names it: a short wave sounds octaves above its period's name. */
  protected override startKey(module: ArrayBuffer, midi: number): void {
    const bytes = new Uint8Array(module);
    const number = instrumentInModule(this.instrumentNumber - 1, (i) => decodeAProSysInstrument(bytes, i) !== null);
    if (number === null) return;
    const config = decodeAProSysInstrument(bytes, number);
    const index = midi + PERIOD_INDEX_OF_MIDI_0 - (config ? aProSysWaveShift(config) : 0);
    if (index < 0) return; // below the player's lowest period: no such note
    NuadeEngine.getInstance().keyOn(number, index, this);
  }
}
