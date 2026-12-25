/**
 * Keys on SynTracker, Leggless Music Editor and GlueMon instruments (owner 2026-12-20: "nothing happens when i twist
 * knobs or draw in the syntrackre editor").
 *
 * A key played a looped start wave (SynTracker) or nothing (the other two). It now runs on a parked second player of
 * the format (nuade-wasm patches 0010-0012). Path here: file -> parser -> import retag -> keyVoiceConfig -> the synth ->
 * the real Nuade.wasm -> samples. Each key is compared with the song's own first note of that instrument, and a
 * SynTracker edit goes through the store's updateInstrument.
 */
import { describe, it, expect, vi, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { InstrumentConfig } from '@/types/instrument';
import type { TrackerSong } from '@/engine/TrackerReplayer';

vi.mock('@/engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: () => () => Promise.resolve() });
  return { getToneEngine: () => engine };
});
vi.mock('@stores/useInstrumentTypeStore', () => ({
  useInstrumentTypeStore: { getState: () => ({ resetClassified: () => {}, classifyInstruments: () => {} }) },
}));
vi.mock('@/stores/useNotificationStore', () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock('@/utils/audio-context', async (orig) => {
  const gain = () => ({ gain: { value: 1 }, connect() {}, disconnect() {} });
  return { ...(await orig<object>()), getDevilboxAudioContext: () => ({ currentTime: 0, createGain: gain }) };
});
/** NuadeEngine's key calls on the real WASM, as public/nuade/Nuade.worklet.js makes them. */
const wasm = vi.hoisted(() => ({ open: (_b: ArrayBuffer, _p: string, _n: string): void => {}, on: (_i: number, _n: number): void => {}, off: (): void => {}, opened: null as ArrayBuffer | null, opens: 0 }));
vi.mock('@/engine/nuade/NuadeEngine', () => {
  const engine = {
    output: { connect() {}, disconnect() {}, gain: { value: 1 } },
    keyLoad: async (bytes: ArrayBuffer, playerId: string, name: string) => {
      if (wasm.opened === bytes) return;
      wasm.opened = bytes;
      wasm.opens++;
      wasm.open(bytes, playerId, name);
    },
    keyOn: (i: number, n: number) => wasm.on(i, n),
    keyOff: () => wasm.off(),
    get keyModuleOpens() { return wasm.opens; },
    swapModule: () => {},
  };
  return { NuadeEngine: { hasInstance: () => true, getInstance: () => engine } };
});

import { NuadeHeadless } from '../nuade/nuadeHeadless';
import { cstr, heapBytes } from '../nuade/nuadeModule';
import { keyVoiceConfig } from '../keyVoiceConfig';
import { SynTrackerSynth } from '../syntracker/SynTrackerSynth';
import { LMESynth } from '../lme/LMESynth';
import { GlueMonSynth } from '../gluemon/GlueMonSynth';
import { MajorTomSynth } from '../majortom/MajorTomSynth';
import { AProSysSynth } from '../aprosys/AProSysSynth';
import { dedicatedEngineSynthType } from '@/lib/import/parsers/withFallback';
import { parseSynTrackerFile } from '@/lib/import/formats/SynTrackerParser';
import { parseLMEFile } from '@/lib/import/formats/LMEParser';
import { parseGlueMonFile } from '@/lib/import/formats/GlueMonParser';
import { parseMajorTomFile } from '@/lib/import/formats/MajorTomParser';
import { useFormatStore } from '@/stores/useFormatStore';
import { useInstrumentStore } from '@/stores/useInstrumentStore';

const SONGS = join(__dirname, '../../../public/data/songs');
const RATE = 48000;
/** MIDI key of grid note 0. */
const MIDI_OF_GRID_0 = 11;
const VOICES = { SynTrackerSynth, LMESynth, GlueMonSynth, MajorTomSynth, AProSysSynth };
const rms = (a: Float32Array): number => Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length);

