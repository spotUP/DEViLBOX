/**
 * Control lists of the Eurorack faceplates redrawn for a phone by the general pattern: Rings, Plaits, Braids, Lace.
 * A page is one printed section of the module; a section is a grid whose columns are the columns of the module,
 * so an attenuverter and its jack stand straight under their knob. The labels are the accessible names of the
 * real faceplate: __tests__/moduleFaceplates.test.tsx renders the real one and compares. Mock data only.
 */

export type ModuleKind = 'knob' | 'trimmer' | 'button' | 'jack' | 'select';

export interface ModuleControl {
  label: string;
  kind: ModuleKind;
  options?: readonly string[];
  /** A jack that only shows its connection on the real panel: nothing to press. */
  fixed?: boolean;
}

/** `null` is an empty place in the grid, so the next control stays in its column. */
export interface ModuleSection { title?: string; cols: string; cells: ReadonlyArray<ModuleControl | null> }
export interface ModulePage { id: string; label: string; sections: readonly ModuleSection[] }

export interface ModuleFaceplate {
  id: string;
  name: string;
  /** Demo patch name on the top bar. */
  patch: string;
  /** Real faceplate file, from src/components/instruments/hardware. */
  file: string;
  lights: readonly string[];
  /** Never leaves the screen. */
  strip: readonly ModuleControl[];
  stripCols: { portrait: string; side: string; tablet: string };
  pages: readonly ModulePage[];
  twoRows?: boolean;
  /** What the real panel has that is not a row here, and why. */
  notes: readonly string[];
}

const knobs = (...labels: string[]): ModuleControl[] => labels.map((label) => ({ label, kind: 'knob' }));
const trimmer = (label: string): ModuleControl => ({ label, kind: 'trimmer' });
const button = (label: string): ModuleControl => ({ label, kind: 'button' });
const jack = (name: string, fixed = false): ModuleControl => ({ label: `${name} Jack`, kind: 'jack', fixed });
const select = (label: string, options: readonly string[]): ModuleControl => ({ label, kind: 'select', options });

export const moduleControls = (plate: ModuleFaceplate): ModuleControl[] =>
  [...plate.strip, ...plate.pages.flatMap((p) => p.sections.flatMap((s) => s.cells.filter((c): c is ModuleControl => c !== null)))];

const RINGS_COLUMNS = ['Frequency', 'Structure', 'Brightness', 'Damping', 'Position'];
export const RINGS_MODULE: ModuleFaceplate = {
  id: 'rings', name: 'Rings', patch: '03 Struck glass', file: 'RingsHardwareUI.tsx', lights: ['Polyphony', 'Resonator'],
  strip: [button('Polyphony'), button('Resonator'), ...knobs('Oscillator Rate', 'Modulation Depth', 'Volume')],
  stripCols: { portrait: 'grid-cols-5', side: 'grid-cols-5', tablet: 'grid-cols-5' },
  pages: [
    { id: 'resonator', label: 'Resonator', sections: [{ cols: 'grid-cols-5', cells: [
      ...knobs(...RINGS_COLUMNS), ...RINGS_COLUMNS.map((c) => trimmer(`${c} Attenuverter`)), ...RINGS_COLUMNS.map((c) => jack(c)),
    ] }] },
    { id: 'patch', label: 'Patch', sections: [
      { cols: 'grid-cols-5', cells: [jack('Strum'), jack('Volt per Octave'), jack('In', true), jack('Odd', true), jack('Even')] },
      { title: 'Settings', cols: 'grid-cols-4', cells: [
        select('Resonator Model', ['Modal Resonator', 'Sympathetic Strings', 'Modulated Inharmonic String', 'Two-Operator FM Voice',
          'Sympathetic Strings Quantized', 'String and Reverb', 'Disastrous Peace']),
        select('Polyphony', ['1 Voice', '2 Voices', '4 Voices', '3 Voices']),
      ] },
    ] },
  ],
  notes: ['Disastrous Peace Effect selector: on the real panel only while the Disastrous Peace model is chosen'],
};

export const PLAITS_MODULE: ModuleFaceplate = {
  id: 'plaits', name: 'Plaits', patch: '11 Chord organ', file: 'PlaitsHardwareUI.tsx', lights: [],
  strip: [button('Engine'), button('Bank'), ...knobs('Decay', 'Aux Mix', 'Volume')],
  stripCols: { portrait: 'grid-cols-5', side: 'grid-cols-5', tablet: 'grid-cols-5' },
  pages: [
    { id: 'oscillator', label: 'Oscillator', sections: [{ cols: 'grid-cols-5', cells: [
      ...knobs('Frequency', 'Harmonics', 'Timbre', 'Morph'), null,
      trimmer('FM Amount'), null, trimmer('Timbre Amount'), trimmer('Morph Amount'), null,
      jack('FM'), jack('Harmonics'), jack('Timbre'), jack('Morph'), jack('Model'),
    ] }] },
    { id: 'voice', label: 'Voice', sections: [
      { cols: 'grid-cols-4', cells: [
        select('Synthesis model', ['Classic Waveshapes with Filter', 'Phase Distortion', 'Six-Op FM 1', 'Six-Op FM 2', 'Six-Op FM 3', 'Wave Terrain',
          'String Machine', 'Chiptune', 'Virtual Analog', 'Waveshaping', 'Two-Operator FM', 'Granular Formant', 'Harmonic', 'Wavetable', 'Chords', 'Speech',
          'Granular Cloud', 'Filtered Noise', 'Particle Noise', 'Inharmonic String', 'Modal Resonator', 'Analog Bass Drum', 'Analog Snare Drum', 'Analog Hi-Hat']),
        select('Frequency Range', ['Low Frequency Range', 'Octave 1 (C0)', 'Octave 2 (C1)', 'Octave 3 (C2)', 'Octave 4 (C3)', 'Octave 5 (C4)',
          'Octave 6 (C5)', 'Octave 7 (C6)', 'Octave 8 (C7)', 'Full Range (8 Octaves)']),
      ] },
      { cols: 'grid-cols-4', cells: knobs('Gate Colour', 'Release', 'Oscillator Rate', 'Depth') },
    ] },
    { id: 'patch', label: 'Patch', sections: [{ cols: 'grid-cols-5', cells: [jack('Trigger'), jack('Level'), jack('Volt per Octave'), jack('Out'), jack('Aux')] }] },
  ],
  notes: [
    'Eight engine lamps: the real panel lets a press on a lamp row pick the engine; here the Synthesis model selector lists all 24',
    'Speech text field: on the real panel only while the Speech engine is chosen',
  ],
};

