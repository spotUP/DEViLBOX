/**
 * Songs whose instruments were empty, so a key was silent: the sounds are in a separate file (Infogrames, Maximum
 * Effect, SynthPack), in the song as short waves (Ben Daglish SID, Janko Mrsic-Flogel) or in the player itself (David
 * Hanney). The rows are the output of the format's own player (third-party/nuade/players), not of the importer.
 *
 * Pitch: file -> load route -> the instrument a grid cell plays. Its bytes at the cell's note are compared with that note
 * of the song in nuade (that voice alone, each byte held, as Paula does) and with the ToneEngine key at that note
 * (rendered offline, a line from byte to byte, as the Sampler does). Held and drawn differ by up to a quarter on a
 * bright sample, so the song and the key are never compared with each other directly.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { installRealWebAudio, resolveWorkletsFromPublic, servePublicToFetch } from '@/test/audio/realWebAudio';
import { NuadeHeadless } from '@/engine/nuade/nuadeHeadless';
import { importThroughUade } from '@/engine/__tests__/uadeImportHarness';
import { SR, instrumentBytes, renderKeys } from '@/engine/__tests__/uadeKeyHarness';
import type { InstrumentConfig } from '@typedefs/instrument';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { xmNoteToToneJS } from '@/lib/xmConversions';
import { analyseJankoMrsicFlogel } from '../formats/JankoMrsicFlogelParser';
import { expectPlayerSample, gridInstrumentsMissing, samplers, songFile, type PlayerRow } from './helpers/playerInstruments';

installRealWebAudio();
resolveWorkletsFromPublic();
servePublicToFetch();

const WINDOW = 1600, REACH = 240, LAGS = 900; // LAGS: more than a cycle of the longest wave here
const TICK = SR / 50;

/**
 * The transposition, in cents, at which the bytes of `inst` played at grid note `note` are most like `heard`, and that
 * likeness (1 = same sound). `held`: each byte stands until the next one, else a line is drawn between them.
 */
function bestPitch(heard: Float32Array, inst: InstrumentConfig, note: number, held: boolean, window = WINDOW): { cents: number; like: number } {
  const { bytes, loop, loopStart, loopEnd } = instrumentBytes(inst)!;
  const byteAt = (j: number) => bytes[loop && j >= loopEnd ? loopStart + ((j - loopStart) % (loopEnd - loopStart)) : j] ?? 0;
  const lead = bytes.findIndex((v) => v !== 0);
  let best = { cents: 0, like: -1 };
  const tryCents = (cents: number) => {
    const step = (inst.sample!.sampleRate! * 2 ** ((note - 25) / 12 + cents / 1200)) / SR; // grid note 25 plays the sample's own rate
    const first = Math.ceil(lead / step) + REACH;
    const k = Float32Array.from({ length: window }, (_, i) => {
      const at = (first + i) * step, j = Math.floor(at);
      return held ? byteAt(j) : byteAt(j) + (byteAt(j + 1) - byteAt(j)) * (at - j);
    });
    const kk = k.reduce((sum, v) => sum + v * v, 0);
    for (let lag = 0; lag < LAGS; lag++) {
      let xy = 0, xx = 0;
      for (let i = 0; i < window; i++) { const h = heard[lag + i] ?? 0; xy += h * k[i]; xx += h * h; }
      const like = xx > 0 && kk > 0 ? xy / Math.sqrt(xx * kk) : 0;
      if (like > best.like) best = { cents, like };
    }
  };
  for (let cents = -1200; cents <= 1200; cents += 10) tryCents(cents);
  // A sample of 900 bytes of noise is a byte out at its end after 2 cents, so the search ends in tenths of a cent.
  for (const step of [1, 0.1]) {
    const middle = best.cents;
    for (let i = -9; i <= 9; i++) tryCents(middle + i * step);
  }
  return best;
}
const onset = (a: Float32Array): number => a.findIndex((v) => Math.abs(v) > 0.0005);

/** The instruments with a sound. An empty one can be of the type Sampler too (withFallback.ts dedicatedEngineSynthType). */
const sounding = (song: TrackerSong) => samplers(song).filter((i) => i.sample?.audioBuffer);

