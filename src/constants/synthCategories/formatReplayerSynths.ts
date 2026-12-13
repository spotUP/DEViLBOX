import type { SynthType } from '@typedefs/instrument';
import type { SynthInfo, SynthCategoryId } from './types';

/**
 * Instruments of the per-format WASM replayers (the *WasmSynth types). The replayer
 * owns the song, so these play inside a loaded module of their format.
 * Only types whose replayer instrument synthesises (envelopes, arpeggio/vibrato tables, wave
 * sequencing, ...) are listed. Plain-PCM types (Dss, Gmc, Kdm, Oktalyzer, QuadraComposer, SoundFx,
 * Voices8: a sample with volume/finetune/loop only) are left out: a Sampler does the same.
 */
const replayer = (type: SynthType, name: string, description: string, bestFor: string[], categories: SynthCategoryId[]): SynthInfo => ({
  type, categories, name, shortName: name, description, bestFor, icon: 'Disc', color: 'text-text-muted',
});

const AMIGA = ['Amiga', 'Module editing'];
const PC = ['PC tracker', 'Module editing'];

export const formatReplayerSynthEntries: Record<string, SynthInfo> = {
  ActionamicsWasmSynth: replayer('ActionamicsWasmSynth', 'Actionamics Replayer', 'Actionamics Sound Tool instrument on the native replayer', AMIGA, ['chiptune-computer']),
  ActivisionProWasmSynth: replayer('ActivisionProWasmSynth', 'Activision Pro Replayer', 'Activision Pro (Martin Walker) instrument on the native replayer', AMIGA, ['chiptune-computer']),
  AxsWasmSynth: replayer('AxsWasmSynth', 'AXS Replayer', 'AXS (AXSF) song instrument on the native replayer', ['Module editing'], ['chiptune-computer']),
  BeRoTrackerWasmSynth: replayer('BeRoTrackerWasmSynth', 'BeRoTracker Replayer', 'BeRoTracker (.brt) instrument on the native replayer', PC, ['chiptune-computer']),
  BuzWasmSynth: replayer('BuzWasmSynth', 'Buzzic Replayer', 'Buzzic 1 / Buzzic 2 instrument on the native replayer', PC, ['chiptune-computer']),
  DavidWhittakerWasmSynth: replayer('DavidWhittakerWasmSynth', 'David Whittaker Replayer', 'David Whittaker song instrument on the native replayer', AMIGA, ['chiptune-computer']),
  FaceTheMusicWasmSynth: replayer('FaceTheMusicWasmSynth', 'Face The Music Replayer', 'Face The Music instrument on the native replayer', AMIGA, ['chiptune-computer']),
  FutureComposerWasmSynth: replayer('FutureComposerWasmSynth', 'Future Composer Replayer', 'Future Composer 1.3/1.4 instrument on the native replayer', AMIGA, ['chiptune-computer']),
  InStereo1WasmSynth: replayer('InStereo1WasmSynth', 'InStereo! 1.0 Replayer', 'InStereo! 1.0 instrument on the native replayer', AMIGA, ['chiptune-computer']),
  JxsWasmSynth: replayer('JxsWasmSynth', 'JayTrax Replayer', 'JayTrax song instrument on the native replayer', ['Chiptune', 'Module editing'], ['chiptune-computer']),
  MonotoneWasmSynth: replayer('MonotoneWasmSynth', 'MONOTONE Replayer', 'MONOTONE PC speaker tracker instrument on the native replayer', ['PC speaker', 'Module editing'], ['chiptune-computer']),
  PieceWasmSynth: replayer('PieceWasmSynth', 'Aquaplus P/ECE Replayer', 'Aquaplus P/ECE handheld music driver instrument on the native replayer', ['Handheld', 'Module editing'], ['chiptune-console']),
  ProTrekkrSynth: replayer('ProTrekkrSynth', 'ProTrekkr Synth', 'ProTrekkr / NoiseTrekker instrument (synth, sample splits) on the native replayer', PC, ['chiptune-computer']),
  RonKlarenWasmSynth: replayer('RonKlarenWasmSynth', 'Ron Klaren Replayer', 'Ron Klaren Sound Module instrument on the native replayer', AMIGA, ['chiptune-computer']),
  SoundControlWasmSynth: replayer('SoundControlWasmSynth', 'Sound Control Replayer', 'Sound Control instrument on the native replayer', AMIGA, ['chiptune-computer']),
  SoundFactory2WasmSynth: replayer('SoundFactory2WasmSynth', 'Sound Factory 2 Replayer', 'Sound Factory 2 instrument on the native replayer', AMIGA, ['chiptune-computer']),
  SoundMonWasmSynth: replayer('SoundMonWasmSynth', 'SoundMon Replayer', 'SoundMon (Brian Postma) instrument on the native replayer', AMIGA, ['chiptune-computer']),
  SynthesisWasmSynth: replayer('SynthesisWasmSynth', 'Synthesis Replayer', 'Synthesis instrument on the native replayer', AMIGA, ['chiptune-computer']),
  T0astWasmSynth: replayer('T0astWasmSynth', 'T0ast Replayer', 'The 0ok Amazing Synth Tracker instrument on the native replayer', ['Chiptune', 'Module editing'], ['chiptune-computer']),
  VoodooWasmSynth: replayer('VoodooWasmSynth', 'Voodoo Supreme Synthesizer Replayer', 'Voodoo Supreme Synthesizer instrument on the native replayer', AMIGA, ['chiptune-computer']),
};
