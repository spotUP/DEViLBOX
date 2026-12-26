/**
 * Control inventories of the two hardware panels the mockups redesign for a phone. The mock screens
 * draw from these lists and nothing else, so a control that is listed is a control that is placed;
 * the test counts the lists against the real panels (JC303StyledKnobPanel, ElementsHardwareUI).
 */

export type Db303Kind = 'knob' | 'toggle' | 'select' | 'buttons';
export type Db303Section = 'header' | 'classic' | 'oscillator' | 'mojo' | 'lfo' | 'devilFish' | 'effects';
export interface Db303Control { id: string; label: string; kind: Db303Kind; section: Db303Section; options?: string[] }

type Row = string | [label: string, kind: Db303Kind, options?: string[]];
const rows = (section: Db303Section, list: Row[]): Db303Control[] =>
  list.map((r) => (typeof r === 'string'
    ? { id: `${section}/${r}`, label: r, kind: 'knob', section }
    : { id: `${section}/${r[0]}`, label: r[0], kind: r[1], section, options: r[2] }));

/** The DB303 panel has no sequencer of its own: accent and slide are per note in the pattern grid. */
export const DB303_CONTROLS: Db303Control[] = [
  ...rows('header', [['Engine', 'select', ['DB-303', 'JC-303']], ['Preset', 'select', ['Init', 'Acid squelch', 'Rubber bass', 'Devil lead']], ['Model', 'select', ['Original', 'Devil Fish', 'Modded Out', 'Everything']]]),
  ...rows('classic', ['Cutoff', 'Resonance', 'Envelope Modulation', 'Decay', 'Accent', 'Tone', 'Level', ['Wide Cutoff', 'toggle'], ['Wide Envelope Modulation', 'toggle']]),
  ...rows('oscillator', [['Saw / Pulse', 'toggle'], 'Waveform', 'Pulse Width', 'Pitch to Pulse Width', 'Sub Oscillator', 'Sub Wave']),
  ...rows('mojo', ['Bass', 'Rez', 'Saturation', 'Bite', 'Tension', 'Low Pass / Band Pass', 'Stage Nonlinearity',
    ['Filter', 'select', ['DiodeLadder', 'MissThang-20']], ['Korg Filter On', 'toggle'],
    'Korg Bite', 'Korg Clip', 'Korg Cross Modulation', 'Korg Q-Sag', 'Korg Sharp', 'Korg Stiff', 'Korg Warm', 'Korg Filter FM']),
  ...rows('lfo', [['On', 'toggle'], ['Wave', 'buttons', ['Triangle', 'Saw up', 'Saw down', 'Square', 'Sample and hold', 'Noise']],
    'Rate', 'Contour', 'Pulse Width Modulation', 'Pitch', 'Filter', 'Tension']),
  ...rows('devilFish', ['Filter FM', 'Filter Tracking', 'Slide', 'Soft Attack', 'Accent Attack', 'Normal Decay', 'Accent Decay',
    'Accent Soft Attack', 'Volume Envelope Decay', 'Volume Envelope Sustain', 'Ensemble',
    ['Accent Sweep', 'toggle'], ['High Resonance', 'toggle'], ['Tempo Relative', 'toggle'],
    ['Speed', 'select', ['Fast', 'Normal', 'Slow']], ['Muffler', 'select', ['Off', 'Soft', 'Hard']], ['Oversampling', 'select', ['None', '2x', '4x', '8x', '16x']]]),
  ...rows('effects', [['Dimension Mode', 'buttons', ['Off', '1', '2', '3', '4']], 'Dimension Mix',
    ['Phaser On', 'toggle'], 'Phaser Rate', 'Phaser Depth', 'Phaser Feedback', 'Phaser Mix',
    'Delay Time', 'Delay Feedback', 'Delay Tone', 'Delay Mix', 'Delay Spread',
    'Overdrive Amount', 'Overdrive Dry / Wet', ['Overdrive Model', 'select', ['Soft', 'RAT']]]),
];

export const db303Section = (section: Db303Section): Db303Control[] => DB303_CONTROLS.filter((c) => c.section === section);

/** One column of the Elements panel: a pot, and under it its attenuverter and CV jack when it has them. */
export interface ElementsColumn { knob: string; cv?: boolean }
export const ELEMENTS_EXCITER: ElementsColumn[] = [
  { knob: 'Contour' }, { knob: 'Bow' }, { knob: 'Blow' }, { knob: 'Strike' },
  { knob: 'Bow Timbre', cv: true }, { knob: 'Flow', cv: true }, { knob: 'Blow Timbre', cv: true }, { knob: 'Mallet', cv: true }, { knob: 'Strike Timbre', cv: true },
];
export const ELEMENTS_RESONATOR: ElementsColumn[] = [
  { knob: 'Coarse' }, { knob: 'Fine' },
  { knob: 'Geometry', cv: true }, { knob: 'Brightness', cv: true }, { knob: 'Damping', cv: true }, { knob: 'Position', cv: true }, { knob: 'Space', cv: true },
];
export const ELEMENTS_BUTTONS = ['Play', 'Resonator Model', 'Ominous Voice'];
export const ELEMENTS_SETTINGS = ['Oscillator Rate', 'Depth', 'Volume'];
export const ELEMENTS_JACKS = ['Volt per Octave', 'FM', 'Gate', 'Strength', 'External Blow Input', 'External Strike Input', 'Left Output', 'Right Output'];
export const ELEMENTS_LEDS = ['Exciter', 'Resonator', 'Gate'];
export const ELEMENTS_MODELS = ['Modal Resonator', 'String', 'Strings'];

/** Pots, attenuverters, CV jacks, buttons, hidden settings and patch jacks. The three LEDs are not controls. */
export const elementsControlCount = (): number => {
  const columns = [...ELEMENTS_EXCITER, ...ELEMENTS_RESONATOR];
  return columns.length + 2 * columns.filter((c) => c.cv).length + ELEMENTS_BUTTONS.length + ELEMENTS_SETTINGS.length + ELEMENTS_JACKS.length;
};