/** The notes of a voice in song order, with the instrument and the transpose the player adds to what the cell shows. */
function notesOf(song: TrackerSong, voice: number) {
  const layout = song.uadePatternLayout ?? song.uadeVariableLayout;
  return song.songPositions.flatMap((p) => song.patterns[p].channels[voice].rows.flatMap((cell, row) => (cell.note > 0 && cell.note < 97 ? [{
    note: cell.note + (layout?.playTranspose?.(p, row, voice) ?? 0),
    instrument: cell.instrument > 0 ? cell.instrument + (layout?.playInstrumentTranspose?.(p, row, voice) ?? 0) : 0,
  }] : [])));
}

/** The key and the song both play the bytes of `inst` at `note`, at the same pitch. `ticks`: how many ticks of the song's note to look at. */
async function expectKeyLikeSong(label: string, song: Float32Array, inst: InstrumentConfig, note: number, ticks = 0): Promise<void> {
  const key = await renderKeys(inst, [{ note: xmNoteToToneJS(note)!, at: 0 }], 0.5);
  expect(onset(key), `${label} sounds`).toBeGreaterThanOrEqual(0);
  const heard = song.subarray(onset(song));
  const inSong = ticks === 0 ? bestPitch(heard, inst, note, true)
    : Array.from({ length: ticks }, (_, t) => bestPitch(heard.subarray(t * TICK), inst, note, true, TICK)).reduce((a, b) => (b.like > a.like ? b : a));
  const onKey = bestPitch(key.subarray(onset(key)), inst, note, false);
  console.log(`[player-samples-bc] ${label} note ${note}: song ${inSong.cents.toFixed(1)} cents, likeness ${inSong.like.toFixed(3)}; key ${onKey.cents.toFixed(1)} cents, likeness ${onKey.like.toFixed(3)}`);
  expect(inSong.like, `${label} in the song`).toBeGreaterThan(0.9);
  expect(onKey.like, `${label} on a key`).toBeGreaterThan(0.9);
  expect(Math.abs(onKey.cents - inSong.cents), `${label} key against song, cents`).toBeLessThanOrEqual(50);
}

/** The comparison itself: it must not pass a key an octave away, nor another instrument. */
async function expectRefusesWrongKeys(label: string, song: Float32Array, inst: InstrumentConfig, note: number, others: InstrumentConfig[]): Promise<void> {
  await expect(expectKeyLikeSong(`${label} WRONG OCTAVE`, song, inst, note + 12), `${label} an octave up`).rejects.toThrow(/key against song, cents/);
  for (const other of others) {
    await expect(expectKeyLikeSong(`${label} WRONG INSTRUMENT ${other.id}`, song, other, note), `${label} instrument ${other.id}`).rejects.toThrow(/in the song/);
  }
}

let nu: NuadeHeadless;
beforeAll(async () => { nu = await NuadeHeadless.create(SR); });

interface Case {
  file: string; playerId: string; companions?: Record<string, string>;
  /** Number of instruments with a sound. */
  count: number;
  rows: PlayerRow[];
  /** Instruments the grid uses that have no sound in the player either. */
  silent?: number[];
  /** Rate relative to the Paula period of the grid note. */
  tuning?: (id: number) => number;
  /** Instruments whose wave the player rewrites each tick: the song has the stored wave only in some ticks. */
  swept?: number[];
}

