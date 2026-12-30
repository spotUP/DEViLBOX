/**
 * The synth browser's categories are built from each SYNTH_INFO entry's `categories` field
 * (owner 2026-12-09: the hand-written list kept missing new synths, e.g. Amiga Narrator).
 */
import { describe, it, expect } from 'vitest';
import { SYNTH_CATEGORIES, SYNTH_INFO } from '../synthCategories';
import { UNCATALOGED_NAMES } from '../synthCategories/helpers';
import type { SynthType } from '../../types/instrument/base';

/** Category membership of the hand-written SYNTH_CATEGORIES list before it was derived (after e70112ca50). */
const HAND_WRITTEN_MEMBERSHIP: Record<string, string[]> = {
  'bass': ['MonoSynth', 'Sid303', 'TB303', 'WobbleBass'],
  'lead': ['ChipSynth', 'DuoSynth', 'FMSynth', 'FaustFlute', 'FormantSynth', 'ModularSynth', 'PWMSynth', 'PluckSynth', 'SuperSaw', 'Synth', 'ToneAM', 'V2'],
  'drums': ['DrumKit', 'DrumMachine', 'Geonkick', 'LemusDrumulator', 'LemusHR16', 'LemusHR16B', 'LemusR100', 'LemusRY30', 'LemusSP12', 'LemusTR606', 'LemusTR707', 'LemusTR808', 'LemusTR909', 'MAMETR707', 'MembraneSynth', 'MetalSynth', 'NoiseSynth', 'OberheimDMX', 'Synare', 'TR808', 'TR909', 'UpRoughSoftsynth', 'UpRoughTing'],
  'speech': ['DECtalk', 'MAMEHC55516', 'MAMEMEA8000', 'MAMES14001A', 'MAMESP0250', 'MAMETMS5220', 'MAMEVLM5030', 'MAMEVotrax', 'Narrator', 'PinkTrombone', 'Sam', 'V2Speech'],
  'pads': ['GranularSynth', 'HarmonicSynth', 'PolySynth', 'StringMachine', 'V2', 'Wavetable'],
  'dub': ['CrushBass', 'DubSiren', 'OscBass', 'RadioRiser', 'SonarPing', 'SpaceLaser', 'SubSwell', 'Synare', 'V2'],
  'vintage': ['DX7', 'MAMEUPD931', 'OpenWurli', 'Organ', 'TinySynth'],
  'samples': ['ChiptuneModule', 'MusicLineSynth', 'Player', 'Sampler', 'UpRoughTing'],
  'plugins': ['WAM'],
  'fx': ['DubSiren'],
  'furnace': ['Furnace', 'FurnaceAMIGA', 'FurnaceAY', 'FurnaceAY8930', 'FurnaceBUBBLE', 'FurnaceC140', 'FurnaceDAVE', 'FurnaceES5506', 'FurnaceESFM', 'FurnaceFDS', 'FurnaceGA20', 'FurnaceGB', 'FurnaceGBA', 'FurnaceK007232', 'FurnaceK053260', 'FurnaceLynx', 'FurnaceMMC5', 'FurnaceMSM5232', 'FurnaceMSM6258', 'FurnaceMULTIPCM', 'FurnaceN163', 'FurnaceNAMCO', 'FurnaceNDS', 'FurnaceNES', 'FurnaceOKI', 'FurnaceOPL', 'FurnaceOPL4', 'FurnaceOPLL', 'FurnaceOPM', 'FurnaceOPN', 'FurnaceOPN2203', 'FurnaceOPNA', 'FurnaceOPNB', 'FurnaceOPNBB', 'FurnaceOPZ', 'FurnacePCE', 'FurnacePCMDAC', 'FurnacePCSPKR', 'FurnacePET', 'FurnacePOKEMINI', 'FurnacePOKEY', 'FurnacePONG', 'FurnacePOWERNOISE', 'FurnacePSG', 'FurnacePV1000', 'FurnaceQSOUND', 'FurnaceRF5C68', 'FurnaceSAA', 'FurnaceSCC', 'FurnaceSCVTONE', 'FurnaceSEGAPCM', 'FurnaceSID3', 'FurnaceSID6581', 'FurnaceSID8580', 'FurnaceSM8521', 'FurnaceSNES', 'FurnaceSU', 'FurnaceSUPERVISION', 'FurnaceSWAN', 'FurnaceT6W28', 'FurnaceTED', 'FurnaceTIA', 'FurnaceUPD1771', 'FurnaceVB', 'FurnaceVERA', 'FurnaceVIC', 'FurnaceVRC6', 'FurnaceVRC7', 'FurnaceX1_010', 'FurnaceY8950', 'FurnaceYMZ280B', 'FurnaceZXBEEPER'],
  'chiptune-fm': ['FurnaceESFM', 'FurnaceOPL', 'FurnaceOPL4', 'FurnaceOPLL', 'FurnaceOPM', 'FurnaceOPN', 'FurnaceOPN2203', 'FurnaceOPNA', 'FurnaceOPNB', 'FurnaceOPNBB', 'FurnaceOPZ', 'FurnaceVRC7', 'FurnaceY8950'],
  'chiptune-console': ['FurnaceFDS', 'FurnaceGB', 'FurnaceGBA', 'FurnaceLynx', 'FurnaceMMC5', 'FurnaceN163', 'FurnaceNDS', 'FurnaceNES', 'FurnacePCE', 'FurnacePOKEMINI', 'FurnacePSG', 'FurnaceSNES', 'FurnaceSWAN', 'FurnaceVB', 'FurnaceVRC6', 'PieceWasmSynth'],
  'chiptune-computer': ['AProSysSynth', 'ActionamicsWasmSynth', 'ActivisionProWasmSynth', 'AxsWasmSynth', 'BeRoTrackerWasmSynth', 'BuzWasmSynth', 'Cinter4Synth', 'DavidWhittakerSynth', 'DavidWhittakerWasmSynth', 'DeltaMusic1Synth', 'DeltaMusic2Synth', 'DigMugSynth', 'FCSynth', 'FaceTheMusicWasmSynth', 'FredSynth', 'FurnaceAMIGA', 'FurnaceAY', 'FurnaceAY8930', 'FurnaceDAVE', 'FurnacePCSPKR', 'FurnacePET', 'FurnacePOKEY', 'FurnaceSAA', 'FurnaceSCC', 'FurnaceSID3', 'FurnaceSID6581', 'FurnaceSID8580', 'FurnaceTED', 'FurnaceTIA', 'FurnaceVERA', 'FurnaceVIC', 'FurnaceZXBEEPER', 'FutureComposerWasmSynth', 'FuturePlayerSynth', 'GTUltraSynth', 'GlueMonSynth', 'HippelCoSoSynth', 'HippelStSynth', 'HivelySynth', 'InStereo1Synth', 'InStereo1WasmSynth', 'InStereo2Synth', 'JamCrackerSynth', 'JxsWasmSynth', 'KlysSynth', 'LMESynth', 'MajorTomSynth', 'MaxTraxSynth', 'MedleySynth', 'MonotoneWasmSynth', 'OctaMEDSynth', 'PreTrackerSynth', 'ProTrekkrSynth', 'RobHubbardSynth', 'RonKlarenWasmSynth', 'SawteethSynth', 'Sid303', 'SidMon1Synth', 'SidMonSynth', 'SonicArrangerSynth', 'SonixSynth', 'SoundControlWasmSynth', 'SoundFactory2WasmSynth', 'SoundMonSynth', 'SoundMonWasmSynth', 'StartrekkerAMSynth', 'SteveTurnerSynth', 'SunTronicSynth', 'SymphonieSynth', 'SynTrackerSynth', 'SynthesisWasmSynth', 'T0astWasmSynth', 'TFMXSynth', 'UADESynth', 'VoodooWasmSynth'],
  'chiptune-arcade': ['FurnaceBUBBLE', 'FurnaceC140', 'FurnaceES5506', 'FurnaceGA20', 'FurnaceK007232', 'FurnaceK053260', 'FurnaceMSM5232', 'FurnaceMSM6258', 'FurnaceMULTIPCM', 'FurnaceNAMCO', 'FurnaceOKI', 'FurnaceQSOUND', 'FurnaceRF5C68', 'FurnaceSEGAPCM', 'FurnaceX1_010', 'FurnaceYMZ280B'],
  'chiptune-other': ['Furnace', 'FurnacePCMDAC', 'FurnacePONG', 'FurnacePOWERNOISE', 'FurnacePV1000', 'FurnaceSCVTONE', 'FurnaceSM8521', 'FurnaceSU', 'FurnaceSUPERVISION', 'FurnaceT6W28', 'FurnaceUPD1771'],
  'buzzmachines': ['Buzz3o3', 'Buzz3o3DF', 'Buzz4FM2F', 'BuzzDTMF', 'BuzzDynamite6', 'BuzzFreqBomb', 'BuzzKick', 'BuzzKickXP', 'BuzzM3', 'BuzzM4', 'BuzzNoise', 'BuzzTrilok', 'Buzzmachine'],
  'mame-synths': ['CEM3394', 'CZ101', 'D50', 'MAMECMI', 'MAMEDOC', 'MAMEES5503', 'MAMEFZPCM', 'MAMEKS0164', 'MAMEPS1SPU', 'MAMERSA', 'MAMERolandGP', 'MAMESWP00', 'MAMESWP30', 'MAMEUPD933', 'MAMEVASynth', 'MAMEVFX', 'MAMEYMF271', 'MAMEYMOPQ', 'MAMEZSG2', 'SCSP'],
  'mame-arcade': ['MAMEASC', 'MAMEAstrocade', 'MAMEC352', 'MAMEICS2115', 'MAMEK054539', 'MAMEMSM5232', 'MAMERF5C400', 'MAMESN76477', 'MAMESNKWave', 'MAMETIA', 'MAMETMS36XX', 'MAMEZSG2'],
  'juce-synths': ['Aeolus', 'CalfMono', 'FluidSynth', 'LemusMinimoog', 'LemusMs20', 'LemusProOne', 'LemusSH101', 'LemusTB303', 'Matrix1000', 'MdaDX10', 'MdaEPiano', 'MdaJX10', 'RaffoSynth', 'RetroDX7', 'SetBfree', 'Sfizz', 'SunVoxSynth', 'SynthV1', 'TalNoizeMaker', 'ToneAM', 'ZynAddSubFX'],
  'open-firmware': ['Atek303', 'Bass303', 'Braids', 'Chordism', 'DfdAcid', 'Dubplate', 'Elements', 'Fm1Amb', 'Fm1Dub', 'KWasub', 'Lace', 'LoafBreaker', 'MiniTone303', 'Monk', 'Plaits', 'Rings', 'Tulle', 'VibeHost'],
  'scripted': ['SuperCollider'],
  'vstbridge': ['Amsynth', 'Helm', 'Melodica', 'Monique', 'OBXf', 'Odin2', 'Sorcer', 'Surge', 'TonewheelOrgan', 'VL1', 'Vital'],
  'demoscene': ['OidosSynth', 'TunefishSynth', 'V2', 'V2Speech', 'WaveSabreAdultery', 'WaveSabreFalcon', 'WaveSabreSlaughter'],
  'retromulator': ['DX7', 'OPL3', 'OpenWurli', 'ReRebirth303', 'ReRebirth808', 'ReRebirth909'],
};