let nu: NuadeHeadless;
beforeAll(async () => {
  nu = await NuadeHeadless.create(RATE);
  const m = nu.m;
  wasm.open = (b, playerId, name) => {
    const bytes = new Uint8Array(b);
    expect(m._nw_key_open(heapBytes(m, bytes), bytes.length, cstr(m, name), cstr(m, playerId), 0)).toBe(0);
  };
  wasm.on = (i, n) => { m._nw_key_on(i, n); };
  wasm.off = () => { m._nw_key_off(); };
});

function keySamples(frames: number): Float32Array {
  const m = nu.m, block = 1024, ptr = m._malloc(block * 2 * 4), out = new Float32Array(frames + block);
  for (let at = 0; at < frames; at += block) {
    const n = m._nw_key_render(ptr, block);
    const f = m.HEAPF32.subarray(ptr >> 2, (ptr >> 2) + n * 2);
    for (let i = 0; i < n; i++) out[at + i] = f[i * 2] + f[i * 2 + 1];
  }
  m._free(ptr);
  return out.slice(0, frames);
}

async function load(file: string, parse: (b: ArrayBuffer, f: string) => TrackerSong): Promise<{ song: TrackerSong; bytes: Uint8Array }> {
  const bytes = new Uint8Array(readFileSync(join(SONGS, file)));
  const song = parse(bytes.slice().buffer, file);
  useFormatStore.setState({ nuadeFileData: bytes.slice().buffer, uadeEditableFileData: null } as never);
  useInstrumentStore.getState().loadInstruments(song.instruments);
  await Promise.resolve(); // the store sets the list in a microtask
  return { song, bytes };
}

/** The voice the app builds for the instrument (InstrumentFactory), keyed and released. */
async function press(inst: InstrumentConfig, midi: number, frames: number): Promise<Float32Array> {
  const type = keyVoiceConfig({ ...inst, synthType: dedicatedEngineSynthType(inst) } as InstrumentConfig).synthType;
  expect(Object.keys(VOICES), `instrument ${inst.id} has a key voice`).toContain(type);
  const synth = new VOICES[type as keyof typeof VOICES]();
  synth.setInstrumentNumber(inst.id);
  await synth.setInstrument();
  const started = vi.spyOn(wasm, 'on');
  synth.triggerAttack(midi);
  await vi.waitFor(() => expect(started).toHaveBeenCalled());
  started.mockRestore();
  const out = keySamples(frames);
  synth.triggerRelease();
  keySamples(RATE * 2);
  return out;
}

/** Best normalised correlation of `a` with `b` over small start offsets; 1 = same sound at another gain. */
function likeness(a: Float32Array, b: Float32Array, reach = 1200): number {
  const n = Math.min(a.length, b.length) - reach;
  let best = -1;
  for (const [x, y] of [[a, b], [b, a]]) {
    for (let lag = 0; lag < reach; lag++) {
      let xy = 0, xx = 0, yy = 0;
      for (let i = 0; i < n; i++) { xy += x[i + lag] * y[i]; xx += x[i + lag] ** 2; yy += y[i] ** 2; }
      if (xx && yy) best = Math.max(best, xy / Math.sqrt(xx * yy));
    }
  }
  return best;
}

/** One voice of the song alone, from its start. */
function stem(file: string, playerId: string, bytes: Uint8Array, voice: number, seconds: number): Float32Array {
  nu.open(bytes, file, playerId);
  wasm.opened = null; // opening a song closes the key player; the worklet opens it again
  nu.start(0);
  return nu.render(RATE * seconds, true).voices[voice];
}
const onset = (a: Float32Array): Float32Array => a.slice(a.findIndex((v) => v !== 0));
/** Loudness per 50 ms, scaled to its sum. */
const envelope = (a: Float32Array): number[] => {
  const levels = Array.from({ length: 10 }, (_, i) => rms(a.slice(i * 2400, (i + 1) * 2400)));
  const sum = levels.reduce((x, y) => x + y, 0);
  return levels.map((v) => v / sum);
};
/** Frames compared: below one row of every case, so no second note is in it. */
const HEAD = 3000;
const instrument = (id: number): InstrumentConfig => useInstrumentStore.getState().instruments.find((i) => i.id === id)!;
/** Every instrument that has a key voice. */
const voiced = () => useInstrumentStore.getState().instruments
  .filter((i) => keyVoiceConfig({ ...i, synthType: dedicatedEngineSynthType(i) } as InstrumentConfig).synthType in VOICES);

