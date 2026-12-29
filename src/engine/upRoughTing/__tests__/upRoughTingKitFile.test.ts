/** The Amiga kit file: its bytes against the Python tool's, what the Amiga player's own reader holds of it, and its song against the app's replayer. */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { installRealWebAudio } from '@/test/audio/realWebAudio';
import { inlineWorkletImports } from '@engine/__tests__/workletHarness';
import { compressProject } from '@/lib/projectCompression';
import { TING_FX } from '@/lib/import/formats/commandStreamEffectGlyphs';
import type { TrackerCell } from '@/types/tracker';
import type { TingSongMessages } from '../../../../tools/ting-song-messages';

const ROOT = resolve(__dirname, '../../../..');
const PAD = 25; // the note of pad 0, MIDI 36
const hasAssembler = spawnSync('vasmm68k_mot', ['-v']).error === undefined;
let work = '', python: Buffer;
let kitFile: typeof import('../upRoughTingKitFile');
let messagesOf: (bytes: ArrayBuffer, seconds: number, passes?: number) => Promise<TingSongMessages>;

beforeAll(async () => {
  installRealWebAudio(); // before Tone
  vi.stubGlobal('fetch', async (url: string) => {
    const bytes = readFileSync(resolve(ROOT, 'public', url.replace(/^\//, '')));
    return { text: async () => bytes.toString('utf8'), arrayBuffer: async () => new Uint8Array(bytes).buffer };
  });
  work = mkdtempSync(join(tmpdir(), 'ting-kit-'));
  const made = join(work, 'python.kit'), args = [join(ROOT, 'tools/up-rough-ting-amiga.py'), '--song-kit', made];
  try { execFileSync('python3.11', args); } catch { execFileSync('python3', args); }
  python = readFileSync(made);
  const core = (name: string): string => join(ROOT, 'up-rough-ting/core', name), amiga = (name: string): string => join(ROOT, 'up-rough-ting/amiga', name);
  execFileSync('cc', ['-w', '-DHS_VOICES=0x834', '-DHV_SIZE=352', `-I${core('')}`, '-o', join(work, 'dump'), amiga('tg_kit_dump.c'), amiga('tg_play.c'),
    ...['ur_kit.c', 'ur_fx.c', 'ur_live.c', 'ur_punch.c', 'ur_voice.c'].map(core)]);
  kitFile = await import('../upRoughTingKitFile');
  ({ tingSongMessages: messagesOf } = await import('../../../../tools/ting-song-messages'));
}, 300_000);
afterAll(() => { vi.unstubAllGlobals(); rmSync(work, { recursive: true, force: true }); });

interface Held { controls: number[][]; bars: number; lanes: number[][]; sounds: number[][] }
/** What tg_play.c holds after it opened the file. */
const readBack = (bytes: Uint8Array): Held => {
  const file = join(work, 'made.kit');
  writeFileSync(file, bytes);
  return JSON.parse(execFileSync(join(work, 'dump'), [file], { encoding: 'utf8' })) as Held;
};
/** As tg_kit_dump.c sums the bytes of a sound. */
const sumOf = (pcm: Int16Array): number => pcm.reduce((sum, v) => (Math.imul(sum, 31) + (Math.min(32767, v + 128) >> 8 & 255)) >>> 0, 0);
const base64 = (pcm: Int16Array): string => Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength).toString('base64');
const cell = (more: object = {}): TrackerCell => ({ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0, ...more });

type Heard = [row: number, call: string, ...args: number[]];
/** The calls of the worklet to the core for the notes and the clock of the app: it drops the end of a note that is over or lost its voice. */
function heard(messages: readonly { message: Record<string, unknown> }[]): Heard[] {
  const code = inlineWorkletImports(readFileSync(join(ROOT, 'public/up-rough-ting/UpRoughTing.worklet.js'), 'utf8'), 'up-rough-ting'), calls: Heard[] = [];
  let worklet!: { prototype: { applyNoteEvent(ev: unknown, now: number): void } }, row = 0;
  new Function('AudioWorkletProcessor', 'registerProcessor', code)(class {}, (_: string, made: typeof worklet) => { worklet = made; });
  const self = { notes: new Map(), module: new Proxy({}, { get: (_, name) => (...args: number[]) => { calls.push([row, String(name).replace('_ur_wasm_', ''), ...args]); } }) };
  for (const { message } of messages.filter((m) => ['noteOn', 'noteOff', 'clock'].includes(String(m.message.type))).sort((a, b) => (a.message.time as number) - (b.message.time as number))) {
    row = Math.round((message.time as number) / 0.12);
    worklet.prototype.applyNoteEvent.call(self, message, message.time as number);
  }
  return calls;
}

/** The parts of a kit file, and its lanes with a velocity that a volume of 0 to 64 gives. */
function example(): { controls: number[][]; sounds: { number: number; name: string; rate: number; channels: 1; pcm: string }[]; bars: number; lanes: number[][]; file: Buffer } {
  const file = Buffer.from(python), controls: number[][] = [], sounds = [], lanes: number[][] = [];
  let at = 8;
  for (let i = file.readUInt16BE(4); i; i--, at += 8) controls.push([file[at], file[at + 1], file[at + 2], file.readInt32BE(at + 4)]);
  for (let i = file.readUInt16BE(6); i; i--) {
    const frames = file.readUInt32BE(at + 4);
    const pcm = Int16Array.from({ length: frames }, (_, n) => file.readInt8(at + 8 + n) * 256);
    sounds.push({ number: file.readUInt16BE(at), name: '', rate: file.readUInt16BE(at + 2), channels: 1 as const, pcm: base64(pcm) });
    at += 8 + (frames + 3 & ~3);
  }
  const bars = file.readUInt16BE(at + 4), count = file.readUInt16BE(at + 6);
  at += 8;
  for (let i = 0; i < count; i++, at += 4 + 2 * bars) {
    file[at + 2] = Math.round(Math.round(file[at + 2] * 64 / 127) * 127 / 64);
    lanes.push([...file.subarray(at, at + 4), ...Array.from({ length: bars }, (_, b) => file.readUInt16BE(at + 4 + 2 * b))]);
  }
  return { controls, sounds, bars, lanes, file };
}

describe('the kit file for the Amiga player', () => {
  it('has the bytes of the Python tool for the same project', async () => {
    const { controls, sounds, bars, lanes, file } = example(), total = bars * 16;
    const plays = (lane: number[], row: number): boolean => !!(lane[4 + (row >> 4)] >> (15 - (row & 15)) & 1);
    const rows = Array.from({ length: total }, (_, row) => ({
      tick: row * 6, first: row % 64 === 0,
      // a channel for each lane, and a note off where its length is over
      cells: lanes.map((lane) => {
        if (plays(lane, row)) return cell({ note: PAD + lane[0], instrument: 1, effTyp: 0xc, eff: Math.round(lane[2] * 64 / 127), ...(lane[1] && { effTyp2: TING_FX.key, eff2: lane[1] }) });
        return lane[3] && plays(lane, (row - lane[3] + total) % total) ? cell({ note: 97 }) : cell();
      }),
    }));
    const made = await kitFile.writeTingKit({
      controls, sounds, rows, muted: lanes.map(() => false), endTick: total * 6, beatTicks: 24, volume: 64, tempo: 12500, tempos: 1, swing: false, loopsInside: false, instrument: (n) => n,
    });
    expect(made.notices).toEqual([]);
    expect(readBack(made.bytes).lanes).toEqual(lanes);
    expect(Buffer.from(made.bytes).equals(file)).toBe(true);
  }, 60_000);

  const RATE = 24000, tone = Int16Array.from({ length: RATE / 10 }, (_, i) => Math.round(32767 * Math.sin((2 * Math.PI * 500 * i) / RATE)));
  const rowsOf = (length: number, at: Record<number, object>) => ({ id: 'c', name: 'c', muted: false, solo: false, volume: 80, pan: 0, instrumentId: null, color: null, rows: Array.from({ length }, (_, i) => cell(at[i])) });
  const songFile = (channels: Record<number, object>[], extra: object = {}): ArrayBuffer => compressProject(JSON.stringify({
    format: 'devilbox-song', version: '1.0.0', schemaVersion: 39, metadata: { id: 'x', name: 'x' }, bpm: 125, patternOrder: [0],
    patterns: [{ id: 'a', name: 'A', length: 32, channels: channels.map((at) => rowsOf(32, at)) }],
    instruments: [
      { id: 1, name: 'Kit', type: 'synth', synthType: 'UpRoughTing', effects: [], volume: -16, pan: 0, upRoughTing: { pad: { 0: { sound: 1 }, 1: { sound: 1, playMode: 1 }, 2: { sound: 1, playMode: 2 }, 3: { sound: 1, playMode: 3 } }, sounds: [{ number: 1, name: 'tone', rate: RATE, channels: 1, pcm: base64(tone) }] } },
      { id: 2, name: 'Lead', type: 'synth', synthType: 'Synth', effects: [], volume: -12, pan: 0 },
    ], ...extra,
  }));

  it('is read by the player as the project has it, and starts and ends the notes that the app does', async () => {
    const app = await messagesOf(songFile([
      { 0: { note: PAD, instrument: 1 }, 4: { note: PAD, instrument: 1, effTyp: 0xc, eff: 32 }, 5: { effTyp: 0xc, eff: 10 }, 6: { note: PAD }, 9: { note: PAD, instrument: 1, effTyp: TING_FX.key, eff: 72 },
        12: { note: PAD, instrument: 1, volume: 0x30 }, 14: { note: PAD }, 16: { note: PAD, instrument: 1, volume: 0x1a, effTyp: 0xc, eff: 50 }, 18: { volume: 0x24 }, 19: { note: PAD } },
      { 2: { note: PAD + 1, instrument: 1, effTyp2: TING_FX.key, eff2: 72 }, 5: { note: 97 }, 8: { note: PAD + 1, instrument: 1 }, 10: { note: PAD + 2, instrument: 1 }, 30: { note: PAD + 1, instrument: 1 } },
      { 3: { note: PAD + 3, instrument: 1 }, 17: { note: 97 }, 20: { note: PAD + 1, instrument: 1, effTyp: TING_FX.key, eff: 64 } },
    ]), 10, 2); // the second pass has what goes over the loop
    const { bytes, notices } = await kitFile.tingKitFile(1);
    expect(notices).toEqual([]);
    const held = readBack(bytes), { playedValues } = await import('../UpRoughTingSynth');
    const { useInstrumentStore } = await import('@stores/useInstrumentStore');
    expect(held.controls).toEqual(playedValues(useInstrumentStore.getState().instruments[0].upRoughTing!));
    expect(held.sounds).toEqual([[1, RATE, tone.length, sumOf(tone)]]);
    expect(held.bars).toBe(2);

    // go_song of tg_play.c, the second pass
    const player: string[] = [], until = held.lanes.map(() => 0);
    for (let row = 0; row < 64; row++) {
      held.lanes.forEach((l, i) => { if (until[i] && !--until[i] && row >= 32) player.push(`${row - 32} off ${l[0]} ${l[1]}`); });
      held.lanes.forEach((l, i) => {
        if (!(l[4 + (row >> 4 & 1)] >> (15 - (row & 15)) & 1)) return;
        if (row >= 32) player.push(`${row - 32} on ${l[0]} ${l[1]} ${l[2]}`);
        until[i] = l[1] ? l[3] : 0;
      });
    }
    // The ends that a pad does not hear (pad 1 plays its sound to the end) are not in the file
    const calls = heard(app.parts[0].messages), inApp = calls.filter(([row, call]) => call !== 'clock' && row >= 32 && row < 64);
    const ons = inApp.filter(([, call]) => call.endsWith('_on')).map(([row, call, pad, ...of]) => `${row - 32} on ${pad} ${call === 'song_on' ? (pad ? 60 : 0) : of[0]} ${of[of.length - 1]}`);
    const offs = new Set(inApp.filter(([, call, pad]) => call === 'key_off' && pad).map(([row, , pad, key]) => `${row - 32} off ${pad} ${key}`));
    expect(player.filter((e) => e.includes('on')).sort()).toEqual(ons.sort());
    expect(new Set(player.filter((e) => e.includes('off')))).toEqual(offs);
    if (hasAssembler) await soundsTheSame('modes', bytes, calls, [{ number: 1, rate: RATE, pcm: base64(tone) }], 64);
  }, 300_000);

  /** Every byte for Paula: the player with the kit file, and the core with the project's controls, sounds and calls (tg_song_check.c). */
  async function soundsTheSame(name: string, bytes: Uint8Array, calls: Heard[], sounds: { number: number; rate: number; pcm: string }[], rows: number): Promise<void> {
    const { playedValues } = await import('../UpRoughTingSynth'), { useInstrumentStore } = await import('@stores/useInstrumentStore');
    const kinds = ['clock', 'song_on', 'song_key_on', 'note_off', 'key_off'];
    const events = calls.filter(([row]) => row < rows).map(([row, call, a, b = 0, c = 0, d = 0]) => {
      expect(kinds).toContain(call);
      return [row, kinds.indexOf(call), ...(call === 'clock' ? [Math.round(a * 4), Math.round(b * 100), c, d] : [a, b, c, 0])];
    });
    expect(events.filter(([, kind]) => kind === 0)).toHaveLength(rows);
    const values = playedValues(useInstrumentStore.getState().instruments[0].upRoughTing!), kit = join(work, `${name}.kit`), project = join(work, `${name}.txt`);
    const write = (list: number[][]): void => writeFileSync(project, [values.length, ...values.flat(), sounds.length,
      ...sounds.flatMap((s) => { const b = Buffer.from(s.pcm, 'base64'), n = b.length / 2; return [s.number, s.rate, 1, n, ...Array.from({ length: n }, (_, i) => b.readInt16LE(2 * i))]; }),
      rows, list.length, ...list.flat()].join(' '));
    writeFileSync(kit, bytes);
    write(events);
    const checked = spawnSync('python3', [join(ROOT, 'tools/up-rough-ting-amiga.py'), '--work', work, '--song-check', kit, project], { encoding: 'utf8' });
    console.log(name, checked.stdout, checked.stderr);
    expect(checked.stdout).toContain('different=0 ');
    expect(checked.status).toBe(0);
    // and it hears one note that is a little softer
    const hit = events.findIndex(([, kind]) => kind === 1);
    write(events.map((e, i) => (i === hit ? [...e.slice(0, 3), e[3] >> 1, 0, 0] : e)));
    expect(spawnSync(join(work, 'tg_song_check'), [kit, project]).status).toBe(1);
  }

  // The assembler makes the 68k core; a machine without it (the build server) has the tests above
  it.skipIf(!hasAssembler)('sounds on the player as the core does with the project itself', async () => {
    const { UP_ROUGH_TING_PARAMS } = await import('../upRoughTingParams');
    const { controls, sounds, bars, lanes } = example(), total = bars * 16, kit: Record<string, Record<number, Record<string, number>>> = {};
    for (const [block, index, id, value] of controls) {
      const name = (['pad', 'group', 'master'] as const)[block];
      ((kit[name] ??= {})[index] ??= {})[UP_ROUGH_TING_PARAMS[name][id].key] = value;
    }
    const plays = (lane: number[], row: number): boolean => !!(lane[4 + (row >> 4)] >> (15 - (row & 15)) & 1);
    const names = ['Kick', 'Snare', 'Closed Hat', 'Open Hat', 'Clap', 'Rim', 'Cowbell', 'Low Tom', 'High Tom', 'Shaker', 'Cymbal', 'Rise', 'Bass', 'Stab', 'Tone'];
    const song = songFile([], {
      metadata: { id: 'ting-amiga-example', name: 'Up Rough Ting Amiga example' }, patterns: [{
        id: 'a', name: 'Song', length: total, channels: lanes.map((lane, c) => ({ ...rowsOf(total, Object.fromEntries(Array.from({ length: total }, (_, row) => [row,
          plays(lane, row) ? { note: PAD + lane[0], instrument: 1, effTyp: 0xc, eff: Math.round(lane[2] * 64 / 127), ...(lane[1] && { effTyp2: TING_FX.key, eff2: lane[1] }) }
            : lane[3] && plays(lane, (row - lane[3] + total) % total) ? { note: 97 } : {}]))), id: `c${c}`, name: `${c + 1}` })),
      }],
      instruments: [{ id: 1, name: 'Up Rough Ting', type: 'synth', synthType: 'UpRoughTing', effects: [], volume: -16, pan: 0, upRoughTing: { ...kit, sounds: sounds.map((s, i) => ({ ...s, name: names[i] })) } }],
    });
    const app = await messagesOf(song, 10, 2), { bytes, notices } = await kitFile.tingKitFile(1);
    expect(notices).toEqual([]);

    const keep = process.env.TING_KIT_KEEP; // a folder that gets the song and its kit
    if (keep) {
      writeFileSync(join(keep, 'Example.dbx'), Buffer.from(song));
      writeFileSync(join(keep, 'Example.kit'), bytes);
    }
    await soundsTheSame('example', bytes, heard(app.parts[0].messages), sounds, 2 * total);
  }, 300_000);

  it('tells what the player cannot play, and writes silence for a song without notes', async () => {
    await messagesOf(songFile([
      { 0: { note: PAD, instrument: 1, volume: 0x65 }, 1: { note: 49, instrument: 2 }, 3: { note: PAD, instrument: 1, effTyp: 4, eff: 0x11, probability: 50, flag1: 1 }, 4: { note: PAD + 60, instrument: 1 } },
    ], { masterEffects: [{ id: 'm', type: 'Reverb', enabled: true }] }), 10, 1);
    const { useAudioStore } = await import('@stores/useAudioStore');
    useAudioStore.setState({ masterEffectsBypassed: false, masterEffects: [{ id: 'm', enabled: true }] as never });
    const told = (await kitFile.tingKitFile(1)).notices.join('\n');
    for (const part of ['1 volume column effect is', '1 note of another instrument is', '1 effect command is', '1 note has a probability', '1 note has accent', '1 note is outside of the 48 pads', 'master effects']) expect(told).toContain(part);
    useAudioStore.setState({ masterEffects: [] });

    await messagesOf(songFile([{}]), 10, 1);
    const empty = await kitFile.tingKitFile(1), held = readBack(empty.bytes);
    expect([held.bars > 0, held.lanes, empty.notices]).toEqual([true, [], ['The song has no notes for this instrument, so the file plays silence.']]);
  }, 60_000);

  it('keeps a note that is longer than a lane can say, and leaves out what is not on a sixteenth', async () => {
    const at = (row: number, more: object) => ({ tick: row, first: row === 0, cells: [cell(more)] });
    const made = await kitFile.writeTingKit({
      controls: [[0, 1, 0, 1], [0, 1, 3, 1]], sounds: [{ number: 1, name: '', rate: RATE, channels: 1, pcm: base64(tone) }],
      rows: [at(0, { note: PAD + 1, instrument: 1 }), at(6 * 300, { note: 97 }), at(6 * 301 + 1, { note: PAD, instrument: 1 })],
      muted: [false], endTick: 6 * 320, beatTicks: 24, volume: 64, tempo: 12500, tempos: 1, swing: false, loopsInside: false, instrument: (n) => n,
    });
    const { lanes } = readBack(made.bytes);
    expect(lanes.map((l) => l.slice(0, 4))).toEqual([[1, 60, 0, 0], [1, 60, 127, 0]]);
    expect(lanes[0][4 + (300 >> 4)]).toBe(0x8000 >> (300 & 15));
    expect(made.notices).toEqual(['1 note is left out: the Amiga player starts notes only on sixteenths.']);
  });
});
