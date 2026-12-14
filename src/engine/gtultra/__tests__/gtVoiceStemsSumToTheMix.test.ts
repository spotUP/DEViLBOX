/**
 * Per-channel effects for GoatTracker (SID-CHANNEL-FX-IMPL): a channel's insert
 * effect needs that voice out of the main mix. reSID's voice taps are taken
 * before the shared filter, so they cannot be subtracted from the mix; the
 * bridge now renders each voice through its own copy of the chip's filter
 * (gt_enable_stems / gt_get_stem), and GTUltra.worklet.js routes those stems
 * with sidVoiceRoute (public/deepsid/SIDVoiceRouter.worklet.js).
 *
 * This proves on a real song that the stems sum to the mix (so mix minus a
 * voice is the other voices), and that the engine answers for channel
 * isolation (resolveChannelIsolation) instead of "mixes all channels".
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { GTUltraEngine } from '../GTUltraEngine';
import { asIsolationCapable, resolveChannelIsolation, setPlayingIsolationEngine } from '@engine/tone/ChannelRoutedEffects';

interface M { cwrap: (n: string, r: string | null, a: string[]) => (...a: number[]) => number; _malloc: (n: number) => number; HEAPU8: Uint8Array }

const DIR = join(process.cwd(), 'public/gtultra');
const SONGS = ['$3jammar-akhbar.sng', 'test/sid303-acid-test.sng'].map((n) => join(process.cwd(), 'public/data/songs/goat-tracker-ultra', n));

function load(): Promise<M> {
  const js = readFileSync(join(DIR, 'GTUltra.js'), 'utf8');
  const f = new Function('require', '__dirname', '__filename', `${js}\nreturn createGTUltra;`)(createRequire(import.meta.url), DIR, join(DIR, 'GTUltra.js')) as (o: object) => Promise<M>;
  return f({ wasmBinary: readFileSync(join(DIR, 'GTUltra.wasm')), locateFile: () => '/x', print: () => {}, printErr: () => {} });
}

describe('GoatTracker per-voice stems', () => {
  it.each(SONGS)('sum to the mix on a real song (%s)', async (SONG) => {
    const m = await load();
    const c = m.cwrap.bind(m);
    c('gt_init', null, ['number', 'number'])(44100, 0);
    const song = readFileSync(SONG);
    const p = m._malloc(song.length);
    m.HEAPU8.set(song, p);
    expect(c('gt_load_sng', 'number', ['number', 'number'])(p, song.length)).toBeTruthy();
    const voices = c('gt_get_channel_count', 'number', [])();
    c('gt_enable_stems', null, ['number'])(1);
    c('gt_play', null, ['number', 'number', 'number'])(0, 0, 0);
    const getStem = c('gt_get_stem', 'number', ['number', 'number']);
    const render = c('gt_render_audio', null, ['number', 'number', 'number']);
    const N = 128;
    const L = m._malloc(N * 4), R = m._malloc(N * 4);
    // Full band, DC included: reSID's external high-pass carries the bits its
    // >> 20 drops (extfilt.h Vhp_rem), so neither a stem nor the mix keeps a
    // dead-band offset of its own.
    let sig = 0, err = 0;
    for (let block = 0; block < (44100 * 4) / N; block++) {
      render(L, R, N);
      const f = new Float32Array(m.HEAPU8.buffer);
      for (let side = 0; side < 2; side++) {
        const mix = f.subarray((side ? R : L) >> 2, ((side ? R : L) >> 2) + N);
        const stems = Array.from({ length: voices }, (_, v) => f.subarray(getStem(v, side) >> 2, (getStem(v, side) >> 2) + N));
        for (let i = 0; i < N; i++) {
          let sum = 0;
          for (const s of stems) sum += s[i];
          const e1 = mix[i] - sum;
          if (block < (44100 * 0.5) / N) continue; // filters settle first
          sig += mix[i] * mix[i];
          err += e1 * e1;
        }
      }
    }
    expect(sig).toBeGreaterThan(0);
    const db = 10 * Math.log10(err / sig);
    console.log(`${SONG}: residual ${db.toFixed(1)} dB`);
    expect(db).toBeLessThan(-40);
  }, 60000);

  it('answers for channel isolation once registered', async () => {
    const posted: unknown[] = [];
    const engine = Object.assign(Object.create(GTUltraEngine.prototype) as GTUltraEngine, {
      workletNode: { port: { postMessage: (msg: unknown) => posted.push(msg) } },
      context: {},
      disposed: false,
    });
    const capable = asIsolationCapable(engine);
    expect(capable).not.toBeNull();
    setPlayingIsolationEngine(capable);
    const status = await resolveChannelIsolation();
    expect(status.engine).toBe(engine);
    capable!.addIsolation(0, 0b10);
    expect(posted).toContainEqual({ type: 'addIsolation', slotIndex: 0, channelMask: 2 });
    setPlayingIsolationEngine(null);
  });
});