const SYN = 'syntracker/tip tap tribe.synmod';
const STORM = 'syntracker/storm.synmod';
const LME = 'leggless-music-editor/the punisher gameover.lme';
const GLUE = 'gluemon/memphis.glue';
const MTOM = 'major-tom/pseudofever.arp';

describe('SynTracker keys', () => {
  // Cells without an effect, on a voice where nothing ran before.
  it.each([
    [SYN, 2, 2, 64, 5],
    ['syntracker/grey day.synmod', 1, 0, 68, 2],
    ['syntracker/syntheticremixes.synmod', 1, 0, 49, 5],
  ])('%s: a key sounds as the song plays the instrument (voice %i, row %i)', async (file, voice, row, note, id) => {
    const { song, bytes } = await load(file, parseSynTrackerFile);
    expect(song.patterns[song.songPositions[0]].channels[voice].rows[row]).toMatchObject({ note, instrument: id, effTyp: 0 });
    const played = onset(stem(file, 'syntracker', bytes, voice, 2)).slice(0, HEAD);
    const midi = note + MIDI_OF_GRID_0;
    expect(likeness(played, onset(await press(instrument(id), midi, RATE)).slice(0, HEAD))).toBeGreaterThan(0.99);
    expect(likeness(played, onset(await press(instrument(id), midi + 1, RATE)).slice(0, HEAD)), 'a semitone off').toBeLessThan(0.97);
  });

  it('a volume or wave edit is heard on the next key, and undoing it gives the old sound', async () => {
    await load(STORM, parseSynTrackerFile);
    const key = async () => onset(await press(instrument(1), 48, RATE)).slice(0, 24000);
    const edit = (synTracker: Partial<NonNullable<InstrumentConfig['synTracker']>>) =>
      useInstrumentStore.getState().updateInstrument(1, { synTracker: { ...instrument(1).synTracker!, ...synTracker } });
    const { volume, wave } = instrument(1).synTracker!;
    const before = await key();
    expect(rms(before)).toBeGreaterThan(0.01);

    edit({ volume: Math.round(volume / 4) });
    const quiet = rms(await key()) / rms(before);
    expect(quiet).toBeGreaterThan(0.1);
    expect(quiet).toBeLessThan(0.4);

    // Four cycles of a square in the 32 steps: two octaves up.
    edit({ volume, wave: wave.map((_, i) => (i % 8 < 4 ? 100 : -100)) });
    expect(likeness((await key()).slice(0, HEAD), before.slice(0, HEAD))).toBeLessThan(0.8);

    edit({ wave });
    // The player's tick runs on between keys, so a press starts at another phase.
    expect(likeness(await key(), before)).toBeGreaterThan(0.99);
  });

  it('a volume edit is heard on the held key; a change that touches no module byte does not restart it', async () => {
    await load(STORM, parseSynTrackerFile);
    const synth = new SynTrackerSynth();
    synth.setInstrumentNumber(1);
    const started = vi.spyOn(wasm, 'on');
    synth.triggerAttack(48);
    await vi.waitFor(() => expect(started).toHaveBeenCalledTimes(1));
    const before = rms(onset(keySamples(RATE)).slice(0, 24000));
    expect(before).toBeGreaterThan(0.01);

    const { volume } = instrument(1).synTracker!;
    useInstrumentStore.getState().updateInstrument(1, { synTracker: { ...instrument(1).synTracker!, volume: Math.round(volume / 4) } });
    await vi.waitFor(() => expect(started).toHaveBeenCalledTimes(2));
    const quiet = rms(onset(keySamples(RATE)).slice(0, 24000)) / before;
    expect(quiet).toBeGreaterThan(0.1);
    expect(quiet).toBeLessThan(0.4);

    useInstrumentStore.getState().updateInstrument(1, { name: 'renamed' });
    await new Promise((r) => setTimeout(r, 250));
    expect(started).toHaveBeenCalledTimes(2);
    started.mockRestore();
    synth.triggerRelease();
    synth.dispose();
    keySamples(RATE * 2);
  });

  it('sample slots keep the sample voice; every synth slot of the song sounds', async () => {
    const { song } = await load(STORM, parseSynTrackerFile);
    for (const inst of song.instruments.filter((i) => !i.synTracker)) expect(keyVoiceConfig(inst)).toBe(inst);
    const synths = voiced();
    expect(synths.map((i) => i.id)).toEqual(song.instruments.filter((i) => i.synTracker).map((i) => i.id));
    // The player makes no sound from an empty wave or an envelope that never rises.
    const drawn = synths.filter(({ synTracker: s }) => s!.volume > 0 && s!.wave.some((v) => v !== 0) && s!.envelope.some((e) => e.amount > 0));
    expect(drawn.length).toBeGreaterThan(2);
    for (const inst of drawn) {
      expect(rms(await press(inst, 48, RATE / 2)), `instrument ${inst.id}`).toBeGreaterThan(0.001);
    }
  });

  it('an instrument made outside the song holds its note at any number: the module keeps blank blocks for its unused slots', async () => {
    await load(STORM, parseSynTrackerFile);
    const made = { ...instrument(1), id: 9, synthType: 'SynTrackerSynth', synTracker: undefined } as InstrumentConfig;
    useInstrumentStore.setState((s) => ({ instruments: [...s.instruments.filter((i) => i.id !== 9), made] }));
    // The end of the key: slot 0 of this song is a click of one tick.
    expect(rms((await press(made, 48, RATE / 2)).slice(-RATE / 10))).toBeGreaterThan(0.001);
  });
});

