import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'fs';
import { resolve } from 'path';
import { gatherCompanions, type CompanionIO } from '../companionFetch';
import { parseModuleToSong } from '../parseModuleToSong';

const data = resolve(__dirname, '../../../../public/data');
const ab = (p: string): ArrayBuffer => { const b = readFileSync(p); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };
const diskIO: CompanionIO = {
  async listing(dir) {
    const abs = resolve(data, dir);
    try { return { siblings: readdirSync(abs).filter((n) => statSync(resolve(abs, n)).isFile()) }; } catch { return null; }
  },
  async read(path) { try { return ab(resolve(data, path)); } catch { return null; } },
};

// The in-app open path for a bundled song: the module's directory is listed, the
// resolver names the partner, both travel into parseModuleToSong. An .adsc that
// arrives with its .as must come out as Audio Sculpture, never StarTrekker AM.
describe('.adsc + .as through the app open path', () => {
  it('loads turtle-ready.adsc with its bank as Audio Sculpture', async () => {
    const dir = 'songs/audio-sculpture/_unknown/';
    const name = 'turtle-ready.adsc';
    const bytes = ab(resolve(data, dir + name));
    const companions = await gatherCompanions(name, dir, bytes, diskIO);
    expect([...companions.keys()]).toEqual(['turtle-ready.adsc.as']);

    const song = await parseModuleToSong(new File([bytes], name), 0, undefined, undefined, companions);
    expect(song.name).toMatch(/\[Audio Sculpture\]$/);
    const am = song.instruments.filter((i) => i.startrekkerAM);
    expect(am.length).toBeGreaterThan(0);
    for (const inst of am) expect(inst.startrekkerAM?.variant).toBe('audioSculpture');
  });
});
