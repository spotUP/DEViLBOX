/**
 * Start sounds for the dead-control probe. The default Furnace instruments leave out the records most editor sections
 * write (chip record, waves, wave synth, macros), so those controls were never measured. Each sound holds the records
 * its controls need to be heard, with the values the editor can write.
 */
import type { FurnaceConfig, FurnaceMacro, FurnaceSID3Config, FurnaceSID3Filter, FurnaceWaveSynthConfig } from '@typedefs/instrument';

export interface FurnaceEditorSound {
  name: string;
  furnace: Partial<FurnaceConfig>;
  /** Path under `furnace`, and the values to write there. */
  controls: Array<[string, unknown[]]>;
  /** Let the first note go this early, to hear release settings. */
  releaseAt?: number;
}

const macro = (code: number, data: number[], loop = -1): FurnaceMacro => ({ code, type: 0, data, loop, release: -1, mode: 0 });
/** One control per macro type of the chip: adding that macro to a sound without macros. */
const addMacros = (steps: Record<number, number[]>): Array<[string, unknown[]]> => [['macros', Object.entries(steps).map(([code, data]) => [macro(Number(code), data, 0)])]];
const waves = (max: number) => [
  { id: 0, max, data: Array.from({ length: 32 }, (_, i) => Math.round((i / 31) * max)) },
  { id: 1, max, data: Array.from({ length: 32 }, (_, i) => (Math.floor(i / 2) % 2) * max) },
];
const otherWave = (max: number) => Array.from({ length: 32 }, (_, i) => (i < 4 ? max : 0));

const WIPE = 129, TWO_WAVE_WITH_PARAMETER = 136;
const ws: FurnaceWaveSynthConfig = { enabled: true, wave1: 0, wave2: 1, rateDivider: 1, effect: WIPE, oneShot: false, global: false, speed: 0, param1: 4, param2: 0, param3: 0, param4: 0 };
/** The wave list and the wave synth section, on every chip that shows them. */
const waveSounds = (max: number, extra: Partial<FurnaceConfig> = {}): FurnaceEditorSound[] => [
  { name: 'waves', furnace: { ...extra, wavetables: waves(max) }, controls: [['wavetables.0.data', [otherWave(max)]]] },
  {
    name: 'wave synth', furnace: { ...extra, wavetables: waves(max), ws },
    controls: [
      ['ws.enabled', [false]], ['ws.wave1', [1]], ['ws.wave2', [0]], ['ws.rateDivider', [8]], ['ws.speed', [12]],
      ['ws.global', [true]], ['ws.effect', [0, 1, 2, 3, 4, 5, 6, 128, 130, 131, 132, 133, 134, 135, 136]],
    ],
  },
  { name: 'wave synth, two parameters', furnace: { ...extra, wavetables: waves(max), ws: { ...ws, effect: TWO_WAVE_WITH_PARAMETER, speed: 7, param2: 200 } }, controls: [['ws.param1', [64]], ['ws.param2', [16]]] },
];

const FADE = [15, 12, 9, 6, 3, 1], OCTAVES = [0, 0, 12, 12], BEND = [0, 40, 80, 40];