describe('Leggless Music Editor keys', () => {
  it.each([[1, 0, 13, 2], [2, 0, 25, 3], [3, 3, 25, 3]])('a key sounds as the song plays the instrument (voice %i, row %i)', async (voice, row, note, id) => {
    const { song, bytes } = await load(LME, parseLMEFile);
    expect(song.patterns[song.songPositions[0]].channels[voice].rows[row]).toMatchObject({ note, instrument: id });
    const played = onset(stem(LME, 'legglessmusiceditor', bytes, voice, 2)).slice(0, HEAD);
    expect(likeness(played, onset(await press(instrument(id), note + MIDI_OF_GRID_0, RATE)).slice(0, HEAD))).toBeGreaterThan(0.99);
  });

  it('instrument 1 fades in as in the song (its samples never repeat, so the loudness is compared)', async () => {
    const { bytes } = await load(LME, parseLMEFile);
    const played = envelope(stem(LME, 'legglessmusiceditor', bytes, 0, 1));
    envelope(await press(instrument(1), 36, RATE)).forEach((v, i) => expect(Math.abs(v - played[i])).toBeLessThan(0.01));
  });

  it('every wave instrument sounds; 4 and 5 are samples', async () => {
    await load(LME, parseLMEFile);
    expect(voiced().map((i) => i.id)).toEqual([1, 2, 3, 6]);
    for (const inst of voiced()) expect(rms(await press(inst, 36, RATE / 2)), `instrument ${inst.id}`).toBeGreaterThan(0.001);
  });
});

