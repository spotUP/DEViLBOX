/**
 * Default Furnace instrument config for a synth type. Pure data: kept out of FurnaceChipSynthFactory (which imports
 * FurnaceSynth and the chip engines) so the stores can ask for a default without loading every synth class.
 */
import { DEFAULT_FURNACE } from '@/types/instrument';

export function getDefaultFurnaceConfig(synthType: string): import('@typedefs/instrument').FurnaceConfig | undefined {
  // Map synth type to chip ID
  const chipTypeMap: Record<string, number> = {
    'FurnaceOPN': 0, 'FurnaceOPM': 1, 'FurnaceOPL': 2, 'FurnacePSG': 3,
    'FurnaceNES': 4, 'FurnaceGB': 5, 'FurnacePCE': 6, 'FurnaceSCC': 7,
    'FurnaceN163': 8, 'FurnaceVRC6': 9, 'FurnaceC64': 10, 'FurnaceOPLL': 11,
    'FurnaceAY': 12, 'FurnaceOPNA': 13, 'FurnaceOPNB': 14, 'FurnaceTIA': 15,
    'FurnaceFDS': 16, 'FurnaceMMC5': 17, 'FurnaceSAA': 18, 'FurnaceSWAN': 19,
    'FurnaceOKI': 20, 'FurnaceES5506': 21, 'FurnaceOPZ': 22, 'FurnaceY8950': 23,
    'FurnaceSNES': 24, 'FurnaceLynx': 25, 'FurnaceOPL4': 26, 'FurnaceSEGAPCM': 27,
    'FurnaceYMZ280B': 28, 'FurnaceRF5C68': 29, 'FurnaceGA20': 30, 'FurnaceC140': 31,
    'FurnaceQSOUND': 32, 'FurnaceVIC': 33, 'FurnaceTED': 34, 'FurnaceSUPERVISION': 35,
    'FurnaceVERA': 36, 'FurnaceSM8521': 37, 'FurnaceBUBBLE': 38,
    'FurnaceK007232': 39, 'FurnaceK053260': 40, 'FurnaceX1_010': 41,
    'FurnaceUPD1771': 42, 'FurnaceT6W28': 43, 'FurnaceVB': 44,
    // A VRC7 is an OPLL, and a SID3 carries the SID number of its presets; its instrument type tells them apart.
    'FurnaceVRC7': 11, 'FurnaceSID3': 10,
    'FurnaceSID6581': 45, 'FurnaceSID8580': 46,
    // NEW Chips (47-72)
    'FurnaceOPN2203': 47, 'FurnaceOPNBB': 48, 'FurnaceESFM': 49,
    'FurnaceAY8930': 50, 'FurnaceNDS': 51, 'FurnaceGBA': 52,
    'FurnacePOKEMINI': 54, 'FurnaceNAMCO': 55, 'FurnacePET': 56,
    'FurnacePOKEY': 57, 'FurnaceMSM6258': 58, 'FurnaceMSM5232': 59,
    'FurnaceMULTIPCM': 60, 'FurnaceAMIGA': 61, 'FurnacePCSPKR': 62,
    'FurnacePONG': 63, 'FurnacePV1000': 64, 'FurnaceDAVE': 65,
    'FurnaceSU': 66, 'FurnacePOWERNOISE': 68,
    'FurnaceZXBEEPER': 69, 'FurnaceSCVTONE': 71, 'FurnacePCMDAC': 72,
    'Furnace': 0, // Default to OPN
  };

  const chipType = chipTypeMap[synthType];
  if (chipType === undefined) return undefined;

  // Use DEFAULT_FURNACE as base (has good FM operator settings)
  // Then override with the correct chip type
  const config: import('@typedefs/instrument').FurnaceConfig = {
    ...DEFAULT_FURNACE,
    chipType,
    // Deep copy operators to avoid mutation
    operators: DEFAULT_FURNACE.operators.map(op => ({ ...op })),
  };

  // OPL and OPLL play two operators. DEFAULT_FURNACE is OPN-shaped (four operators, the
  // first carrier at TL 50): on an OPL chip that is a quiet carrier, -35 dB against a
  // properly set 2-op patch.
  if (chipType === 2 || chipType === 23 || chipType === 26 || chipType === 11) {
    config.ops = 2;
    config.algorithm = 0;
    config.feedback = 4;
    config.operators = [
      { ...DEFAULT_FURNACE.operators[0], mult: 2, tl: 30, ar: 15, dr: 4, d2r: 0, sl: 4, rr: 8 },
      { ...DEFAULT_FURNACE.operators[1], mult: 1, tl: 0, ar: 15, dr: 6, d2r: 0, sl: 2, rr: 8 },
    ];
    config.opMacros = [{}, {}];
  }

  // ESFM has no algorithm and no feedback register: each operator sets its own output level and
  // modulation input. Values of Furnace's own new ESFM instrument (nullInsESFM, engine/song.h).
  if (chipType === 49) {
    const base = { ...DEFAULT_FURNACE.operators[0], enabled: true, ar: 15, d2r: 0, dt: 0, am: false };
    config.algorithm = 0;
    config.feedback = 0;
    config.operators = [
      { ...base, mult: 5, tl: 42, dr: 3, sl: 15, rr: 3 },
      { ...base, mult: 1, tl: 18, dr: 3, sl: 15, rr: 4 },
      { ...base, mult: 1, tl: 48, dr: 2, sl: 11, rr: 1, sus: true },
      { ...base, mult: 1, tl: 0, dr: 3, sl: 15, rr: 9 },
    ];
    config.esfm = {
      noise: 0,
      operators: config.operators.map((op, i) => ({
        ...op, delay: 0, outLvl: i === 3 ? 7 : 0, modIn: i === 0 ? 4 : 7, left: true, right: true,
        ct: 0, dt: i % 2 === 0 ? 2 : -3, fixed: false, fixedFreq: 0,
      })),
    };
  }

  // Add chip-specific defaults
  if (synthType === 'FurnaceC64' || synthType === 'FurnaceSID6581' || synthType === 'FurnaceSID8580') {
    config.c64 = {
      triOn: false, sawOn: true, pulseOn: false, noiseOn: false,
      a: 0, d: 8, s: 12, r: 6,
      duty: 2048,
      ringMod: false, oscSync: false,
      toFilter: false, initFilter: false,
      filterCutoff: 1024, filterResonance: 8,
      filterLP: true, filterBP: false, filterHP: false,
      filterCh3Off: false,
    };
  }
  if (synthType === 'FurnaceSID3') {
    config.divInsType = 66; // DIV_INS_SID3
    config.sid3 = {
      triOn: false, sawOn: true, pulseOn: false, noiseOn: false, specialWaveOn: false, specialWave: 0,
      a: 0, d: 64, s: 200, sr: 0, r: 40, mixMode: 0, duty: 32768, dutyIsAbs: true, resetDuty: false,
      ringMod: false, oscSync: false, phaseMod: false, ringModSource: 0, syncSource: 0, phaseModSource: 0,
      oneBitNoise: false, separateNoisePitch: false, doWavetable: false, phaseInv: 0, feedback: 0, filters: [],
    };
  }
  // Sustain on both operators, as in Furnace's own OPLL default (nullInsOPLL, song.h): without it a held key dies away.
  if (synthType === 'FurnaceOPLL' || synthType === 'FurnaceVRC7') config.operators = config.operators.map((op) => ({ ...op, ssg: 8 }));
  // The Mikey is silent until a duty macro writes its feedback register (lynx.cpp). The upload adds one to an empty
  // macro list; here the editor and a saved file have it too.
  if (synthType === 'FurnaceLynx') config.macros = [{ code: 2, type: 2, data: [1], loop: -1, release: -1, mode: 0 }];

  return config;
}