const c64: NonNullable<FurnaceConfig['c64']> = {
  triOn: false, sawOn: false, pulseOn: true, noiseOn: false, a: 0, d: 8, s: 10, r: 0, duty: 2048, ringMod: false, oscSync: false,
  toFilter: true, initFilter: true, filterCutoff: 500, filterResonance: 8, filterLP: true, filterBP: false, filterHP: false, filterCh3Off: false,
  dutyIsAbs: true, filterIsAbs: true, noTest: false, resetDuty: true,
};
const CUTOFF_MACRO = 8;
const c64Sounds: FurnaceEditorSound[] = [
  {
    name: 'pulse through the filter', furnace: { c64 }, releaseAt: 0.4,
    controls: [
      ['c64.triOn', [true]], ['c64.sawOn', [true]], ['c64.noiseOn', [true]], ['c64.a', [11]], ['c64.d', [0]], ['c64.s', [0, 15]],
      ['c64.r', [12]], ['c64.duty', [300]], ['c64.toFilter', [false]], ['c64.initFilter', [false]], ['c64.filterCutoff', [0, 2047]],
      ['c64.filterResonance', [0, 15]], ['c64.filterLP', [false]], ['c64.filterBP', [true]], ['c64.filterHP', [true]],
      ...addMacros({ 0: FADE, 1: OCTAVES, 2: [200, 3000], 3: [1, 2, 4], 4: BEND }),
    ],
  },
  { name: 'saw and pulse', furnace: { c64: { ...c64, sawOn: true } }, controls: [['c64.pulseOn', [false]]] },
  { name: 'relative width macro', furnace: { c64: { ...c64, dutyIsAbs: false }, macros: [macro(2, [30], 0)] }, controls: [['c64.resetDuty', [false]]] },
  { name: 'voice 3', furnace: { c64: { ...c64, toFilter: false }, previewChannel: 2 }, controls: [['c64.filterCh3Off', [true]]] },
  { name: 'triangle', furnace: { c64: { ...c64, pulseOn: false, triOn: true } }, controls: [['c64.ringMod', [true]], ['c64.oscSync', [true]]] },
  {
    name: 'width and cutoff macros', furnace: { c64, macros: [macro(2, [100, 100, 100], 0), macro(CUTOFF_MACRO, [40, 40, 40], 0)] },
    controls: [['c64.dutyIsAbs', [false]], ['c64.filterIsAbs', [false]], ['c64.noTest', [true]]],
  },
];

const gb: NonNullable<FurnaceConfig['gb']> = { envVol: 12, envDir: 0, envLen: 3, soundLen: 64, softEnv: false, alwaysInit: false };
const n163: NonNullable<FurnaceConfig['n163']> = { wave: 0, wavePos: 0, waveLen: 32, waveMode: 3, perChPos: false };
const snes: NonNullable<FurnaceConfig['snes']> = { useEnv: true, gainMode: 0, gain: 60, a: 15, d: 3, s: 4, r: 0, d2: 16, sus: 1 };