describe('GlueMon keys', () => {
  it('a wave and a drum sound as the song plays them', async () => {
    const { song, bytes } = await load(GLUE, parseGlueMonFile);
    const rowFrames = song.initialSpeed * (RATE / 50);
    const cell = (pos: number, voice: number, row: number) => song.patterns[song.songPositions[pos]].channels[voice].rows[row];
    expect(cell(0, 1, 14)).toMatchObject({ note: 34, instrument: 2 });
    const wave = onset(stem(GLUE, 'gluemon', bytes, 1, 4)).slice(0, HEAD);
    expect(likeness(wave, onset(await press(instrument(2), 34 + MIDI_OF_GRID_0, RATE)).slice(0, HEAD))).toBeGreaterThan(0.99);

    expect(cell(6, 3, 9).instrument).toBe(6);
    const at = (6 * song.patterns[song.songPositions[0]].length + 9) * rowFrames;
    const drum = stem(GLUE, 'gluemon', bytes, 3, 20).slice(at, at + HEAD);
    // The drum ignores the key's pitch.
    for (const midi of [30, 60]) {
      expect(likeness(drum, (await press(instrument(6), midi, RATE)).slice(0, HEAD))).toBeGreaterThan(0.99);
    }
  });

  it('every instrument sounds', async () => {
    await load(GLUE, parseGlueMonFile);
    expect(voiced()).toHaveLength(11);
    for (const inst of voiced()) expect(rms(await press(inst, 36, RATE / 2)), `instrument ${inst.id}`).toBeGreaterThan(0.001);
  });
});

describe('Major Tom keys', () => {
  it('the first note of a voice sounds under the key as the song plays it, at its pitch', async () => {
    const { song, bytes } = await load(MTOM, parseMajorTomFile);
    const layout = song.uadePatternLayout ?? song.uadeVariableLayout;
    let compared = 0;
    for (let voice = 0; voice < 4; voice++) {
      const cells = song.songPositions.flatMap((p) => song.patterns[p].channels[voice].rows.map((c, row) => ({ ...c, transpose: layout?.playTranspose?.(p, row, voice) ?? 0 })));
      const first = cells.find((c) => c.note > 0 && c.instrument > 0);
      if (!first) continue;
      const heard = stem(MTOM, 'majortom', bytes, voice, 20);
      if (!heard.some((v) => v !== 0)) continue;
      const key = await press(instrument(first.instrument), first.note + first.transpose + MIDI_OF_GRID_0, RATE);
      const same = likeness(onset(heard).slice(0, HEAD), onset(key).slice(0, HEAD));
      console.log(`[majortom] voice ${voice}`, JSON.stringify(first), same.toFixed(4));
      expect(same, `voice ${voice} instrument ${first.instrument} note ${first.note}`).toBeGreaterThan(0.98);
      compared++;
    }
    expect(compared).toBeGreaterThanOrEqual(2);
  });

  it('every instrument the song uses sounds', async () => {
    const { song, bytes } = await load(MTOM, parseMajorTomFile);
    const used = new Set(song.patterns.flatMap((p) => p.channels.flatMap((c) => c.rows.filter((r) => r.note > 0 && r.instrument > 0).map((r) => r.instrument))));
    expect(used.size).toBe(22);
    // An instrument whose volume sequence holds only zeros is a cut, silent in the song too (instrument 1).
    const cut = (id: number): boolean => { const at = 0x440 + bytes[0x340 + id * 4] * 64; return bytes.subarray(at, at + 64).every((b) => b === 0); };
    const silent: number[] = [];
    for (const id of used) if (rms(await press(instrument(id), 48, RATE / 2)) < 0.001) silent.push(id);
    expect(silent).toEqual([...used].filter(cut));
    expect(silent.length).toBeLessThan(3);
  });
});

