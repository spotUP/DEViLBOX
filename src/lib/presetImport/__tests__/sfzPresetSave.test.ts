/**
 * An .sfz import packs the .sfz with the samples it names into one bundle (D4: they arrive in one drop or folder pick),
 * stores it by content hash and the preset keeps only { hash, name } (D1); a song export embeds the bundle bytes.
 * Fixture: the real Karoryfer bearborg program and the real samples it names (public/data/samples is gitignored, so the
 * suite skips where the pack is not installed, e.g. CI).
 */
import { describe, it, expect, vi } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const makeGain = () => ({ gain: { value: 1 }, connect: vi.fn(), disconnect: vi.fn() });
vi.mock('@/utils/audio-context', () => ({
  getDevilboxAudioContext: () => ({ createGain: makeGain, sampleRate: 48000 }),
  noteToMidi: (n: number) => n,
}));

import { sfzPresetFormat } from '../sfz';
import { importPresetFiles } from '../index';
import { decodeSfzBundle } from '@engine/sfizz/sfzBundle';
import { embeddedUserSoundFonts, getUserSoundFont } from '@engine/fluidsynth/userSoundFonts';

const root = 'karoryfer.bear-sax';
const packDir = resolve(__dirname, `../../../../public/data/samples/${root}`);
const sfzPath = `${packDir}/Programs/bearborg/medium_center.sfz`;
const installed = existsSync(sfzPath);
const sfzText = installed ? readFileSync(sfzPath, 'utf8') : '';
const used = [...new Set([...sfzText.matchAll(/sample=\S*?([^/\s]+\.wav)/g)].map((m) => m[1]))];
const sampleBytes = (n: string) => new Uint8Array(readFileSync(`${packDir}/Samples/${n}`));

const dropped = (path: string, data: BlobPart) => {
  const file = new File([data], path.slice(path.lastIndexOf('/') + 1));
  Object.defineProperty(file, 'webkitRelativePath', { value: path });
  return file;
};

describe.skipIf(!installed)('SFZ preset import', () => {
  it('bundles the .sfz with only the samples it names, keeps the hash in the preset, and the export embeds the bundle', async () => {
    expect(used.length).toBeGreaterThan(0);
    const sfz = dropped(`${root}/Programs/bearborg/medium_center.sfz`, sfzText);
    const samples = used.map((n) => dropped(`${root}/Samples/${n}`, sampleBytes(n)));
    const unrelated = dropped(`${root}/Samples/a1_close_rr1.wav`, sampleBytes('a1_close_rr1.wav'));
    const { presets, errors } = await sfzPresetFormat.parse(new Uint8Array(await sfz.arrayBuffer()), sfz.name, { file: sfz, others: [...samples, unrelated] });
    expect(errors).toEqual([]);
    const ref = presets[0].config?.sfizz?.userSfz;
    expect(ref?.name).toBe('medium_center.sfz');
    expect(JSON.parse(JSON.stringify(presets[0].config)).sfizz.userSfz).toEqual(ref);

    const bundle = decodeSfzBundle((await getUserSoundFont(ref!.hash))!);
    expect(bundle.sfz).toBe(`${root}/Programs/bearborg/medium_center.sfz`);
    expect(bundle.files.map((f) => f.path).sort()).toEqual([bundle.sfz, ...samples.map((f) => `${root}/Samples/${f.name}`)].sort());
    expect(embeddedUserSoundFonts([ref!.hash])?.[ref!.hash]).toBeTruthy();
  });

  it('refuses an .sfz dropped without its samples, and a drop treats the samples as companions, not failed presets', async () => {
    const sfz = dropped(`${root}/Programs/bearborg/medium_center.sfz`, sfzText);
    const alone = await importPresetFiles([sfz], { save: false });
    expect(alone.presets).toEqual([]);
    expect(alone.errors[0]).toMatch(/samples/);
    const withSamples = await importPresetFiles([sfz, ...used.map((n) => dropped(`${root}/Samples/${n}`, sampleBytes(n)))], { save: false });
    expect(withSamples.errors).toEqual([]);
    expect(withSamples.presets).toHaveLength(1);
  });
});