const CASES: Case[] = [
  { file: 'infogrames/advantage tennis-intro.dum', playerId: 'infogrames', companions: { 'advantage tennis-intro.ins': 'infogrames/advantage tennis-intro.ins' }, count: 13,
    rows: [[1, 5074, 0, 0, '54a1e7072e9f84c54e9b4ebff63ce32a', ''], [13, 3960, 0, 0, 'bc9027db465dd3759d7b9f21e090caea', '']] },
  { file: 'maximum-effect/MAX.DinosaurDetective jingle1', playerId: 'maximumeffect', companions: { 'SMP.set': 'maximum-effect/SMP.set' }, count: 4,
    rows: [
      [1, 850, 0, 0, '5bf5380d88c6522a376858c3c05289d5', ''], [2, 2204, 1566, 638, '1e777b3fb5045db926f8a44635aa0a2c', ''],
      [3, 690, 0, 0, '62292c36672e42f0cfad228931577902', ''], [4, 892, 0, 0, '3c71dc9a09b8c818b6e794013cf60bf8', '']] },
  { file: 'synth-pack/centerbase soft.osp', playerId: 'synthpack', companions: { 'smp.set': 'synth-pack/smp.set' }, count: 54,
    rows: [
      [1, 3100, 0, 0, 'ce5c15f67f95dcec27da39a819929a1d', ''], [28, 128, 0, 128, 'd3ac8f12dd4cd8f694dd9097f6bba0a6', ''],
      [31, 128, 0, 16, 'd47dbdaea5d3553ed25381bd25e7313a', ''], [30, 128, 0, 128, '6ab602f142aea35c0f20cd2da3353fcd', ''], [33, 128, 0, 64, 'e51e2517cb97b9f980033e59fcf98ab4', '']] },
  // Command 2 plays a muted record. The driver reads the octave 0 wave at period 240 for the note shown as C-0 (1712).
  { file: 'ben-daglish-sid/terramex.bds', playerId: 'bendaglishsid', count: 7, silent: [3], tuning: () => 1712 / 240,
    rows: [
      [1, 256, 0, 256, 'fe371a298ee515d55e11c850604a4816', ''], [4, 256, 0, 256, '917b8f405594a3b85f961c2140c48561', ''],
      [5, 256, 0, 256, '52c7d071b6f3d987938cfac8f1c7381a', ''], [6, 256, 0, 256, '917b8f405594a3b85f961c2140c48561', '']] },
  // This version of the driver plays wave B at 16 times the period of the table (jmf_module.c wave_b_period_shift 4).
  { file: 'janko-mrsic-flogel/spacestation.jmf', playerId: 'jankomrsicflogel', count: 2, tuning: (id) => (id === 2 ? 1 / 16 : 1),
    rows: [[1, 32, 0, 32, 'fca889b6aae5138e2496cba3e6ff9aab', ''], [2, 8, 0, 8, '8569bf429f122ff2f9bed709e9273e8e', '']] },
  // Instrument byte n plays the player's sound n, counted from 0.
  { file: 'david-hanney/tearaway_thomas.dh', playerId: 'davidhanney', count: 15, swept: [5], // pulse width sweep (davidhanney.c sweep_wave, dh_data.c pwm_speed 1)
    rows: [
      [1, 426, 0, 0, '4dd52ff9627ebc991f755c3ead9747f5', ''], [2, 2220, 0, 0, '4d8d56dbdb8bab2470e32b289bbfc86b', ''],
      [3, 4, 0, 4, 'bc90eab8b143fc1aec7cec13471536c6', ''], [15, 32, 0, 32, '8d6055e69b79690796726eb13a353592', '']] },
];

function playedVoice(bytes: Uint8Array, { file, playerId, companions }: Case, voice: number): Float32Array {
  nu.clearFiles();
  for (const [name, path] of Object.entries(companions ?? {})) nu.addFile(name, songFile(path));
  nu.open(bytes, file.split('/')[1], playerId);
  nu.start(0);
  return nu.render(SR * 30, true).voices[voice];
}

describe.each(CASES)('$file', (c) => {
  const { file, companions, count, rows, silent = [], tuning = () => 1, swept = [] } = c;

  it('has the sounds of the player, under the numbers the grid uses', async () => {
    const { song } = await importThroughUade(file, companions);
    expect(sounding(song)).toHaveLength(count);
    expect(gridInstrumentsMissing(song)).toEqual([]);
    const withPcm = new Set(sounding(song).map((i) => i.id));
    const used = new Set(Array.from({ length: song.numChannels }, (_, voice) => notesOf(song, voice)).flat().map((n) => n.instrument).filter((id) => id > 0));
    expect([...used].filter((id) => !withPcm.has(id))).toEqual(silent);
    for (const row of rows) {
      expectPlayerSample(song, row);
      const rate = samplers(song).find((i) => i.id === row[0])!.sample!.sampleRate!;
      expect(Math.abs(rate - 8287 * tuning(row[0])), `rate of instrument ${row[0]}`).toBeLessThanOrEqual(1);
    }
  }, 120_000);

  it('a key sounds as the song does at the grid note', async () => {
    const { song } = await importThroughUade(file, companions);
    const withPcm = new Set(sounding(song).map((i) => i.id));
    let compared = 0;
    for (let voice = 0; voice < song.numChannels; voice++) {
      const first = notesOf(song, voice)[0];
      if (!first || !withPcm.has(first.instrument)) continue;
      const alone = playedVoice(songFile(file), c, voice);
      if (onset(alone) < 0) continue;
      await expectKeyLikeSong(`${file} voice ${voice} instrument ${first.instrument}`, alone,
        song.instruments.find((i) => i.id === first.instrument)!, first.note, swept.includes(first.instrument) ? 12 : 0);
      compared++;
    }
    expect(compared).toBeGreaterThanOrEqual(1);
  }, 300_000);
});