it('the synths play outside their songs, on the standalone module', async () => {
  const fetched = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => new Response(readFileSync(join(SONGS, '../..', decodeURI(String(url))))));
  const slots = [(await load(STORM, parseSynTrackerFile)).song.instruments[0], ...['LMESynth', 'GlueMonSynth', 'MajorTomSynth'].map((synthType) => ({ id: 40, name: '', type: 'synth', synthType, effects: [], volume: 0, pan: 0 }))] as InstrumentConfig[];
  useFormatStore.setState({ nuadeFileData: null, uadeEditableFileData: null } as never);
  for (const [k, inst] of slots.entries()) {
    const moved = { ...inst, id: 40 + k };
    useInstrumentStore.getState().loadInstruments([moved]);
    await Promise.resolve();
    expect(rms(await press(moved, 48, RATE / 2)), inst.synthType).toBeGreaterThan(0.001);
  }
  expect(fetched).toHaveBeenCalledTimes(4);
  fetched.mockRestore();
});

// Number 1 of the standalone module is a cut, 32 names the same silent sequence, 29 and 57 wrapped onto number 1, and
// from 64 the number was looked up past the end of the instrument table.
it('a new instrument sounds under any number without a song', async () => {
  const fetched = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => new Response(readFileSync(join(SONGS, '../..', decodeURI(String(url))))));
  useFormatStore.setState({ nuadeFileData: null, uadeEditableFileData: null } as never);
  const silent: number[] = [];
  for (const id of [1, 2, 28, 29, 30, 32, 57, 63, 64, 65, 100, 200]) {
    const inst = { id, name: '', type: 'synth', synthType: 'MajorTomSynth', effects: [], volume: 0, pan: 0 } as unknown as InstrumentConfig;
    useInstrumentStore.getState().loadInstruments([inst]);
    if (rms(await press(inst, 48, RATE / 2)) < 0.001) silent.push(id);
  }
  fetched.mockRestore();
  expect(silent).toEqual([]);
});

// Number 5 of the standalone module makes a 16-byte wave: the player's 48 periods sound it from MIDI 48 to 95 only.
it('a new AProSys instrument sounds on the usual keys under any number without a song', async () => {
  const fetched = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => new Response(readFileSync(join(SONGS, '../..', decodeURI(String(url))))));
  useFormatStore.setState({ nuadeFileData: null, uadeEditableFileData: null } as never);
  const silent: string[] = [];
  for (const id of [1, 4, 5, 6, 9, 14, 23, 32]) {
    const inst = { id, name: '', type: 'synth', synthType: 'AProSysSynth', effects: [], volume: 0, pan: 0 } as unknown as InstrumentConfig;
    useInstrumentStore.getState().loadInstruments([inst]);
    for (const midi of [36, 48, 60]) if (rms(await press(inst, midi, RATE / 2)) < 0.001) silent.push(`${id}:${midi}`);
  }
  fetched.mockRestore();
  expect(silent).toEqual([]);
});

it('a song keeps its own AProSys instrument 5, which has no note below MIDI 48', async () => {
  const bytes = readFileSync(join(SONGS, 'aprosys/action.aps'));
  const inst = { id: 5, name: '', type: 'synth', synthType: 'AProSysSynth', effects: [], volume: 0, pan: 0 } as unknown as InstrumentConfig;
  useInstrumentStore.getState().loadInstruments([inst]);
  useFormatStore.setState({ nuadeFileData: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), uadeEditableFileData: null } as never);
  const synth = new AProSysSynth();
  synth.setInstrumentNumber(5);
  await synth.setInstrument();
  const on = vi.spyOn(wasm, 'on');
  for (const midi of [36, 48]) {
    synth.triggerAttack(midi);
    await new Promise((r) => setTimeout(r, 20));
    synth.triggerRelease();
    keySamples(RATE * 2);
  }
  expect(on.mock.calls.map(([number, index]) => [number, index])).toEqual([[4, 0]]);
  on.mockRestore();
  useFormatStore.setState({ nuadeFileData: null } as never);
});
