/**
 * The four fronts of the drawn TB-303 (TB303DevilFishPanel): where every part stands, measured on pictures of the
 * real units. Numbers are fractions of the case outline in a straight top view (x of the width, y of the height,
 * origin top left). Pictures, method and the full tables: thoughts/shared/research/tb303-front-layouts-2026-12-26.md.
 *   tb303      Roland TB-303
 *   td3        Behringer TD-3
 *   devilFish  Devil Fish modified TB-303: the tb303 front with the Devil Fish plate over its right half. The maker's
 *              pictures are all angled, so plate positions are mapped to the outline with a perspective fit through
 *              ten parts the plate leaves in place (they land within 0.004 of their tb303 numbers).
 *   td3mo      Behringer TD-3-MO
 * A control is named by its label in db303PhoneControls. Parts of the real unit that have no function here (jacks,
 * the two selectors, Function and Time Mode keys, the red Accent button) are in `jacks`, `selectors`, `deadKeys`,
 * `deadKnobs` and `buttons` and are drawn only. The maker's name and logo are never printed: `name` is ours.
 */
export type FrontId = 'tb303' | 'td3' | 'devilFish' | 'td3mo';
/** knob = small knob, big = Tempo / Volume knob, slide = slide switch, lever = small toggle switch */
export type FrontKind = 'knob' | 'big' | 'slide' | 'lever';
/**
 * x, y, kind, the print when it is not the control's own label (a line break in it is printed), flags: 'below' =
 * print under the part, 'left' / 'right' = the side of a lever's position names, 'shift' = print moved left clear
 * of the next part (as on the plate); the knob's own zoom when not the front's.
 */
export type FrontControl = readonly [x: number, y: number, kind: FrontKind, print?: string, flags?: string, zoom?: number];
/** text, x, y, size in px at 1200 wide (default 10), 'i' = in the body colour (on a print block), 'r' = Devil Fish red */
export type FrontPrint = readonly [text: string, x: number, y: number, size?: number, ink?: 'i' | 'r'];
export type Box = readonly [x0: number, y0: number, x1: number, y1: number];
/** key centre x, y; y of its print; w = wide key, s = short wide key, i = light print (on a print block), l = lamp, h = a slide switch */
export type FrontKey = readonly [x: number, y: number, printY: number, flags?: string];

export interface TB303Front {
  id: FrontId;
  /** outline width / height, front lip included */
  ratio: number;
  /** where the front lip starts */
  lip: number;
  /** zoom of the small and the big drawn knob, so their tick rings have the measured diameter */
  knob: number;
  big: number;
  controls: Readonly<Record<string, FrontControl>>;
  print: readonly FrontPrint[];
  /** header strips: a print block with its word */
  strips: ReadonlyArray<readonly [text: string, x0: number, x1: number, y0: number, y1: number]>;
  blocks: readonly Box[];
  lines: readonly Box[];
  jacks: ReadonlyArray<readonly [x: number, y: number, name: string]>;
  /** y of the jack names */
  jackPrint: number;
  leds: ReadonlyArray<readonly [x: number, y: number]>;
  selectors: ReadonlyArray<readonly [x: number, y: number]>;
  deadKnobs: ReadonlyArray<readonly [x: number, y: number, print: string]>;
  deadKeys: readonly FrontKey[];
  buttons: ReadonlyArray<readonly [x: number, y: number, print: string]>;
  /** our name in the place of the maker's: x, y, size */
  name: readonly [x: number, y: number, size: number];
  /** the engine name (DB-303) where the unit prints its model: x, y, size */
  model: readonly [x: number, y: number, size: number];
  /** where a case with a printed face has it: x, y, diameter */
  mark: readonly [x: number, y: number, d: number];
  /** the Modded Out face is printed on every case of this front */
  face?: boolean;
  /** the framed key section */
  keyFrame: Box;
  /** the note keys' area: light plastic on the Roland unit, the plate itself on the clones */
  keyBed: Box;
  lightKeys?: boolean;
  /** bottom of the dark blocks of the five upper note keys */
  darkKeyEnd: number;
  keys: Readonly<Record<string, FrontKey>>;
  /** the Devil Fish controls' place (test hook `devilfish-plate`); `drawn` = a plate of its own on the case */
  plate?: Box;
  plateDrawn?: readonly Box[];
}

