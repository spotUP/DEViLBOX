/**
 * Keys on Howie Davies and Infogrames instruments: the import named the song's sounds but gave them no PCM (or, for
 * Howie Davies, wrong bytes), so a key was silent. The samples now come from the format's own nuade player.
 * Desire and the Sound Images Generation 2 driver: read from the module as the replayer reads it.
 *
 * Path: file -> parseModuleToSong -> the instrument a grid cell names -> ToneEngine key at the cell's note (rendered
 * offline), against the same note of the song: nuade (UADE for a driver nuade does not have), that voice alone.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { installRealWebAudio, resolveWorkletsFromPublic, servePublicToFetch } from '@/test/audio/realWebAudio';
import { NuadeHeadless } from '../nuade/nuadeHeadless';
import { importThroughUade } from './uadeImportHarness';
import { SR, isolatedVoice, renderKeys } from './uadeKeyHarness';
import { xmNoteToToneJS } from '@/lib/xmConversions';
import { desirePeriod, locateDesire } from '@/lib/import/formats/desireGrid';

installRealWebAudio();
resolveWorkletsFromPublic();
servePublicToFetch();

const SONGS = 'public/data/songs/';
const read = (file: string): Uint8Array => new Uint8Array(readFileSync(SONGS + file));
const WINDOW = 1600, REACH = 240;

/** The transposition of `key`, in cents, at which it is most like `heard`, and that likeness (1 = same sound). */
function bestPitch(heard: Float32Array, key: Float32Array): { cents: number; like: number } {
  let best = { cents: 0, like: -1 };
  for (let cents = -1200; cents <= 1200; cents += 10) {
    const step = 2 ** (cents / 1200);
    const k = Float32Array.from({ length: WINDOW }, (_, i) => {
      const at = REACH + i * step, n = Math.floor(at);
      return key[n] + (key[n + 1] - key[n]) * (at - n);
    });
    const kk = k.reduce((s, v) => s + v * v, 0);
    for (let lag = 0; lag < REACH * 2; lag++) {
      let xy = 0, xx = 0;
      for (let i = 0; i < WINDOW; i++) { xy += heard[i + lag] * k[i]; xx += heard[i + lag] ** 2; }
      const like = xx && kk ? xy / Math.sqrt(xx * kk) : 0;
      if (like > best.like) best = { cents, like };
    }
  }
  return best;
}
const onset = (a: Float32Array): number => a.findIndex((v) => Math.abs(v) > 0.0005);

/** DsrPlayer (third-party/nuade/include/nuade/players/desire.h) in wasm32: the voices, then the Paula channels. */
const DSR = { voices: 60, voice: 80, channels: 460, channel: 28, pitchBase: 8, target: 26, pitchOffset: 28, period: 6, dma: 9 };
const TICK = (SR * 14187) / 709379;

/**
 * The first note of a Desire voice with the pitch modulation taken out. run_modulation / write_period (dsr_driver.c) add a
 * table step to the pitch every tick: batmanreturns voice 0 starts at periods 767, 745, 724, 703 and rests on 683, the
 * note's own; voice 1 is an arpeggio. A key plays the note's own period, so each tick is read at (AUDxPER as written) /
 * (the period of the pitch the player goes to). Both come from the player, not from the grid.
 */
function withoutModulation(bytes: Uint8Array, alone: Float32Array, subsong: number, voice: number): Float32Array {
  const tables = locateDesire(bytes)!;
  const size = nu.m._nw_state_size(), buf = nu.m._malloc(size);
  const steps: number[] = [];
  let firstTick = -1, rendered = 0;
  nu.start(subsong);
  for (let tick = 0; tick * TICK < alone.length && steps.length < 12; tick++) {
    const until = Math.round((tick + 0.5) * TICK);
    nu.render(until - rendered, false);
    rendered = until;
    nu.m._nw_state_read(0, size, buf);
    const s = new DataView(nu.m.HEAPU8.slice(buf, buf + size).buffer);
    const v = DSR.voices + voice * DSR.voice, c = DSR.channels + voice * DSR.channel;
    if (firstTick < 0 && !s.getUint8(c + DSR.dma)) continue;
    if (firstTick < 0) firstTick = tick;
    const pitch = (s.getUint16(v + DSR.target, true) >> 1) + s.getInt16(v + DSR.pitchBase, true) + s.getInt16(v + DSR.pitchOffset, true) + 16;
    steps.push(s.getUint16(c + DSR.period, true) / desirePeriod(bytes, tables, pitch));
  }
  nu.m._free(buf);
  const out: number[] = [];
  for (let at = firstTick * TICK; ;) {
    const step = steps[Math.floor(at / TICK + 1e-9) - firstTick], n = Math.floor(at);
    if (step === undefined || n + 1 >= alone.length) return Float32Array.from(out);
    out.push(alone[n] + (alone[n + 1] - alone[n]) * (at - n));
    at += step;
  }
}

