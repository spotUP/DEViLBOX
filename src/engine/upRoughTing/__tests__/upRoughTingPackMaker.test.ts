/** A pack made here opens through the real reader with the same sounds on the same pads. Every sound is made in the test. */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import JSZip from 'jszip';
import { openTingPack } from '../upRoughTingPacks';
import { loadTingPack, tingPackTempo, tingSoundOf, tingValue, withTingValue, TING_KEY_PLACES, TING_ROOM } from '../upRoughTingKit';
import type { UpRoughTingConfig } from '../upRoughTingParams';
import { makeTingPack, tingKitForPack, tingPackFileName, tingPackNameOf, tingPackNoRoom, withoutTingPad, withTingMadeSound, withTingPadMoved, withTingSoundName } from '../upRoughTingPackMaker';

beforeAll(() => {
  vi.stubGlobal('fetch', async (url: string) => {
    const bytes = readFileSync(resolve(__dirname, '../../../../public', url.replace(/^\//, '')));
    return { text: async () => bytes.toString('utf8'), arrayBuffer: async () => new Uint8Array(bytes).buffer };
  });
});
afterAll(() => { vi.unstubAllGlobals(); });

const RATE = 22050;
/** A made tone: every frame tells its place, so a trim that is off by one shows. */
const tone = (frames: number, channels: 1 | 2 = 1) => ({ rate: RATE, channels, frames: Int16Array.from({ length: frames * channels }, (_, i) => (i * 7) % 20000 - 10000) });
const set = (config: UpRoughTingConfig, pad: number, values: Record<string, number>): UpRoughTingConfig =>
  Object.entries(values).reduce((now, [key, value]) => withTingValue(now, 'pad', pad, key, value), config);

/** Two bars at 100 BPM are 105840 frames at 22050 Hz. */
const TWO_BARS = 105840;
function madeKit(): UpRoughTingConfig {
  let kit: UpRoughTingConfig = {};
  kit = withTingMadeSound(kit, 0, { name: 'kick', ...tone(300) });
  kit = set(kit, 0, { amplitude: 150, pitch: -700 });
  kit = withTingMadeSound(kit, 14, { name: 'bass line', ...tone(110000) });
  kit = set(kit, 14, { trimStart: 1000, trimLength: TWO_BARS, playMode: 3, timeMode: 2, bars: 2 });
  kit = withTingMadeSound(kit, 30, { name: 'skank', ...tone(500, 2) });
  kit = set(kit, 30, { playMode: 3, timeMode: 1, slices: 16 });
  kit = withTingMadeSound(kit, 31, { name: 'organ', ...tone(400) });
  kit = set(kit, 31, { playMode: 3, timeMode: 1, trimStart: 10, trimLength: 200, slices: 0 });
  kit = withTingMadeSound(kit, 47, { name: 'shout', ...tone(250) });
  return set(kit, 47, { playMode: 1 });
}

describe('a pack made in DEViLBOX', () => {
  it('opens through Load Pack with every sound, pad, name, trim, loop and tempo as it was made', async () => {
    const kit = madeKit();
    const pack = await openTingPack(await makeTingPack(kit, 88), tingPackFileName('test', 88));
    expect(pack.notices).toEqual([]);
    expect(pack.sounds.map((s) => s.name).sort()).toEqual(['A10 kick.wav', 'B12 bass line.wav', 'C04 skank.wav', 'C05 organ.wav', 'D03 shout.wav']);
    expect(tingPackTempo(pack)).toBe(88);
    const loaded = loadTingPack({ pad: { 5: { sound: 9 } } }, 5, pack);
    expect(loaded.notices).toEqual([]);
    const pads = Object.keys(loaded.config.pad ?? {}).map(Number).sort((a, b) => a - b);
    expect(pads).toEqual([0, 14, 30, 31, 47]);
    const value = (pad: number, key: string) => tingValue(loaded.config, 'pad', pad, key);
    const frames = (config: UpRoughTingConfig, pad: number) => Array.from(Buffer.from(tingSoundOf(config, pad)!.pcm, 'base64'));
    // kick: level and pitch
    expect([value(0, 'amplitude'), value(0, 'pitch'), value(0, 'playMode')]).toEqual([150, -700, 0]);
    expect(frames(loaded.config, 0)).toEqual(frames(kit, 0));
    // bass line: the trim is cut into the file, two bars are 100 BPM
    expect(frames(loaded.config, 14)).toEqual(frames(kit, 14).slice(1000 * 2, (1000 + TWO_BARS) * 2));
    expect([value(14, 'playMode'), value(14, 'timeMode'), value(14, 'sampleTempo'), value(14, 'trimStart'), value(14, 'trimLength')]).toEqual([3, 1, 10000, 0, 0]);
    // skank: two channels, a loop at the tempo of the pack
    expect(tingSoundOf(loaded.config, 30)).toMatchObject({ name: 'C04 skank.wav', rate: RATE, channels: 2 });
    expect(frames(loaded.config, 30)).toEqual(frames(kit, 30));
    expect([value(30, 'playMode'), value(30, 'timeMode'), value(30, 'sampleTempo')]).toEqual([3, 1, 8800]);
    expect(frames(loaded.config, 31)).toEqual(frames(kit, 31).slice(20, 420));
    expect(value(47, 'playMode')).toBe(1);
    // a new Loop pad has 8 slices, one was turned to 16, one to none; a pad that is no loop has none in the file
    expect([14, 30, 31, 47].map((pad) => value(pad, 'slices'))).toEqual([8, 16, 0, 0]);
    expect(pack.sounds.map((s) => s.slices).sort()).toEqual([16, 8, undefined, undefined, undefined]);

    // edited again and saved again: the same pack
    const again = await openTingPack(await makeTingPack(tingKitForPack(loaded.config), 88), 'again.zip');
    expect(again.sounds.map((s) => s.name).sort()).toEqual(pack.sounds.map((s) => s.name).sort());
    expect(Object.keys(loadTingPack({}, 0, again).config.pad ?? {}).map(Number).sort((a, b) => a - b)).toEqual(pads);
    again.close();
  });

  it('with one sound opens on the pad it was made on; the WAV out of it, loaded alone, stays on the chosen pad', async () => {
    const zip = await makeTingPack(withTingMadeSound({}, TING_KEY_PLACES[0], { name: 'one take', ...tone(300) }), 125);
    const pack = await openTingPack(zip, 'My Pack 125 BPM.zip');
    expect(pack.sounds.map((s) => s.name)).toEqual(['A01 one take.wav']);
    const loaded = loadTingPack({ pad: { 5: { sound: 9 } } }, 5, pack);
    expect([loaded.pad, loaded.whole, Object.keys(loaded.config.pad!)]).toEqual([TING_KEY_PLACES[0], true, [String(TING_KEY_PLACES[0])]]);
    pack.close();
    const wav = await (await JSZip.loadAsync(zip)).file('A01 one take.wav')!.async('uint8array');
    const alone = await openTingPack(wav, 'A01 one take.wav');
    expect(loadTingPack({}, 5, alone)).toMatchObject({ pad: 5, whole: false });
    alone.close();
  });

  it('counts only the trimmed part of a sample against the memory', () => {
    // 48 pads with the same sound, each counted: a little more than the room
    const one = withTingMadeSound({}, 0, { name: 'song', rate: 48000, channels: 1, frames: new Int16Array(Math.ceil(TING_ROOM / 48) + 10) });
    const long = Array.from({ length: 48 }, (_, pad) => pad).reduce((kit, pad) => set(kit, pad, { sound: one.pad![0].sound! }), one);
    expect(tingPackNoRoom(long)).toMatch(/^No memory for song\./);
    expect(tingPackNoRoom(set(long, 0, { trimStart: 5000 }))).toBe('');
  });

  it('leaves a numbered zip of plain WAVs on the pads its names say, as before', async () => {
    const plain = await makeTingPack(withTingMadeSound(withTingMadeSound({}, 0, { name: 'x', ...tone(100) }), 1, { name: 'y', ...tone(120) }), 71);
    const made = await JSZip.loadAsync(plain), old = new JSZip();
    const [x, y] = await Promise.all(['A10 x.wav', 'A11 y.wav'].map((name) => made.file(name)!.async('uint8array')));
    old.file('800 baby g bass a 71.wav', x);
    old.file('801 baby g drms a 71.wav', y);
    const pack = await openTingPack(await old.generateAsync({ type: 'uint8array' }), 'baby 71 BPM.zip');
    const loaded = loadTingPack({}, 0, pack);
    expect(tingSoundOf(loaded.config, 12)?.name).toBe('800 baby g bass a 71.wav');
    expect(tingSoundOf(loaded.config, 0)?.name).toBe('801 baby g drms a 71.wav');
    pack.close();
  });

  it('moves, renames and clears pads without touching the others, and names the file by pack and tempo', async () => {
    let kit = madeKit();
    kit = withTingPadMoved(kit, 0, 14);
    expect([tingSoundOf(kit, 0)?.name, tingSoundOf(kit, 14)?.name, tingValue(kit, 'pad', 14, 'pitch'), tingValue(kit, 'pad', 0, 'bars')]).toEqual(['bass line', 'kick', -700, 2]);
    kit = withTingPadMoved(kit, 47, 20);
    expect([tingSoundOf(kit, 47), tingSoundOf(kit, 20)?.name]).toEqual([undefined, 'shout']);
    kit = withTingSoundName(kit, tingValue(kit, 'pad', 20, 'sound'), 'big shout');
    kit = withoutTingPad(kit, 30);
    expect(kit.sounds?.map((s) => s.name).sort()).toEqual(['bass line', 'big shout', 'kick', 'organ']);
    expect(tingPackFileName('my: pack', 87.5)).toBe('my pack 87.5 BPM.zip');
    expect(tingPackNameOf('baby 71 BPM.zip')).toEqual({ name: 'baby', tempo: 71 });
    expect(tingPackNameOf('plain.zip')).toEqual({ name: 'plain' });
    await expect(makeTingPack({}, 120)).rejects.toThrow('no sound yet');
  });
});