const NOTES = [0, 2, 4, 5, 7, 9, 11, 12];
const SHARPS = [1, 3, 6, 8, 10];
/** The key section is the same on all units, only shifted: lower and upper key rows, and the keys around them. */
function keySection(whites: number[], sharps: number[], lower: number, upper: number, printY: number, side: Record<string, FrontKey>): Record<string, FrontKey> {
  const keys: Record<string, FrontKey> = { ...side };
  whites.forEach((x, i) => { keys[NOTES[i]] = [x, lower, printY, 'il']; });
  sharps.forEach((x, i) => { keys[SHARPS[i]] = [x, upper, printY, 'il']; });
  return keys;
}

const TB303_KNOBS: Record<string, FrontControl> = {
  'Tone': [0.297, 0.110, 'knob', 'Tuning'], 'Cutoff': [0.371, 0.110, 'knob', 'Cutoff Frequency'], 'Resonance': [0.446, 0.110, 'knob'],
  'Envelope Modulation': [0.521, 0.110, 'knob'], 'Decay': [0.596, 0.110, 'knob'], 'Accent': [0.671, 0.110, 'knob'],
  'Tempo': [0.146, 0.365, 'big'],
  // The unit's waveform switch is on its rear edge, under this print.
  'Waveform': [0.045, 0.420, 'slide'],
};
const TB303_BASE = {
  ratio: 2.11, lip: 0.955, knob: 0.98, big: 1.2,
  strips: [['Pattern', 0.180, 0.659, 0.838, 0.878], ['Transpose', 0.659, 0.769, 0.640, 0.668]],
  blocks: [[0.120, 0.531, 0.217, 0.683], [0.219, 0.531, 0.659, 0.560], [0.659, 0.668, 0.878, 0.700]],
  lines: [[0, 0.19, 1, 0.19], [0.252, 0.04, 0.252, 0.18], [0.715, 0.04, 0.715, 0.18], [0.117, 0.697, 0.117, 0.93], [0.02, 0.697, 0.117, 0.697], [0.88, 0.697, 0.975, 0.697], [0.88, 0.51, 0.88, 0.93]],
  jackPrint: 0.062,
  selectors: [[0.295, 0.365], [0.446, 0.365]],
  deadKnobs: [],
  deadKeys: [[0.147, 0.782, 0.718, 'l'], [0.848, 0.611, 0.56, 's']],
  buttons: [],
  name: [0.137, 0.160, 34], mark: [0.215, 0.115, 0.05],
  keyFrame: [0.014, 0.50, 0.98, 0.94], keyBed: [0.219, 0.560, 0.659, 0.838], lightKeys: true, darkKeyEnd: 0.725,
  keys: keySection([0.246, 0.301, 0.356, 0.410, 0.465, 0.520, 0.574, 0.629], [0.273, 0.328, 0.438, 0.493, 0.547], 0.782, 0.646, 0.546, {
    rest: [0.069, 0.640, 0.585, 's'], run: [0.069, 0.782, 0.862, 'wl'], pitch: [0.168, 0.640, 0.551, 'sil'],
    down: [0.687, 0.782, 0.684, 'il'], up: [0.742, 0.782, 0.684, 'il'], accent: [0.797, 0.782, 0.684, 'il'], slide: [0.851, 0.782, 0.684, 'il'],
    back: [0.930, 0.640, 0.585, 's'], next: [0.930, 0.782, 0.862, 'w'],
  }),
} satisfies Partial<TB303Front>;
const TB303_PRINT: FrontPrint[] = [
  ['Mix In', 0.048, 0.062], ['Sync In', 0.198, 0.062],
  ['Track / Pattern Group', 0.295, 0.232, 11], ['Mode', 0.446, 0.232, 11],
  ['Function', 0.147, 0.703], ['Time Mode', 0.770, 0.560, 11], ['Selector', 0.200, 0.925],
  ...[1, 2, 3, 4, 5, 6, 7, 8].map((n, i): FrontPrint => [String(n), [0.246, 0.301, 0.356, 0.410, 0.465, 0.520, 0.574, 0.629][i], 0.925]),
  ['9', 0.687, 0.925], ['0', 0.742, 0.925], ['100', 0.797, 0.925], ['200', 0.851, 0.925], ['Step', 0.687, 0.878], ['Tap', 0.930, 0.925],
];

const TD3_SIDE = (run: number, rest: number, pitch: number, time: number[], back: number, upper: number, lower: number, top: number): Record<string, FrontKey> => ({
  rest: [rest, upper, top + 0.045, 's'], run: [run, lower, lower + 0.105, 'wil'], pitch: [pitch, upper, top + 0.018, 'sil'],
  down: [time[0], lower, upper + 0.02, 'l'], up: [time[1], lower, upper + 0.02, 'l'], accent: [time[2], lower, upper + 0.02, 'l'], slide: [time[3], lower, upper + 0.02, 'l'],
  back: [back, upper, top + 0.045, 's'], next: [back, lower, lower + 0.105, 'wi'],
});