let nu: NuadeHeadless;
beforeAll(async () => { nu = await NuadeHeadless.create(SR); });

const CASES: Array<{ file: string; playerId?: string; subsong?: number; companions?: Record<string, string>; silentInSong: number[] }> = [
  // Howie Davies: the player overwrites the first sample's address with four zero bytes, so instrument 1 is a silence.
  { file: 'noiserunner/howiedavies.nru', playerId: 'howiedavies', silentInSong: [1] },
  { file: 'howie-davies/blazing thunder.hd', playerId: 'howiedavies', silentInSong: [1] },
  { file: 'infogrames/ranx.dum', playerId: 'infogrames', companions: { 'ranx.ins': 'infogrames/ranx.ins' }, silentInSong: [] },
  // Desire: instrument 8 has the length word 0, for which Paula plays 65536 words. Only this tune uses it.
  { file: 'desire/batmanreturns.dsr', playerId: 'desire', subsong: 3, silentInSong: [] },
  // Sound Images Generation 2: 16-byte instrument entries with a transpose, C-2 at period 448.
  { file: 'sound-images/- unknown/warinthegulf.tw', silentInSong: [] },
];

describe.each(CASES)('$file', ({ file, playerId, subsong = 0, companions, silentInSong }) => {
  it('every instrument the song uses has its sample, and a key sounds as the song does at the grid note', async () => {
    const { song } = await importThroughUade(file, companions, subsong);
    const withPcm = new Set(song.instruments.filter((i) => i.synthType === 'Sampler' && i.sample?.audioBuffer).map((i) => i.id));
    const used = new Set(song.patterns.flatMap((p) => p.channels.flatMap((c) => c.rows.filter((r) => r.note > 0 && r.note < 97 && r.instrument > 0).map((r) => r.instrument))));
    expect(used.size).toBeGreaterThan(1);
    expect([...used].filter((id) => !withPcm.has(id) && !silentInSong.includes(id))).toEqual([]);

    const layout = song.uadePatternLayout ?? song.uadeVariableLayout;
    let compared = 0;
    for (let voice = 0; voice < song.numChannels; voice++) {
      const cells = song.songPositions.flatMap((p) => song.patterns[p].channels[voice].rows.map((c, row) => ({ ...c, transpose: layout?.playTranspose?.(p, row, voice) ?? 0 })));
      const first = cells.find((c) => c.note > 0 && c.note < 97 && withPcm.has(c.instrument));
      if (!first) continue;
      let alone: Float32Array;
      if (playerId) {
        nu.clearFiles();
        for (const [name, path] of Object.entries(companions ?? {})) nu.addFile(name, read(path));
        nu.open(read(file), file.split('/')[1], playerId);
        nu.start(subsong);
        alone = nu.render(SR * 30, true).voices[voice];
        if (playerId === 'desire') alone = withoutModulation(read(file), alone, subsong, voice);
      } else alone = await isolatedVoice(file, companions, voice, 30);
      const at = onset(alone);
      if (at < 0) continue;
      const key = await renderKeys(song.instruments.find((i) => i.id === first.instrument)!, [{ note: xmNoteToToneJS(first.note + first.transpose)!, at: 0 }], 0.5);
      expect(onset(key), `instrument ${first.instrument} sounds`).toBeGreaterThanOrEqual(0);
      const { cents, like } = bestPitch(alone.subarray(at), key.subarray(onset(key)));
      console.log(`[song-sample-keys] ${file} voice ${voice} instrument ${first.instrument} note ${first.note} + ${first.transpose}: ${cents} cents, likeness ${like.toFixed(3)}`);
      expect(like, `voice ${voice} instrument ${first.instrument}`).toBeGreaterThan(0.9);
      expect(Math.abs(cents), `voice ${voice} instrument ${first.instrument}`).toBeLessThanOrEqual(50);
      compared++;
    }
    expect(compared).toBeGreaterThanOrEqual(2);
  }, 300_000);
});
