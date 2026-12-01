import type { FluidSynthConfig } from '@engine/fluidsynth/FluidSynthSynth';
import type { PresetFormat } from './index';

const ascii = (bytes: Uint8Array, at: number) => String.fromCharCode(...bytes.subarray(at, at + 4));

/**
 * SoundFont 2 (.sf2): one user preset per SoundFont preset (decision D2). The bytes go to the user SoundFont store and
 * the presets carry only { hash, name } of the font (decision D1); FluidSynth itself lists the presets, so no SF2
 * parsing happens in TypeScript.
 */
export const soundFontPresetFormat: PresetFormat = {
  id: 'soundfont-sf2',
  label: 'SoundFont 2',
  synthType: 'FluidSynth',
  extensions: ['.sf2'],
  // RIFF....sfbk: SID Factory II songs share the .sf2 extension
  sniff: (bytes) => ascii(bytes, 0) === 'RIFF' && ascii(bytes, 8) === 'sfbk',
  parse: async (bytes, fileName) => {
    const [{ putUserSoundFont }, { FluidSynthHost }, { DEFAULT_FLUIDSYNTH }] = await Promise.all([
      import('@engine/fluidsynth/userSoundFonts'),
      import('@engine/fluidsynth/FluidSynthHost'),
      import('@engine/fluidsynth/FluidSynthSynth'),
    ]);
    const hash = await putUserSoundFont(bytes);
    const fontName = fileName.replace(/\.sf2$/i, '');
    // Hold the host while it lists the presets; the listing loads the font under its bank offset
    const host = FluidSynthHost.acquire();
    let list: Awaited<ReturnType<typeof host.userSoundFont>['loaded']>;
    try {
      list = await host.userSoundFont(hash).loaded;
    } finally {
      host.release();
    }
    if (list.length === 0) return { presets: [], errors: [`${fileName}: FluidSynth found no presets in this SoundFont`] };
    return {
      presets: list.map((p) => {
        const name = `${fontName}: ${p.name || `Bank ${p.bank} Program ${p.program + 1}`}`;
        const fluidsynth: FluidSynthConfig = { ...DEFAULT_FLUIDSYNTH, bank: p.bank, program: p.program, userSoundFont: { hash, name: fileName } };
        return {
          name,
          synthType: 'FluidSynth' as const,
          config: { synthType: 'FluidSynth' as const, type: 'synth' as const, name, fluidsynth },
          attribution: { originalFile: fileName, format: 'soundfont-sf2' },
          notes: [`bank ${p.bank} program ${p.program}`],
        };
      }),
      errors: [],
    };
  },
  // The synth follows the config: applyConfig loads the font under its offset and sends bank and program
  apply: async (preset, target) => {
    if (!preset.config?.fluidsynth?.userSoundFont) return `${preset.name}: no SoundFont`;
    target.update({ fluidsynth: preset.config.fluidsynth });
    return null;
  },
};
