/**
 * songInstrumentParams.ts - an edit of a song instrument to the replayer that plays the song. The panels send their
 * own knobs; a MIDI controller and an automation lane have only the instrument, so its edit is sent from here.
 */
import type { InstrumentConfig } from '@/types/instrument';
import type { SoundMonConfig } from '@/types/instrument/exotic';
import { useFormatStore } from '@/stores/useFormatStore';
import { DeltaMusic1Engine } from '../deltamusic1/DeltaMusic1Engine';
import { deltaMusic1Params } from '../deltamusic1/deltaMusic1Params';
import { DeltaMusic2Engine } from '../deltamusic2/DeltaMusic2Engine';
import { deltaMusic2Params } from '../deltamusic2/deltaMusic2Params';
import { DigMugEngine } from '../digmug/DigMugEngine';
import { digMugParams } from '../digmug/digMugParams';
import { InStereo1Engine } from '../instereo1/InStereo1Engine';
import { inStereo1Params } from '../instereo1/inStereo1Params';
import { InStereo2Engine } from '../instereo2/InStereo2Engine';
import { inStereo2Params } from '../instereo2/inStereo2Params';
import { SonicArrangerEngine } from '../sonic-arranger/SonicArrangerEngine';
import { SoundMonEngine } from '../soundmon/SoundMonEngine';
import { changedParams } from './heldKeyEdits';

interface SongFormat {
  engine: { hasInstance(): boolean; getInstance(): { setInstrumentParam(instrument: number, param: string, value: number): void } };
  params(inst: InstrumentConfig): Record<string, unknown>;
  /** The instrument's number in the song, from 1, where it is not its id. */
  number?(inst: InstrumentConfig): number | undefined;
  /** The song this replayer plays; SoundMon also plays the key of an instrument that is in no song. */
  loaded(): unknown;
}
const file = (key: 'deltaMusic1FileData' | 'deltaMusic2FileData' | 'inStereo1FileData' | 'inStereo2FileData' | 'digMugFileData' | 'sonicArrangerFileData') =>
  () => useFormatStore.getState()[key];

/** As the SoundMon panel names them. */
const soundMonParams = (c: SoundMonConfig | undefined): Record<string, unknown> => c ? {
  volume: c.volume, lfoSpeed: c.vibratoSpeed, lfoDepth: c.vibratoDepth, lfoDelay: c.vibratoDelay, adsrSpeed: c.attackSpeed, egSpeed: c.waveSpeed,
} : {};

const FORMATS: Partial<Record<string, SongFormat>> = {
  DeltaMusic1Synth: { engine: DeltaMusic1Engine, params: (i) => deltaMusic1Params(i.deltaMusic1), loaded: file('deltaMusic1FileData') },
  DeltaMusic2Synth: { engine: DeltaMusic2Engine, params: (i) => deltaMusic2Params(i.deltaMusic2), loaded: file('deltaMusic2FileData') },
  InStereo1Synth: { engine: InStereo1Engine, params: (i) => inStereo1Params(i.inStereo1), loaded: file('inStereo1FileData') },
  InStereo2Synth: { engine: InStereo2Engine, params: (i) => inStereo2Params(i.inStereo2), number: (i) => i.inStereo2?.instrumentNumber, loaded: file('inStereo2FileData') },
  DigMugSynth: { engine: DigMugEngine, params: (i) => digMugParams(i.digMug, true), number: (i) => i.digMug?.sampleIndex, loaded: file('digMugFileData') },
  SonicArrangerSynth: { engine: SonicArrangerEngine, params: (i) => ({ ...i.sonicArranger }), loaded: file('sonicArrangerFileData') },
  SoundMonSynth: { engine: SoundMonEngine, params: (i) => soundMonParams(i.soundMon), loaded: () => true },
};

/** Sends what differs between `prev` and `inst` to the song's own instrument. */
export function sendEditToSong(prev: InstrumentConfig, inst: InstrumentConfig): void {
  const format = FORMATS[inst.synthType];
  if (!format || !format.loaded() || !format.engine.hasInstance()) return;
  const index = (format.number?.(inst) ?? inst.id) - 1;
  if (index < 0) return;
  const before = format.params(prev);
  for (const [param, value] of Object.entries(changedParams(before, format.params(inst)))) {
    // Digital Mugician: naming another wave is not drawing it.
    if (inst.synthType !== 'DigMugSynth' || param in before) format.engine.getInstance().setInstrumentParam(index, param, value as number);
  }
}
