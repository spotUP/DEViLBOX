import type { SynthType } from '@typedefs/instrument';
import type { SynthInfo } from './types';

/**
 * Instruments of the per-format WASM replayers (the *WasmSynth types). The replayer
 * owns the song, so these play inside a loaded module of their format.
 */
const replayer = (type: SynthType, name: string, description: string, bestFor: string[]): SynthInfo => ({
  type, name, shortName: name, description, bestFor, icon: 'Disc', color: 'text-text-muted',
});

const AMIGA = ['Amiga', 'Module editing'];
const PC = ['PC tracker', 'Module editing'];

export const formatReplayerSynthEntries: Record<string, SynthInfo> = {
  ActionamicsWasmSynth: replayer('ActionamicsWasmSynth', 'Actionamics Replayer', 'Actionamics Sound Tool instrument on the native replayer', AMIGA),
  ActivisionProWasmSynth: replayer('ActivisionProWasmSynth', 'Activision Pro Replayer', 'Activision Pro (Martin Walker) instrument on the native replayer', AMIGA),
  AxsWasmSynth: replayer('AxsWasmSynth', 'AXS Replayer', 'AXS (AXSF) song instrument on the native replayer', ['Module editing']),
  BeRoTrackerWasmSynth: replayer('BeRoTrackerWasmSynth', 'BeRoTracker Replayer', 'BeRoTracker (.brt) instrument on the native replayer', PC),
  BuzWasmSynth: replayer('BuzWasmSynth', 'Buzzic Replayer', 'Buzzic 1 / Buzzic 2 instrument on the native replayer', PC),
  DavidWhittakerWasmSynth: replayer('DavidWhittakerWasmSynth', 'David Whittaker Replayer', 'David Whittaker song instrument on the native replayer', AMIGA),
  DssWasmSynth: replayer('DssWasmSynth', 'Digital Sound Studio Replayer', 'Digital Sound Studio instrument on the native replayer', AMIGA),
  FaceTheMusicWasmSynth: replayer('FaceTheMusicWasmSynth', 'Face The Music Replayer', 'Face The Music instrument on the native replayer', AMIGA),
  FutureComposerWasmSynth: replayer('FutureComposerWasmSynth', 'Future Composer Replayer', 'Future Composer 1.3/1.4 instrument on the native replayer', AMIGA),
  GmcWasmSynth: replayer('GmcWasmSynth', 'Game Music Creator Replayer', 'Game Music Creator instrument on the native replayer', AMIGA),
  InStereo1WasmSynth: replayer('InStereo1WasmSynth', 'InStereo! 1.0 Replayer', 'InStereo! 1.0 instrument on the native replayer', AMIGA),
  JxsWasmSynth: replayer('JxsWasmSynth', 'JayTrax Replayer', 'JayTrax song instrument on the native replayer', ['Chiptune', 'Module editing']),
  KdmWasmSynth: replayer('KdmWasmSynth', 'Ken Silverman KDM Replayer', 'Ken Silverman KDM (Build engine music) instrument on the native replayer', PC),
  MonotoneWasmSynth: replayer('MonotoneWasmSynth', 'MONOTONE Replayer', 'MONOTONE PC speaker tracker instrument on the native replayer', ['PC speaker', 'Module editing']),
  OktalyzerWasmSynth: replayer('OktalyzerWasmSynth', 'Oktalyzer Replayer', 'Oktalyzer 8-channel instrument on the native replayer', AMIGA),
  PieceWasmSynth: replayer('PieceWasmSynth', 'Aquaplus P/ECE Replayer', 'Aquaplus P/ECE handheld music driver instrument on the native replayer', ['Handheld', 'Module editing']),
  QuadraComposerWasmSynth: replayer('QuadraComposerWasmSynth', 'QuadraComposer Replayer', 'QuadraComposer instrument on the native replayer', AMIGA),
  RonKlarenWasmSynth: replayer('RonKlarenWasmSynth', 'Ron Klaren Replayer', 'Ron Klaren Sound Module instrument on the native replayer', AMIGA),
  SoundControlWasmSynth: replayer('SoundControlWasmSynth', 'Sound Control Replayer', 'Sound Control instrument on the native replayer', AMIGA),
  SoundFactory2WasmSynth: replayer('SoundFactory2WasmSynth', 'Sound Factory 2 Replayer', 'Sound Factory 2 instrument on the native replayer', AMIGA),
  SoundFxWasmSynth: replayer('SoundFxWasmSynth', 'SoundFX Replayer', 'SoundFX instrument on the native replayer', AMIGA),
  SoundMonWasmSynth: replayer('SoundMonWasmSynth', 'SoundMon Replayer', 'SoundMon (Brian Postma) instrument on the native replayer', AMIGA),
  SynthesisWasmSynth: replayer('SynthesisWasmSynth', 'Synthesis Replayer', 'Synthesis instrument on the native replayer', AMIGA),
  T0astWasmSynth: replayer('T0astWasmSynth', 'T0ast Replayer', 'The 0ok Amazing Synth Tracker instrument on the native replayer', ['Chiptune', 'Module editing']),
  Voices8WasmSynth: replayer('Voices8WasmSynth', '8 Voices Replayer', '8 Voices (Shining, 1989) instrument on the replayer transcribed from the editor', ['Module editing']),
  VoodooWasmSynth: replayer('VoodooWasmSynth', 'Voodoo Supreme Synthesizer Replayer', 'Voodoo Supreme Synthesizer instrument on the native replayer', AMIGA),
};