/** Left out of the browser on purpose: song-only players, bridge-only, file players. */
const HIDDEN = ['C64SID', 'EupminiSynth', 'FurnaceC64', 'Kontakt', 'MAMESWP20', 'SF2Synth', 'Sc68Synth', 'SidMon2Synth', 'SunVoxModular'];

const keyOf = (info: object): string => Object.keys(SYNTH_INFO).find((k) => SYNTH_INFO[k] === info) ?? '?';

describe('synth browser categories derived from SYNTH_INFO', () => {
  it('keeps every category and its membership from the hand-written list', () => {
    const derived = Object.fromEntries(SYNTH_CATEGORIES.map((c) => [c.id, c.synths.map(keyOf).sort()]));
    expect(derived).toEqual(HAND_WRITTEN_MEMBERSHIP);
    expect(SYNTH_CATEGORIES.map((c) => c.id)).toEqual(Object.keys(HAND_WRITTEN_MEMBERSHIP));
  });

  it('lists every synth in a category unless it is explicitly hidden', () => {
    const listed = new Set(SYNTH_CATEGORIES.flatMap((c) => c.synths.map(keyOf)));
    const unlisted = Object.keys(SYNTH_INFO).filter((k) => !listed.has(k)).sort();
    expect(unlisted).toEqual(HIDDEN);
    expect(unlisted.filter((k) => SYNTH_INFO[k].categories.length > 0)).toEqual([]);
  });

  it('lists Amiga Narrator under Speech & Voice', () => {
    expect(SYNTH_CATEGORIES.find((c) => c.id === 'speech')?.synths.map((s) => s.type)).toContain('Narrator');
  });

  it('lists the per-voice synths of song formats and the dub voices (owner 2026-12-20: "there is no synth called medley")', () => {
    const listed = new Set(SYNTH_CATEGORIES.flatMap((c) => c.synths.map((s) => s.type)));
    const perVoice: SynthType[] = ['MedleySynth', 'AProSysSynth', 'LMESynth', 'GlueMonSynth', 'MajorTomSynth', 'SynTrackerSynth', 'SunTronicSynth', 'OscBass', 'CrushBass', 'SonarPing', 'RadioRiser', 'SubSwell'];
    expect(perVoice.filter((t) => !listed.has(t))).toEqual([]);
  });

  it('keeps only types the browser leaves out in the uncataloged names (each with a reason in helpers.ts)', () => {
    const uncataloged = Object.keys(UNCATALOGED_NAMES);
    expect(uncataloged.filter((t) => t in SYNTH_INFO)).toEqual([]);
    expect(uncataloged).toHaveLength(51);
  });
});
