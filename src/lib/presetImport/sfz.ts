import type { SfizzConfig } from '@engine/sfizz/SfizzSynth';
import type { PresetFormat } from './index';

/**
 * SFZ (.sfz): the .sfz arrives with its samples in one drop or folder pick (decision D4). The .sfz, the headers it
 * includes and the samples it names are packed into one bundle (sfizz/sfzBundle) that goes to the user SoundFont store,
 * and the preset carries only { hash, name } (decision D1); Sfizz parses the opcodes, never TypeScript.
 */
export const sfzPresetFormat: PresetFormat = {
  id: 'sfz',
  label: 'SFZ',
  synthType: 'Sfizz',
  extensions: ['.sfz'],
  // Plain text with no magic; the extension decides
  sniff: () => true,
  parse: async (_bytes, fileName, drop) => {
    if (!drop) return { presets: [], errors: [`${fileName}: an SFZ needs its sample files; drop or pick its folder`] };
    const [{ packSfzBundle }, { putUserSoundFont }, { DEFAULT_SFIZZ }] = await Promise.all([
      import('@engine/sfizz/sfzBundle'),
      import('@engine/fluidsynth/userSoundFonts'),
      import('@engine/sfizz/SfizzSynth'),
    ]);
    const packed = await packSfzBundle(drop.file, drop.others);
    if (packed.missing) return { presets: [], errors: [`${fileName}: none of its samples came with it; drop or pick its whole folder`] };
    const hash = await putUserSoundFont(packed.bytes);
    const name = fileName.replace(/\.sfz$/i, '');
    const sfizz: SfizzConfig = { ...DEFAULT_SFIZZ, sfzPreset: '__file__', userSfz: { hash, name: fileName } };
    return {
      presets: [{
        name,
        synthType: 'Sfizz' as const,
        config: { synthType: 'Sfizz' as const, type: 'synth' as const, name, sfizz },
        attribution: { originalFile: fileName, format: 'sfz' },
        notes: [`${packed.files} files`],
      }],
      errors: [],
    };
  },
  // The synth follows the config: applyConfig loads the bundle by its hash
  apply: async (preset, target) => {
    if (!preset.config?.sfizz?.userSfz) return `${preset.name}: no SFZ`;
    target.update({ sfizz: preset.config.sfizz });
    return null;
  },
};