const sid3Filter: FurnaceSID3Filter = {
  enabled: true, init: true, absoluteCutoff: false, bindCutoffToNote: false, bindCutoffToNoteDir: false, bindCutoffOnNote: false,
  bindResonanceToNote: false, bindResonanceToNoteDir: false, bindResonanceOnNote: false, cutoff: 1500, resonance: 60, outputVolume: 255,
  distortion: 0, mode: 0x31, filterMatrix: 0, bindCutoffToNoteStrength: 0, bindCutoffToNoteCenter: 0, bindResonanceToNoteStrength: 0, bindResonanceToNoteCenter: 0,
};
const sid3: FurnaceSID3Config = {
  triOn: false, sawOn: true, pulseOn: false, noiseOn: false, dutyIsAbs: true, a: 0, d: 64, s: 200, sr: 0, r: 0, mixMode: 0, duty: 32768,
  ringMod: false, oscSync: false, phaseMod: false, specialWaveOn: false, oneBitNoise: false, separateNoisePitch: false, doWavetable: false,
  resetDuty: false, phaseModSource: 0, ringModSource: 0, syncSource: 0, specialWave: 0, phaseInv: 0, feedback: 0, filters: [],
};
const RING_SELF = 7;
const sid3Sounds: FurnaceEditorSound[] = [
  {
    name: 'saw', furnace: { sid3 }, releaseAt: 0.4,
    controls: [
      ['sid3.triOn', [true]], ['sid3.sawOn', [false]], ['sid3.pulseOn', [true]], ['sid3.noiseOn', [true]], ['sid3.specialWaveOn', [true]], ['sid3.a', [180]],
      ['sid3.d', [255]], ['sid3.s', [0]], ['sid3.sr', [200]], ['sid3.r', [180]], ['sid3.feedback', [255]], ['sid3.doWavetable', [true]],
      ...addMacros({ 0: [255, 128, 20], 1: OCTAVES, 3: [1, 2], 4: BEND }),
    ],
  },
  { name: 'saw and pulse', furnace: { sid3: { ...sid3, pulseOn: true } }, controls: [['sid3.mixMode', [1, 2, 3, 4]], ['sid3.duty', [5000]]] },
  { name: 'pulse with a width macro', furnace: { sid3: { ...sid3, sawOn: false, pulseOn: true }, macros: [macro(2, [200, 200, 200], 0)] }, controls: [['sid3.dutyIsAbs', [false]], ['sid3.resetDuty', [true]]] },
  { name: 'special wave', furnace: { sid3: { ...sid3, sawOn: false, specialWaveOn: true } }, controls: [['sid3.specialWave', [5, 20]]] },
  { name: 'noise', furnace: { sid3: { ...sid3, sawOn: false, noiseOn: true } }, controls: [['sid3.oneBitNoise', [true]], ['sid3.separateNoisePitch', [true]]] },
  { name: 'ring modulation by itself', furnace: { sid3: { ...sid3, ringMod: true, ringModSource: RING_SELF } }, controls: [['sid3.ringMod', [false]], ['sid3.ringModSource', [1]]] },
  {
    name: 'filter 1', furnace: { sid3: { ...sid3, filters: [sid3Filter] } },
    controls: [
      ['sid3.filters.0.enabled', [false]], ['sid3.filters.0.init', [false]], ['sid3.filters.0.cutoff', [0, 60000]], ['sid3.filters.0.resonance', [255]],
      ['sid3.filters.0.outputVolume', [20]], ['sid3.filters.0.distortion', [255]], ['sid3.filters.0.mode', [0x32, 0x34, 0x11]], ['sid3.filters.0.filterMatrix', [1]],
    ],
  },
  {
    name: 'filter 1 cutoff follows the note',
    furnace: { sid3: { ...sid3, filters: [{ ...sid3Filter, cutoff: 10000, bindCutoffToNote: true, bindCutoffToNoteStrength: 200, bindCutoffToNoteCenter: 168 }] } },
    controls: [
      ['sid3.filters.0.bindCutoffToNote', [false]], ['sid3.filters.0.bindCutoffToNoteDir', [true]], ['sid3.filters.0.bindCutoffToNoteStrength', [0]], ['sid3.filters.0.bindCutoffToNoteCenter', [120]],
    ],
  },
  { // cutoff not bound: a bound cutoff that reaches 0 leaves no resonance to hear
    name: 'filter 1 resonance follows the note',
    furnace: { sid3: { ...sid3, filters: [{ ...sid3Filter, resonance: 120, bindResonanceToNote: true, bindResonanceToNoteStrength: 255, bindResonanceToNoteCenter: 180 }] } },
    controls: [
      ['sid3.filters.0.bindResonanceToNote', [false]], ['sid3.filters.0.bindResonanceToNoteDir', [true]], ['sid3.filters.0.bindResonanceToNoteStrength', [0]], ['sid3.filters.0.bindResonanceToNoteCenter', [120]],
    ],
  },
];

