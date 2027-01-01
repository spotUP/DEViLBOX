/**
 * The panels of the five plugin windows, for stepping through a picture on a phone (FaceplateTouchFrame).
 *
 * Rectangles are in the plugin's own pixels (x, y, width, height), measured 2027-01-01 on the pictures the plugins
 * draw: edges read from the rendered canvas, then checked against it with the rectangles drawn over the picture.
 * The rectangles do not move: Surge shows its effect and its modulator inside fixed areas, Odin2 changes the module
 * inside a fixed slot, OB-Xf has one layout. `size` is the picture the rectangles were measured on; a window that
 * reports another size gets no panel buttons rather than wrong places.
 */
export interface PicturePanel { name: string; x: number; y: number; w: number; h: number }
export interface PicturePanels { size: [number, number]; panels: readonly PicturePanel[] }

const panel = (name: string, x: number, y: number, w: number, h: number): PicturePanel => ({ name, x, y, w, h });

export const PLUGIN_PANELS: Readonly<Record<string, PicturePanels>> = {
  Helm: {
    size: [992, 734],
    panels: [
      panel('Patch and volume', 0, 0, 656, 80),
      panel('Arpeggiator', 656, 0, 336, 85),
      panel('Oscillators', 8, 80, 320, 180),
      panel('Sub and mixer', 8, 260, 328, 110),
      panel('Feedback', 328, 80, 328, 86),
      panel('Filter', 336, 166, 328, 204),
      panel('Stutter', 664, 85, 156, 136),
      panel('Formant', 664, 221, 156, 149),
      panel('Distortion, delay, reverb', 820, 85, 164, 285),
      panel('Amplitude envelope', 8, 370, 320, 128),
      panel('Filter envelope', 328, 370, 336, 128),
      panel('Mod envelope', 664, 370, 320, 128),
      panel('LFOs', 8, 498, 429, 156),
      panel('Step sequencer', 437, 498, 219, 156),
      panel('Keyboard mod', 656, 498, 328, 156),
      panel('Voices and keyboard', 8, 654, 976, 74),
    ],
  },
  OBXf: {
    size: [1150, 576],
    panels: [
      panel('Master', 31, 102, 218, 84),
      panel('Global', 31, 201, 218, 268),
      panel('Oscillators', 264, 15, 220, 344),
      panel('Mixer', 500, 15, 80, 344),
      panel('Control', 264, 375, 316, 94),
      panel('Filter', 596, 15, 216, 176),
      panel('LFO', 596, 207, 216, 262),
      panel('Filter envelope', 828, 15, 290, 112),
      panel('Amplifier envelope', 828, 142, 290, 112),
      panel('Voice variation', 828, 269, 290, 200),
      panel('Patches', 31, 485, 1088, 74),
    ],
  },
  Surge: {
    size: [1141, 711],
    panels: [
      panel('Scene and patch', 0, 0, 937, 80),
      panel('Oscillator', 0, 80, 188, 421),
      panel('Pitch and play mode', 188, 80, 184, 161),
      panel('Scene pitch', 188, 241, 184, 84),
      panel('FM routing and filter configuration', 372, 80, 375, 161),
      panel('Scene output', 747, 80, 187, 161),
      panel('Filters', 372, 241, 562, 84),
      panel('Mixer', 188, 325, 184, 168),
      panel('Keytrack and waveshaper', 372, 325, 191, 176),
      panel('Filter EG', 563, 325, 184, 176),
      panel('Amp EG', 747, 325, 187, 176),
      panel('Modulation sources', 0, 501, 938, 88),
      panel('LFO', 0, 589, 935, 122),
      panel('Output and effects', 934, 0, 207, 711),
    ],
  },
  DX7: {
    size: [866, 674],
    panels: [
      panel('Operator 1', 0, 0, 291, 219),
      panel('Operator 2', 291, 0, 288, 219),
      panel('Operator 3', 579, 0, 287, 219),
      panel('Operator 4', 0, 219, 291, 219),
      panel('Operator 5', 291, 219, 288, 219),
      panel('Operator 6', 579, 219, 287, 219),
      panel('Tune, filter and cartridge', 0, 438, 332, 143),
      panel('Algorithm and feedback', 332, 438, 220, 143),
      panel('LFO', 552, 438, 185, 143),
      panel('Pitch envelope', 737, 438, 129, 143),
      panel('Keyboard', 0, 581, 866, 93),
    ],
  },
  Odin2: {
    size: [1200, 924],
    panels: [
      panel('Voices and tuning', 52, 0, 1099, 48),
      panel('Oscillator 1', 48, 52, 360, 209),
      panel('Oscillator 2', 420, 48, 360, 216),
      panel('Oscillator 3', 792, 48, 360, 216),
      panel('Filter 1', 48, 261, 360, 186),
      panel('Amplifier and distortion', 421, 264, 358, 192),
      panel('Filter 2', 792, 264, 360, 186),
      panel('Envelopes', 48, 447, 360, 201),
      panel('Filter 3', 420, 456, 360, 180),
      panel('Effects', 792, 450, 360, 183),
      panel('LFOs', 48, 648, 360, 132),
      panel('Wheels, glide and XY pad', 48, 782, 360, 140),
      panel('Arpeggiator, mod matrix, presets', 420, 636, 732, 276),
    ],
  },
};

/** The panels of a window, when its picture has the size they were measured on. */
export function panelsOfPicture(key: string | undefined, nativeWidth: number, nativeHeight: number): readonly PicturePanel[] {
  const known = key ? PLUGIN_PANELS[key] : undefined;
  if (!known || Math.abs(known.size[0] - nativeWidth) > 1 || Math.abs(known.size[1] - nativeHeight) > 1) return [];
  return known.panels;
}
