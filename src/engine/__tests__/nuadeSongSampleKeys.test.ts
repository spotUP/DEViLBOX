/**
 * Keys on Howie Davies and Infogrames instruments: the import named the song's sounds but gave them no PCM (or, for
 * Howie Davies, wrong bytes), so a key was silent. The samples now come from the format's own nuade player.
 *
 * Path: file -> parseModuleToSong -> the instrument a grid cell names -> ToneEngine key at the cell's note (rendered
 * offline), against the same note of the song: nuade, that voice alone.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { installRealWebAudio, resolveWorkletsFromPublic, servePublicToFetch } from '@/test/audio/realWebAudio';
import { NuadeHeadless } from '../nuade/nuadeHeadless';
import { importThroughUade } from './uadeImportHarness';
import { SR, renderKeys } from './uadeKeyHarness';
import { xmNoteToToneJS } from '@/lib/xmConversions';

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

let nu: NuadeHeadless;
beforeAll(async () => { nu = await NuadeHeadless.create(SR); });

const CASES: Array<{ file: string; playerId: string; companions?: Record<string, string>; silentInSong: number[] }> = [
  // Howie Davies: the player overwrites the first sample's address with four zero bytes, so instrument 1 is a silence.
  { file: 'noiserunner/howiedavies.nru', playerId: 'howiedavies', silentInSong: [1] },
  { file: 'howie-davies/blazing thunder.hd', playerId: 'howiedavies', silentInSong: [1] },
  { file: 'infogrames/ranx.dum', playerId: 'infogrames', companions: { 'ranx.ins': 'infogrames/ranx.ins' }, silentInSong: [] },
];

describe.each(CASES)('$file', ({ file, playerId, companions, silentInSong }) => {
  it('every instrument the song uses has its sample, and a key sounds as the song does at the grid note', async () => {
    const { song } = await importThroughUade(file, companions);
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
      nu.clearFiles();
      for (const [name, path] of Object.entries(companions ?? {})) nu.addFile(name, read(path));
      nu.open(read(file), file.split('/')[1], playerId);
      nu.start(0);
      const alone = nu.render(SR * 30, true).voices[voice];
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