export const TB303_FRONTS: Readonly<Record<FrontId, TB303Front>> = {
  tb303: {
    ...TB303_BASE, id: 'tb303',
    controls: { ...TB303_KNOBS, 'Level': [0.875, 0.365, 'big', 'Volume'] },
    print: [...TB303_PRINT, ['Bass Line', 0.857, 0.165, 34], ['Computer Controlled', 0.693, 0.425, 17]],
    jacks: [[0.732, 0, 'CV'], [0.776, 0, 'Gate'], [0.827, 0, 'Headphone'], [0.885, 0, 'Output'], [0.943, 0, 'DC 9V']],
    leds: [], model: [0.740, 0.375, 30],
  },
  devilFish: {
    ...TB303_BASE, id: 'devilFish',
    lines: [[0, 0.19, 0.521, 0.19], [0.252, 0.04, 0.252, 0.18], ...TB303_BASE.lines.slice(3)],
    controls: {
      ...TB303_KNOBS,
      // The plate's knobs are small: 0.04 W over their printed scale.
      'Overdrive Amount': [0.566, 0.240, 'knob', 'Overdrive', 'below', 0.8], 'Normal Decay': [0.637, 0.240, 'knob', undefined, 'below', 0.8],
      'Accent Decay': [0.707, 0.240, 'knob', undefined, 'below', 0.8], 'Filter Tracking': [0.777, 0.240, 'knob', undefined, 'below', 0.8],
      'Soft Attack': [0.844, 0.216, 'knob', undefined, 'below shift', 0.8], 'Muffler': [0.907, 0.216, 'lever', undefined, 'below right'],
      'Slide': [0.565, 0.385, 'knob', 'Slide Time', 'below', 0.8], 'Speed': [0.635, 0.380, 'lever', 'Sweep\nSpeed', 'below left'],
      // One switch on the unit at 0.705, 0.382 (Accent Sweep 2 / 1 / 0 with High Resonance); two switches here, either side of it.
      'Accent Sweep': [0.693, 0.382, 'lever'], 'High Resonance': [0.719, 0.382, 'lever', undefined, 'below'],
      'Filter FM': [0.777, 0.385, 'knob', undefined, 'below', 0.8], 'Level': [0.876, 0.364, 'big', 'Volume', 'below'],
    },
    print: [...TB303_PRINT, ['Devil Fish', 0.801, 0.121, 40, 'r'], ['Bass Line', 0.951, 0.140, 18], ['Accent', 0.750, 0.076]],
    // The Accent jack's name is the loose print under CV and Gate, as on the plate.
    jacks: [[0.728, 0, 'CV'], [0.768, 0, 'Gate'], [0.829, 0, 'Filter\u00a0Out &\u00a0FM\u00a0In'], [0.892, 0, 'Audio Out'], [0.949, 0, 'DC\u00a09V Power']],
    jackPrint: 0.052,
    leds: [[0.606, 0.201]],
    buttons: [[0.965, 0.241, 'Accent']],
    model: [0.953, 0.095, 22],
    plate: [0.521, 0.186, 0.995, 0.481],
    plateDrawn: [[0.521, 0.186, 0.995, 0.481], [0.700, 0.020, 0.995, 0.186]],
  },
  td3: {
    id: 'td3', ratio: 1.907, lip: 0.94, knob: 1.04, big: 1.16,
    controls: {
      'Tone': [0.060, 0.210, 'knob', 'Tune'], 'Cutoff': [0.140, 0.210, 'knob'], 'Resonance': [0.219, 0.210, 'knob'],
      'Envelope Modulation': [0.300, 0.210, 'knob', 'Envelope'], 'Decay': [0.379, 0.210, 'knob'], 'Accent': [0.459, 0.210, 'knob'],
      'Tempo': [0.060, 0.422, 'big'], 'Waveform': [0.179, 0.425, 'slide'], 'Level': [0.939, 0.422, 'big', 'Volume'],
    },
    print: [
      ['Computer Controlled', 0.215, 0.068, 15], ['Analog Bass Line Synthesizer', 0.862, 0.068, 15],
      ['Function', 0.150, 0.712], ['Transpose', 0.725, 0.650], ['Selector', 0.205, 0.918], ['Pattern', 0.210, 0.873],
      ...[1, 2, 3, 4, 5, 6, 7, 8].map((n, i): FrontPrint => [String(n), [0.254, 0.309, 0.365, 0.421, 0.476, 0.531, 0.587, 0.642][i], 0.918]),
      ['9', 0.697, 0.918], ['0', 0.753, 0.918], ['100', 0.808, 0.918], ['200', 0.863, 0.918], ['Step', 0.697, 0.873], ['Tap', 0.942, 0.918],
    ],
    strips: [['Tempo', 0.010, 0.114, 0.283, 0.318], ['Waveform', 0.122, 0.213, 0.283, 0.318], ['Track / Pattern Group', 0.225, 0.373, 0.283, 0.318], ['Mode', 0.385, 0.579, 0.283, 0.318], ['Distortion', 0.784, 0.878, 0.283, 0.318], ['Volume', 0.886, 0.991, 0.283, 0.318],
      ['Time Mode', 0.672, 0.888, 0.552, 0.588]],
    blocks: [[0.113, 0.552, 0.222, 0.588], [0.229, 0.552, 0.670, 0.588], [0.008, 0.710, 0.105, 0.930], [0.893, 0.710, 0.992, 0.930]],
    lines: [[0, 0.53, 1, 0.53], [0.118, 0.33, 0.118, 0.52], [0.219, 0.33, 0.219, 0.52], [0.379, 0.33, 0.379, 0.52], [0.585, 0.33, 0.585, 0.52], [0.780, 0.33, 0.780, 0.52], [0.882, 0.33, 0.882, 0.52]],
    jacks: [[0.524, 0.135, 'Filter In'], [0.572, 0.135, 'Sync In'], [0.620, 0.135, 'CV Out'], [0.668, 0.135, 'Gate Out'], [0.716, 0.135, 'Phones']],
    jackPrint: 0.185,
    leds: [[0.682, 0.298]],
    selectors: [[0.300, 0.422], [0.459, 0.422]],
    deadKnobs: [[0.779, 0.210, 'Distortion'], [0.859, 0.210, 'Tone'], [0.939, 0.210, 'Level']],
    deadKeys: [[0.135, 0.792, 0.735, 'l'], [0.861, 0.627, 0.6, 's'], [0.832, 0.427, 0.38, 'h']],
    buttons: [],
    name: [0.682, 0.455, 22], model: [0.085, 0.072, 26], mark: [0.682, 0.423, 0.091],
    keyFrame: [0.008, 0.547, 0.992, 0.933], keyBed: [0.229, 0.588, 0.670, 0.847], darkKeyEnd: 0.738,
    keys: keySection([0.254, 0.309, 0.365, 0.421, 0.476, 0.531, 0.587, 0.642], [0.282, 0.337, 0.448, 0.503, 0.559], 0.792, 0.677, 0.570,
      TD3_SIDE(0.057, 0.057, 0.168, [0.697, 0.753, 0.808, 0.863], 0.942, 0.667, 0.792, 0.552)),
  },
  td3mo: {
    id: 'td3mo', ratio: 1.891, lip: 0.94, knob: 1, big: 1.34,
    controls: {
      'Tone': [0.062, 0.216, 'knob', 'Tune'], 'Cutoff': [0.141, 0.216, 'knob'], 'Resonance': [0.221, 0.216, 'knob'],
      'Envelope Modulation': [0.300, 0.216, 'knob', 'Envelope'], 'Decay': [0.380, 0.216, 'knob'], 'Accent': [0.460, 0.216, 'knob'],
      'Soft Attack': [0.619, 0.216, 'knob'], 'Normal Decay': [0.699, 0.216, 'knob'], 'Accent Decay': [0.778, 0.216, 'knob'],
      'Filter Tracking': [0.858, 0.216, 'knob'], 'Overdrive Amount': [0.938, 0.216, 'knob', 'Overdrive'],
      // The unit has a three-level switch (0.034, 0.378) and a red key (0.034, 0.489) here; ours is one level knob.
      'Sub Oscillator': [0.034, 0.445, 'knob'],
      'Tempo': [0.121, 0.430, 'big'], 'Waveform': [0.213, 0.430, 'slide', 'Wave'],
      'Slide': [0.619, 0.435, 'knob', 'Slide Time'], 'Speed': [0.663, 0.440, 'lever', 'Sweep\nSpeed'],
      // One switch on the unit (Accent Sweep 2 / 1 / 0 with High Resonance); two switches here.
      'Accent Sweep': [0.716, 0.440, 'lever', 'Accent\nSweep'], 'High Resonance': [0.745, 0.440, 'lever', 'High\nResonance', 'below'],
      'Filter FM': [0.790, 0.435, 'knob'], 'Level': [0.879, 0.430, 'big', 'Volume'], 'Muffler': [0.964, 0.385, 'lever'],
    },
    print: [
      ['Modded Out Analog Bass Line Synthesizer', 0.182, 0.100, 15], ['Gate', 0.640, 0.311],
      ['Function', 0.158, 0.705], ['Transpose', 0.7215, 0.652], ['Selector', 0.205, 0.912], ['Pattern', 0.205, 0.868],
      ...[1, 2, 3, 4, 5, 6, 7, 8].map((n, i): FrontPrint => [String(n), [0.259, 0.313, 0.368, 0.422, 0.476, 0.531, 0.585, 0.639][i], 0.912]),
      ['9', 0.694, 0.912], ['0', 0.749, 0.912], ['100', 0.803, 0.912], ['200', 0.858, 0.912], ['Step', 0.694, 0.868], ['Tap', 0.938, 0.912],
    ],
    strips: [['Tempo', 0.066, 0.175, 0.287, 0.322], ['Wave', 0.183, 0.243, 0.287, 0.322], ['Track / Pattern Group', 0.250, 0.408, 0.287, 0.322], ['Mode', 0.416, 0.573, 0.287, 0.322], ['Volume', 0.825, 0.933, 0.287, 0.322],
      ['Time Mode', 0.672, 0.883, 0.556, 0.590]],
    blocks: [[0.116, 0.556, 0.228, 0.590], [0.2325, 0.556, 0.664, 0.590], [0.014, 0.709, 0.111, 0.923], [0.889, 0.709, 0.986, 0.923]],
    lines: [[0, 0.532, 1, 0.532], [0.062, 0.33, 0.062, 0.52], [0.179, 0.33, 0.179, 0.52], [0.246, 0.33, 0.246, 0.52], [0.412, 0.33, 0.412, 0.52], [0.577, 0.33, 0.577, 0.52], [0.820, 0.33, 0.820, 0.52], [0.938, 0.33, 0.938, 0.52]],
    jacks: [[0.378, 0.096, 'Filter In'], [0.420, 0.096, 'Filter FM In'], [0.462, 0.096, 'Filter CV In'], [0.588, 0.096, 'Accent In'], [0.629, 0.096, 'Slide In'], [0.671, 0.096, 'Gate In'], [0.713, 0.096, 'CV In'],
      [0.755, 0.096, 'Sync In'], [0.797, 0.096, 'Accent Out'], [0.839, 0.096, 'Gate Out'], [0.881, 0.096, 'CV Out'], [0.923, 0.096, 'Filter Out'], [0.964, 0.096, 'Phones']],
    jackPrint: 0.030,
    leds: [[0.619, 0.305], [0.699, 0.305], [0.778, 0.305]],
    selectors: [[0.328, 0.430], [0.460, 0.430]],
    deadKnobs: [],
    deadKeys: [[0.141, 0.792, 0.728, 'l'], [0.858, 0.630, 0.6, 's']],
    buttons: [[0.964, 0.489, 'Accent']],
    name: [0.110, 0.060, 30], model: [0.270, 0.060, 22], mark: [0.540, 0.216, 0.053], face: true,
    keyFrame: [0.012, 0.545, 0.988, 0.925], keyBed: [0.2325, 0.590, 0.664, 0.843], darkKeyEnd: 0.736,
    keys: keySection([0.259, 0.313, 0.368, 0.422, 0.476, 0.531, 0.585, 0.639], [0.286, 0.341, 0.449, 0.504, 0.558], 0.792, 0.669, 0.573,
      TD3_SIDE(0.062, 0.062, 0.173, [0.694, 0.749, 0.803, 0.858], 0.938, 0.669, 0.792, 0.556)),
    plate: [0.577, 0.02, 1, 0.53],
  },
};

/**
 * The front for the controls the chosen model has (engine/db303/tb303Models.ts): a sub oscillator is the Modded Out
 * unit, Devil Fish controls without it the Devil Fish, neither the plain unit: the Roland in silver, the clone in a
 * clone's case colour.
 */
export function tb303FrontFor(has: (label: string) => boolean, caseId: string): TB303Front {
  if (has('Sub Oscillator')) return TB303_FRONTS.td3mo;
  if (has('Filter FM')) return TB303_FRONTS.devilFish;
  return caseId === 'silver' ? TB303_FRONTS.tb303 : TB303_FRONTS.td3;
}
