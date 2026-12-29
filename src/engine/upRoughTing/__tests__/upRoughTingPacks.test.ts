/** The pack reader on small packs made here: no file of a maker is in the repository. */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import JSZip from 'jszip';
import { openTingPack } from '../upRoughTingPacks';

beforeAll(() => {
  vi.stubGlobal('fetch', async (url: string) => {
    const bytes = readFileSync(resolve(__dirname, '../../../../public', url.replace(/^\//, '')));
    return { text: async () => bytes.toString('utf8'), arrayBuffer: async () => new Uint8Array(bytes).buffer };
  });
});
afterAll(() => { vi.unstubAllGlobals(); });

type Chunk = [id: string, bytes: Uint8Array | string];
const u16 = (v: number): number[] => [v & 255, v >> 8 & 255];
const u32 = (v: number): number[] => [...u16(v & 0xffff), ...u16(v >>> 16)];
const bytesOf = (b: Uint8Array | string): Uint8Array => typeof b === 'string' ? new TextEncoder().encode(b) : b;
const chunk = ([id, body]: Chunk): number[] => { const b = bytesOf(body); return [...bytesOf(id), ...u32(b.length), ...b, ...(b.length & 1 ? [0] : [])]; };

function wav(data: number[], bits = 16, channels = 1, format = 1, before: Chunk[] = [], after: Chunk[] = []): Uint8Array {
  const frame = channels * bits / 8;
  const fmt = new Uint8Array([...u16(format), ...u16(channels), ...u32(22050), ...u32(22050 * frame), ...u16(frame), ...u16(bits)]);
  const body = [...before, ['fmt ', fmt] as Chunk, ['data', new Uint8Array(data)] as Chunk, ...after].flatMap(chunk);
  return new Uint8Array([...bytesOf('RIFF'), ...u32(body.length + 4), ...bytesOf('WAVE'), ...body]);
}

/** A pad of a project: 29 bytes with the sound number in bytes 1-2, start and length in frames in 4-7 and 8-11, level in 16, release in 20; `more` sets other bytes. */
const padOf = (sound: number, frames: number, start = 0, level = 100, release = 255, more: Record<number, number> = {}): Uint8Array => { const r = new Uint8Array(29); r.set(u16(sound), 1); r.set(u32(start), 4); r.set(u32(frames), 8); r[16] = level; r[20] = release; for (const [at, value] of Object.entries(more)) r[Number(at)] = value; return r; };
/** What a pad of `padOf` says of itself when nothing else is set. */
const PLAIN = { pitch: 0, pan: 0, attack: 0, muteGroup: 0 };
function tar(files: Record<string, Uint8Array>): Uint8Array {
  const out: number[] = [];
  for (const [name, body] of Object.entries(files)) {
    const head = new Uint8Array(512);
    head.set(bytesOf(name));
    head.set(bytesOf(body.length.toString(8).padStart(11, '0')), 124);
    out.push(...head, ...body, ...new Uint8Array((512 - body.length % 512) % 512));
  }
  return new Uint8Array([...out, ...new Uint8Array(1024)]);
}

async function zip(files: Record<string, Uint8Array | string>, compression: 'STORE' | 'DEFLATE' = 'DEFLATE'): Promise<Uint8Array> {
  const z = new JSZip();
  for (const [name, body] of Object.entries(files)) z.file(name, body);
  return z.generateAsync({ type: 'uint8array', compression });
}

const PRESETS = {
  name: 'ours',
  presets: [{
    pos: 2, name: 'One', comment: 'a "line"',
    list: [{ effect: 'DELAY', time: 0.35, echo: 5e-1, BUS: 1 }, { effect: 'SSB', frequency: -500 }, { effect: 'SAMPLE' }],
    handle: { row: 0, param: 'echo', depth: -0.4 },
    shake: { target: 'lfo', param: 'speed', depth: 2 },
    lfo: { row: 1, param: 'frequency', depth: 50, shape: 'random', speed: 8, phase: 0 },
    trigger: { row: 2 },
  }],
};

describe('Up Rough Ting packs', () => {
  it('reads an effect pack from a zip, stored or packed, and as a bare config.json', async () => {
    const text = JSON.stringify(PRESETS);
    const wanted = {
      position: 2, name: 'One', comment: 'a "line"',
      rows: [{ effect: 'DELAY', bus: 1, values: { time: 0.35, echo: 0.5 } }, { effect: 'SSB', values: { frequency: -500 } }, { effect: 'SAMPLE', values: {} }],
      handle: { row: 0, param: 'echo', depth: -0.4 }, shake: { param: 'speed', depth: 2, target: 'lfo' },
      lfo: { row: 1, param: 'frequency', depth: 50 }, shape: 'random', speed: 8, phase: 0, trigger: 2,
    };
    for (const file of [await zip({ 'pack/config.json': text }, 'STORE'), await zip({ 'pack/config.json': text }), bytesOf(text)]) {
      const pack = await openTingPack(file, 'x.json');
      expect(pack.name).toBe('ours');
      expect(pack.notices).toEqual([]);
      expect(pack.sounds).toEqual([]);
      expect(pack.presets).toEqual([wanted]);
    }
  });

  it('names what it does not know, leaves it out and keeps the row numbers', async () => {
    const pack = await openTingPack(bytesOf(JSON.stringify({
      presets: [{
        pos: 0, name: 'Odd',
        list: [{ effect: 'WOBBLER', depth: 1 }, { effect: 'DIST', amount: 99, sparkle: 1 }],
        handle: { row: 0, param: 'depth', depth: 1 }, shake: { row: 1, param: 'mix', depth: 0.5 },
        lfo: { row: 1, param: 'mix', depth: 1, shape: 'triangle', speed: 1 }, trigger: { row: 1 },
      }, { pos: 7, list: [] }],
    })), 'config.json');
    expect(pack.presets).toEqual([{
      position: 0, name: 'Odd', comment: '',
      rows: [{ effect: '', values: {} }, { effect: 'DIST', values: { amount: 40 } }],
      shake: { row: 1, param: 'mix', depth: 0.5 },
    }]);
    const said = pack.notices.join('\n');
    for (const part of ['"WOBBLER" is not known', '"sparkle"', 'amount is outside its range', 'handle moves an effect', '"triangle"', 'trigger does not name', 'pos is not a whole number', 'four preset positions'])
      expect(said).toContain(part);
  });

  it('puts listed samples on the voice slots and shows the others', async () => {
    const w = wav([0, 128]);
    const list = ['a', 'b', 'c', 'd', 'e'].map((n, i) => ({ file: `${n}.wav`, playmode: ['oneshot', 'hold', 'startstop', 'spin', 'hold'][i] }));
    const pack = await openTingPack(await zip({
      'p/config.json': JSON.stringify({ samples: [...list, { file: 'gone.wav' }] }),
      'p/a.wav': w, 'p/b.wav': w, 'p/c.wav': w, 'p/d.wav': w, 'p/e.wav': w, 'p/more.wav': w, '__MACOSX/p/._a.wav': 'x', 'p/readme.txt': 'x',
    }), 'p.zip');
    expect(pack.sounds.map((s) => [s.name, s.slot, s.mode])).toEqual([
      ['a.wav', 0, 'oneshot'], ['b.wav', 1, 'hold'], ['c.wav', 2, 'startstop'], ['d.wav', 3, undefined], ['e.wav', undefined, 'hold'], ['more.wav', undefined, undefined]]);
    const said = pack.notices.join('\n');
    for (const part of ['"spin"', '"gone.wav" is not in the pack', 'four voice slots', 'readme.txt']) expect(said).toContain(part);
  });

  it('walks the chunks of a WAV and reads 8, 16, 24 bit and float', async () => {
    const odd: Chunk[] = [['JUNK', new Uint8Array(5000)], ['bext', 'abc']];
    const pack = await openTingPack(await zip({
      '1.wav': wav([0, 128, 255], 8),
      '2.wav': wav([0, 128, 255, 127, 1, 0, 0, 0], 16, 2, 1, odd, [['LGWV', 'x']]),
      '3.wav': wav([1, 0, 128, 255, 255, 127], 24),
      '4.wav': wav([...new Uint8Array(new Float32Array([-1, 0.5, 2, NaN]).buffer)], 32, 1, 3),
      '5.wav': wav([0, 0], 16, 1, 2),
      '6.wav': 'no sound',
    }), 'loose.zip');
    expect(pack.sounds.map((s) => [s.name, s.channels, s.bits, s.frames])).toEqual([['1.wav', 1, 8, 3], ['2.wav', 2, 16, 2], ['3.wav', 1, 24, 2], ['4.wav', 1, 32, 4]]);
    expect([0, 1, 2, 3].map((i) => [...pack.read(i)])).toEqual([[-32768, 0, 32512], [-32768, 32767, 1, 0], [-32768, 32767], [-32768, 16384, 32767, 0]]);
    expect(pack.notices.join('\n')).toMatch(/5\.wav: a kind of WAV[^]*6\.wav: not a WAV/);
    pack.close();
    expect(() => pack.read(0)).toThrow('closed');
  });

  it('reads the settings of the sounds of a .pak, and of its projects the sound, level and release of each pad', async () => {
    const settings = JSON.stringify({
      'sound.playmode': 'legato', 'sound.rootnote': 48, 'sound.pitch': -0.5, 'sound.pan': -3, 'sound.amplitude': 90, 'envelope.attack': 1, 'envelope.release': 255,
      'time.mode': 'bpm', 'sound.bpm': 85.5, 'sample.mode': 'multi', 'sound.new': 1,
      regions: [{ 'sample.start': 0, 'sample.end': 4, 'sample.lokey': 0, 'sample.hikey': 60, 'sound.rootnote': 48, 'sound.loopstart': 1, 'sound.loopend': 3 }, { 'sample.start': 0, 'sample.end': 2, 'sample.lokey': 60, 'sample.hikey': 127, 'sound.rootnote': 72, 'sound.loopstart': -1, 'sound.loopend': -1 }, { 'sample.start': 9 }],
    });
    const info: Chunk = ['LIST', new Uint8Array([...bytesOf('INFO'), ...chunk(['TNGE', settings + '\0\0'])])];
    const pack = await openTingPack(await zip({
      'x/meta.json': '{"info":"x","pak_version":1}', 'x/sounds/335 ours.wav': wav([0, 0, 1, 0, 2, 0, 3, 0], 16, 1, 1, [info]), 'x/projects/P02.tar': 'x',
      // sound 335 on a p01 and, with a length the sound does not have, on b p02; a number the pack has no sound for; a file that is no pad
      'x/projects/P01.tar': tar({ 'pads/a/p01': padOf(335, 4), 'pads/b/p02': padOf(335, 5), 'pads/d/p12': padOf(1005, 0, 0, 112), 'pads/d/p11': padOf(335, 3, 0, 64, 15), patterns: new Uint8Array(40), 'pads/a/p13': padOf(335, 4) }),
    }), 'x.pak');
    expect(pack.projects).toEqual([{ name: 'P02', other: 0, synths: [], pads: [] }, { name: 'P01', other: 1, synths: [{ pad: 47, synth: 6, amplitude: 112, pan: 0, attack: 0, muteGroup: 0 }], pads: [{ pad: 0, sound: 335, amplitude: 100, release: 255, ...PLAIN }, { pad: 46, sound: 335, amplitude: 64, release: 15, ...PLAIN }] }]); // a sound with key zones has no trim
    expect(pack.pak).toBe(true);
    expect(pack.sounds).toEqual([{
      name: '335 ours.wav', rate: 22050, channels: 1, bits: 16, frames: 4, number: 335, mode: 'legato', root: 48, pitch: -50, pan: -3, amplitude: 90,
      attack: 1, release: 255, tempo: 85.5, followsTempo: true, zones: [{ start: 0, end: 4, lowKey: 0, highKey: 60, root: 48, loopStart: 1, loopEnd: 3 }, { start: 0, end: 2, lowKey: 60, highKey: 127, root: 72 }],
    }]);
    const said = pack.notices.join('\n');
    for (const part of ['"sound.new"', 'key zone is not complete', '2 projects: only the sound of each pad with its level, pitch, pan, attack, release, choke and trim, the loops that start with the project, and the notes, scenes and song are read']) expect(said).toContain(part);
    expect(pack.notices).toHaveLength(3);
  });

  it('reads the part of its sound a pad of a project plays; a part outside the sound and a level outside 0 to 200 are refused', async () => {
    const pack = await openTingPack(await zip({
      'meta.json': '{"pak_version":1}', 'sounds/001 a.wav': wav([0, 0, 1, 0, 2, 0, 3, 0]),
      'projects/P01.tar': tar({ 'pads/a/p01': padOf(1, 4), 'pads/a/p02': padOf(1, 3, 1), 'pads/a/p03': padOf(1, 2, 0, 201, 0), 'pads/a/p04': padOf(1, 3, 2), 'pads/a/p05': padOf(1, 1, 0xffffffff) }),
    }), 'x.pak');
    expect(pack.projects).toEqual([{ name: 'P01', other: 2, synths: [], pads: [
      { pad: 0, sound: 1, amplitude: 100, release: 255, ...PLAIN }, { pad: 1, sound: 1, amplitude: 100, release: 255, ...PLAIN, trimStart: 1, trimLength: 3 }, { pad: 2, sound: 1, release: 0, ...PLAIN, trimStart: 0, trimLength: 2 },
    ] }]);
  });

  it('reads pitch, pan, attack and choke of a pad; what no source describes is refused and told', async () => {
    const pack = await openTingPack(await zip({
      'meta.json': '{"pak_version":1}', 'sounds/001 a.wav': wav([0, 0, 1, 0, 2, 0, 3, 0]),
      'projects/P01.tar': tar({
        'pads/a/p01': padOf(1, 4, 0, 100, 255, { 17: 0x100 - 12, 18: 16, 19: 200, 22: 1 }), 'pads/a/p02': padOf(1, 4, 0, 100, 255, { 17: 7, 18: 0x100 - 16, 22: 200 }),
        // 13 semitones, a pan of 17, a part of a semitone where only the records of 27 bytes have it
        'pads/a/p03': padOf(1, 4, 0, 100, 255, { 17: 13, 18: 17 }), 'pads/a/p04': padOf(1, 4, 0, 100, 255, { 17: 2, 26: 50 }),
        'pads/b/p01': padOf(1007, 0, 0, 90, 255, { 18: 5, 19: 30, 22: 1 }), 'pads/b/p02': padOf(1007, 0, 0, 90, 255, { 17: 3 }),
        // the record of a real box on version 1.0.4, from the post of November 2025 in the research page
        'pads/d/p01': Uint8Array.from([0, 1, 0, 0, 0, 0, 0, 0, 4, 0, 0, 0, 0, 0, 0xaa, 0x42, 0x64, 0, 0, 0, 0x0f, 1, 1, 3, 0x3c, 0, 0, 7, 0x58]),
      }),
    }), 'x.pak');
    const own = { sound: 1, amplitude: 100, release: 255 };
    expect(pack.projects[0]).toMatchObject({
      pads: [
        { pad: 0, ...own, pitch: -1200, pan: 16, attack: 200, muteGroup: 1 }, { pad: 1, ...own, pitch: 700, pan: -16, attack: 0, muteGroup: 1 },
        { pad: 2, ...own, attack: 0, muteGroup: 0 }, { pad: 3, ...own, pan: 0, attack: 0, muteGroup: 0 }, { pad: 36, ...own, release: 15, ...PLAIN, muteGroup: 1 },
      ],
      synths: [{ pad: 12, synth: 8, amplitude: 90, pan: 5, attack: 30, muteGroup: 1 }, { pad: 13, synth: 8, amplitude: 90, pan: 0, attack: 0, muteGroup: 0 }],
    });
    expect([2, 3].map((i) => pack.projects[0].pads[i].pitch)).toEqual([undefined, undefined]);
    expect(pack.projects[0].pads[2].pan).toBeUndefined();
    expect(pack.notices.join('\n')).toContain('P01: 3 pads have a pitch or a pan of a kind that is not known, not read.');
  });

  it('reads which loops start with a project; an empty pad is not counted, a list of another kind is refused', async () => {
    const loop: Chunk = ['LIST', new Uint8Array([...bytesOf('INFO'), ...chunk(['TNGE', '{"sound.playmode":"loop"}\0\0\0'])])];
    const tone = ['LIST', new Uint8Array([...bytesOf('INFO'), ...chunk(['TNGE', '{"sound.playmode":"oneshot"}\0\0'])])] as Chunk;
    const starts = (...on: number[]): Uint8Array => { const r = new Uint8Array(48); for (const i of on) r[i] = 1; return r; };
    const pads = { 'pads/a/p01': padOf(1, 4), 'pads/b/p02': padOf(1, 4), 'pads/c/p01': padOf(2, 4), 'pads/d/p01': padOf(0, 0), 'pads/d/p02': padOf(9, 4) };
    const pack = await openTingPack(await zip({
      'meta.json': '{"pak_version":1}', 'sounds/001 a.wav': wav([0, 0, 1, 0, 2, 0, 3, 0], 16, 1, 1, [loop]), 'sounds/002 b.wav': wav([0, 0, 1, 0, 2, 0, 3, 0], 16, 1, 1, [tone]),
      'projects/P01.tar': tar({ live: starts(0, 13), ...pads }),
      'projects/P02.tar': tar({ live: starts(13, 24, 36), ...pads }), // a one-shot and an empty pad cannot start
      'projects/P03.tar': tar({ live: new Uint8Array(48).fill(2), ...pads }),
      'projects/P04.tar': tar({ live: new Uint8Array(47), ...pads }),
    }), 'x.pak');
    expect(pack.projects.map((p) => p.starts)).toEqual([[0, 13], [13], undefined, undefined]);
    expect(pack.projects[0]).toMatchObject({ other: 1 });
    expect(pack.projects[0].synths).toEqual([]);
    const said = pack.notices.join('\n');
    for (const part of ['P02: 2 pads in its list', 'P03: its list of loops', 'P04: its list of loops']) expect(said).toContain(part);
  });

  // Synthetic: made here after the research page. They prove the reader, not that the box writes velocity, length and scenes this way.
  describe('patterns and scenes of a project, synthetic files', () => {
    type Record8 = [tick: number, pad: number, key: number, velocity: number, length: number];
    const records = (notes: Record8[]): number[] => notes.flatMap(([tick, pad, key, velocity, length]) => [...u16(tick), pad, key, velocity, ...u16(length), 0xa5]);
    const short = (bars: number, notes: Record8[]): Uint8Array => new Uint8Array([0, bars, ...u16(notes.length), ...records(notes)]);
    const long = (bars: number, notes: Record8[]): Uint8Array => new Uint8Array([1, bars, 0xff, 0xff, ...u16(notes.length), ...records(notes)]);
    const scenes = (list: number[][], selected = 1, song: number[] = [], size = 712): Uint8Array => {
      const r = new Uint8Array(size);
      list.forEach((s, i) => r.set([...s, ...(s.length === 4 ? [4, 4] : [])], 7 + 6 * i));
      r[604] = selected;
      if (size > 612) { r[612] = song.length; r.set(song, 613); }
      return r;
    };
    const open = async (files: Record<string, Uint8Array>) => {
      const pack = await openTingPack(await zip({ 'meta.json': '{"pak_version":1}', 'sounds/001 a.wav': wav([0, 0, 1, 0]), 'projects/P01.tar': tar({ 'pads/a/p01': padOf(1, 2), ...files }) }), 'x.pak');
      return { project: pack.projects[0], said: pack.notices.join('\n') };
    };
    const REFUSED = 'No pattern and no scene of this project is read; its sounds are.';

    it('reads both headers, each note with its own velocity and 16-bit length, the scenes, the selected scene and the song', async () => {
      const { project, said } = await open({
        'patterns/a01': short(1, [[0, 0, 60, 1, 24], [383, 88, 127, 127, 700], [48, 1, 9, 9, 9]]), 'patterns/d12': long(2, [[384, 8, 48, 90, 96]]),
        scenes: scenes([[1, 0, 0, 12], [0, 0, 0, 0], [1, 2, 3, 4]], 3, [3, 1, 3]),
      });
      expect(project.patterns).toEqual([
        { group: 0, number: 1, bars: 1, notes: [{ tick: 0, pad: 0, key: 60, velocity: 1, length: 24 }, { tick: 383, pad: 11, key: 127, velocity: 127, length: 700 }] },
        { group: 3, number: 12, bars: 2, notes: [{ tick: 384, pad: 1, key: 48, velocity: 90, length: 96 }] },
      ]);
      expect(project).toMatchObject({ scenes: [{ number: 1, patterns: [1, 0, 0, 12] }, { number: 3, patterns: [1, 2, 3, 4] }], scene: 3, song: [3, 1, 3] });
      for (const part of ['1 fader movements', 'The last byte of a note is not known and not used']) expect(said).toContain(part);
      expect(said).not.toContain(REFUSED);
    });

    it('leaves out a record that is no known note and a scene that is not in 4/4, and says so', async () => {
      const { project, said } = await open({
        'patterns/a01': short(1, [[0, 4, 60, 100, 24], [384, 0, 60, 100, 24], [0, 0, 60, 0, 24], [24, 0, 60, 100, 24]]), scenes: scenes([[1, 0, 0, 0], [1, 0, 0, 0, 3, 4]]),
      });
      expect(project.patterns?.[0].notes.map((n) => n.tick)).toEqual([24]);
      expect(project.scenes?.map((s) => s.number)).toEqual([1]);
      for (const part of ['3 records in the patterns are no note', '1 scenes are not in 4/4']) expect(said).toContain(part);
    });

    it.each<[string, Record<string, Uint8Array>]>([
      ['another first byte', { 'patterns/a01': new Uint8Array([2, 1, 0, 0]) }],
      ['a header of 1 without the two bytes 255', { 'patterns/a01': new Uint8Array([1, 1, 1, 0, ...records([[0, 0, 60, 100, 24]])]) }],
      ['a count that does not fit the size', { 'patterns/a01': short(1, [[0, 0, 60, 100, 24]]).slice(0, 11) }],
      ['a scene file of another size', { scenes: scenes([[1, 0, 0, 0]], 1, [], 700) }],
    ])('refuses the patterns and scenes of a project with %s, and keeps its sounds', async (_name, wrong) => {
      const { project, said } = await open({ 'patterns/b01': short(1, [[0, 0, 60, 100, 24]]), scenes: scenes([[0, 1, 0, 0]]), ...wrong });
      expect(project).toEqual({ name: 'P01', other: 0, synths: [], pads: [{ pad: 0, sound: 1, amplitude: 100, release: 255, ...PLAIN }] });
      expect(said).toContain(REFUSED);
    });
  });

  it('survives cut and damaged files', async () => {
    const whole = await zip({ 'config.json': JSON.stringify(PRESETS), 'a.wav': wav([1, 0, 2, 0]) });
    for (let n = 0; n < whole.length; n += 7) {
      await openTingPack(whole.slice(0, n), 'cut.zip');
      const bent = whole.slice();
      bent[n] ^= 0xff;
      const pack = await openTingPack(bent, 'bent.zip');
      pack.sounds.forEach((_, i) => { try { pack.read(i); } catch (e) { expect(String(e)).toContain('damaged'); } });
    }
    expect((await openTingPack(bytesOf('{"presets":[{"pos":0,"list":[{"effect":'), 'config.json')).notices.join()).toContain('damaged after');
    expect((await openTingPack(bytesOf('hello'), 'x.txt')).notices).toHaveLength(1);
  });
});