/** BRAIDS_PAGES of BraidsHardwareUI.tsx: what the encoder steps through on the display. */
export const BRAIDS_MENU = ['Model', 'Meta Mode', 'Bit Depth', 'Sample Rate', 'Trigger Delay', 'Pitch Range', 'Octave', 'Scale', 'Root', 'Flatten', 'Drift',
  'Signature', 'AD Attack', 'AD Decay', 'AD to FM', 'AD to Timbre', 'AD to Color', 'AD to VCA'];
export const BRAIDS_MODULE: ModuleFaceplate = {
  id: 'braids', name: 'Braids', patch: '05 Vowel lead', file: 'BraidsHardwareUI.tsx', lights: [],
  strip: [...knobs('Encoder'), button('Encoder Click'), select('Menu Page', BRAIDS_MENU), ...knobs('Volume')],
  stripCols: { portrait: 'grid-cols-5', side: 'grid-cols-5', tablet: 'grid-cols-5' },
  pages: [
    { id: 'oscillator', label: 'Oscillator', sections: [{ cols: 'grid-cols-3', cells: [
      ...knobs('Fine', 'Coarse'), trimmer('FM'), null, null, jack('FM'),
      ...knobs('Timbre'), trimmer('Modulation'), ...knobs('Color'), jack('Timbre'), null, jack('Color'),
    ] }] },
    { id: 'voice', label: 'Voice', sections: [{ cols: 'grid-cols-4', cells: knobs('Oscillator Rate', 'Depth', 'Damping or Breath', 'Attack', 'Decay', 'Sustain', 'Release') }] },
    { id: 'patch', label: 'Patch', sections: [{ cols: 'grid-cols-3', cells: [jack('Trigger'), jack('Volt per Octave'), jack('Output', true)] }] },
  ],
  notes: ['Menu Page is the touch form of turning the encoder to a page: it adds no setting the encoder does not reach'],
};

const ENVELOPE = ['Attack', 'Decay', 'Sustain', 'Release'];
const MODULATION_ENVELOPE = ['Target', ...ENVELOPE, 'Amount', 'Loop'];
export const LACE_MODULE: ModuleFaceplate = {
  id: 'lace', name: 'Lace', patch: '21 Bowed bell', file: 'LaceHardwareUI.tsx', lights: [],
  strip: [button('Play'), select('Presets', ['Current preset'])],
  stripCols: { portrait: 'grid-cols-3', side: 'grid-cols-3', tablet: 'grid-cols-3' },
  twoRows: true,
  pages: [
    { id: 'sound', label: 'Sound', sections: [
      { title: 'Resonator', cols: 'grid-cols-4', cells: knobs('Material', 'Brightness', 'Damping', 'Position') },
      { title: 'Exciter', cols: 'grid-cols-4', cells: knobs('Exciter', 'Stretch', 'Spread', 'Hardness') },
    ] },
    { id: 'filter', label: 'Filter', sections: [
      { title: 'Filter', cols: 'grid-cols-5', cells: knobs('Type', 'Cutoff', 'Resonance', 'Key Tracking', 'Low Cut') },
      { title: 'Character', cols: 'grid-cols-4', cells: knobs('Type', 'Amount', 'Tone', 'Mix') },
    ] },
    { id: 'envelopes', label: 'Envelopes', sections: [
      { title: 'Filter Envelope', cols: 'grid-cols-5', cells: knobs('Amount', ...ENVELOPE) },
      { title: 'Amp Envelope', cols: 'grid-cols-4', cells: knobs(...ENVELOPE) },
    ] },
    { id: 'voice', label: 'Voice', sections: [
      { title: 'Voice', cols: 'grid-cols-5', cells: knobs('Mode', 'Octave', 'Glide', 'Pan', 'Volume') },
      { title: 'Sends and Pitch Wheel', cols: 'grid-cols-5', cells: knobs('Delay', 'Reverb', 'Bend Range') },
      { title: 'Patch', cols: 'grid-cols-4', cells: [jack('Pitch'), jack('Gate'), jack('Left Output', true), jack('Right Output', true)] },
    ] },
    { id: 'modulation', label: 'Modulation', sections: [
      { title: 'LFO', cols: 'grid-cols-4', cells: knobs('Type', 'Target', 'Control', 'Shape', 'Rate', 'Amount', 'Fade', 'Tremolo') },
      { title: 'Modulation Envelope 1', cols: 'grid-cols-4', cells: knobs(...MODULATION_ENVELOPE) },
      { title: 'Modulation Envelope 2', cols: 'grid-cols-4', cells: knobs(...MODULATION_ENVELOPE) },
    ] },
  ],
  notes: ['Presets: the mock shows one entry; the real selector lists the Lace preset bank'],
};

export const MODULE_FACEPLATES: readonly ModuleFaceplate[] = [RINGS_MODULE, PLAITS_MODULE, BRAIDS_MODULE, LACE_MODULE];