it('Space Station wave B: a key sounds as the player does when the stream asks for wave B', async () => {
  const c = CASES.find((x) => x.playerId === 'jankomrsicflogel')!;
  const { song } = await importThroughUade(c.file);
  // No note of this song uses wave B: its first stream gets the wave B mode (1) wherever it asks for wave A (0 or 7).
  const bytes = songFile(c.file);
  const HUNK = 0x20;
  const start = HUNK + analyseJankoMrsicFlogel(bytes)!.streams[0][0];
  let changed = 0;
  // Byte by byte: a rest is one byte (mode 8, then its duration), so the pairs behind it are not on even offsets.
  for (let p = start; bytes[p] !== 0xff; p++) {
    if (bytes[p] === 0xfe && (bytes[p + 1] === 0 || bytes[p + 1] === 7)) { bytes[p + 1] = 1; changed++; }
  }
  expect(changed).toBeGreaterThan(0);
  const alone = playedVoice(bytes, c, 0);
  const { note } = notesOf(song, 0)[0];
  await expectKeyLikeSong('wave B', alone, song.instruments[1], note);
  await expectRefusesWrongKeys('wave B', alone, song.instruments[1], note, [song.instruments[0]]);
}, 120_000);

it('SynthPack: the notes of a grid channel are those of the Paula channel with that number', async () => {
  const c = CASES.find((x) => x.playerId === 'synthpack')!;
  const { song } = await importThroughUade(c.file, c.companions);
  // The player gives note column 2 to Paula channel 3 and column 3 to channel 2 (sp_longs.c sp_long_slot_channel).
  expect([2, 3].map((voice) => notesOf(song, voice)[0])).toEqual([{ note: 27, instrument: 30 }, { note: 15, instrument: 29 }]);
  const instrument = (id: number) => song.instruments.find((i) => i.id === id)!;
  await expectRefusesWrongKeys('channel 2', playedVoice(songFile(c.file), c, 2), instrument(30), 27, [instrument(29), instrument(31)]);
  await expectRefusesWrongKeys('channel 3', playedVoice(songFile(c.file), c, 3), instrument(29), 15, [instrument(28), instrument(30)]);
}, 300_000);

describe('without the companion file', () => {
  it.each(CASES.filter((c) => c.companions))('$file opens with its notes and empty instruments', async ({ file, companions }) => {
    const { song } = await importThroughUade(file);
    const { song: full } = await importThroughUade(file, companions);
    expect(sounding(song)).toHaveLength(0);
    expect(song.instruments.length).toBeGreaterThan(0);
    const notes = (s: typeof song) => s.patterns.map((p) => p.channels.map((ch) => ch.rows.map((r) => [r.note, r.instrument, r.effTyp, r.eff])));
    expect(notes(song)).toEqual(notes(full));
  }, 120_000);
});

// Short waves the player computes: these formats have a synth of their own, not a sample.
it.each([['major-tom/pseudofever.arp', 'MajorTomSynth'], ['gluemon/gnu-song.glue', 'GlueMonSynth']])('%s has instruments of the type %s', async (file, synthType) => {
  const { song } = await importThroughUade(file);
  expect(gridInstrumentsMissing(song)).toEqual([]);
  const used = new Set(song.patterns.flatMap((p) => p.channels.flatMap((ch) => ch.rows.filter((r) => r.note > 0 && r.instrument > 0).map((r) => r.instrument))));
  expect(song.instruments.filter((i) => used.has(i.id)).every((i) => i.synthType === synthType)).toBe(true);
}, 120_000);