export const FURNACE_EDITOR_SOUNDS: Readonly<Record<string, FurnaceEditorSound[]>> = {
  FurnaceC64: c64Sounds,
  FurnaceSID6581: c64Sounds,
  FurnaceGB: [
    { name: 'pulse', furnace: { gb }, controls: [['gb.envVol', [2, 15]], ['gb.envDir', [1]], ['gb.envLen', [0, 1]], ['gb.soundLen', [5]], ...addMacros({ 1: OCTAVES, 2: [0, 2], 4: BEND, 12: [1, 2] })] },
    { name: 'volume macro', furnace: { gb, macros: [macro(0, FADE)] }, controls: [['gb.softEnv', [true]], ['gb.alwaysInit', [true]]] },
    { name: 'hardware sequence', furnace: { gb }, controls: [['gb.hwSeq', [[{ cmd: 0, data: 0x20 }]]]] },
    ...waveSounds(15, { previewChannel: 2, gb }),
  ],
  FurnaceN163: [
    { name: 'wave memory', furnace: { n163, wavetables: waves(15) }, controls: [['n163.wave', [1]], ['n163.wavePos', [64]], ['n163.waveLen', [16]], ['n163.waveMode', [0, 1, 2]], ...addMacros({ 0: FADE, 1: OCTAVES, 2: [0, 8], 3: [0, 1], 4: BEND, 5: [32, 16] })] },
    {
      name: 'position and length per channel', furnace: { n163: { ...n163, perChPos: true, chPos: Array(8).fill(0), chLen: Array(8).fill(32) }, wavetables: waves(15) },
      controls: [['n163.perChPos', [false]], ['n163.chPos', [Array(8).fill(64)]], ['n163.chLen', [Array(8).fill(16)]]],
    },
    ...waveSounds(15, { n163 }),
  ],
  FurnaceFDS: [
    {
      name: 'modulation', furnace: { fds: { modSpeed: 200, modDepth: 40, modTable: Array.from({ length: 32 }, (_, i) => (i < 16 ? 2 : -2)), initModTableWithFirstWave: false }, wavetables: waves(63) },
      controls: [
        ['fds.modSpeed', [0, 3000]], ['fds.modDepth', [0, 63]], ['fds.initModTableWithFirstWave', [true]],
        ...addMacros({ 0: [32, 20, 5], 1: OCTAVES, 3: [0, 1], 4: BEND, 5: [0, 63], 6: [50, 2000], 7: [0, 20] }),
      ],
    },
    ...waveSounds(63),
  ],
  FurnaceVIC: [{ name: 'macros', furnace: {}, controls: addMacros({ 0: FADE, 1: OCTAVES, 2: [0, 1], 3: [0, 5], 4: BEND }) }],
  FurnaceVERA: [
    { name: 'macros', furnace: {}, controls: addMacros({ 0: [63, 40, 20], 1: OCTAVES, 2: [10, 63], 3: [0, 1], 4: BEND, 12: [1, 2] }) },
  ],
  FurnaceNAMCO: [{ name: 'macros', furnace: { wavetables: waves(15) }, controls: addMacros({ 0: FADE, 1: OCTAVES, 3: [0, 1], 4: BEND }) }, ...waveSounds(15)],
  FurnacePCE: [{ name: 'macros', furnace: { wavetables: waves(31) }, controls: addMacros({ 0: [31, 20, 5], 1: OCTAVES, 3: [0, 1], 4: BEND, 12: [15, 0], 13: [15, 0] }) }, ...waveSounds(31)],
  FurnaceSCC: [{ name: 'macros', furnace: { wavetables: waves(255) }, controls: addMacros({ 0: FADE, 1: OCTAVES, 3: [0, 1], 4: BEND }) }, ...waveSounds(255)],
  FurnaceSNES: [
    { name: 'envelope', furnace: { snes }, releaseAt: 0.4, controls: [['snes.useEnv', [false]], ['snes.a', [3]], ['snes.d', [7]], ['snes.s', [0, 7]], ['snes.r', [20]], ['snes.d2', [31]], ['snes.sus', [0]], ...addMacros({ 0: [127, 60, 10], 1: OCTAVES, 2: [5, 25], 4: BEND, 5: [1, 0], 6: [127, 10], 12: [127, 0], 13: [127, 0] })] },
    { name: 'release after sustain', furnace: { snes: { ...snes, r: 20 } }, releaseAt: 0.4, controls: [['snes.sus', [2, 3]]] },
    { name: 'gain', furnace: { snes: { ...snes, useEnv: false } }, controls: [['snes.gain', [10, 127]]] },
    { name: 'gain mode', furnace: { snes: { ...snes, useEnv: false, gain: 24 } }, controls: [['snes.gainMode', [4, 5, 6, 7]]] },
    { name: 'wave length', furnace: { amiga: { initSample: 0, useNoteMap: false, useSample: false, useWave: true, waveLen: 31, noteMap: [] }, wavetables: waves(15) }, controls: [['amiga.waveLen', [15]]] },
    ...waveSounds(15, { amiga: { initSample: 0, useNoteMap: false, useSample: false, useWave: true, waveLen: 31, noteMap: [] } }),
  ],
  FurnaceSID3: sid3Sounds,
};
