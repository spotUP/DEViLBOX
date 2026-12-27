/**
 * A looped sample in a song, or under a held SidMon key, sounds at its Paula pitch whatever rate the audio device runs at.
 *
 * Nineteen song replayers and the SidMon key voice dropped the part of a sample they had read past the loop end, so each
 * pass of a 32-sample wave played long: 17 cents flat at 44100 Hz against 6 cents at 48000 Hz on the same note.
 *
 * The song replayers are compiled from their C source with one looped voice and no song; the SidMon part runs the
 * shipped worklet with its wasm.
 */
import { afterAll, describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chainedHeapTransform } from './keyboardPreviewHarness';
import { ROOT, startWorklet, stereoOutputs } from './workletHarness';

const RATES = [44100, 48000, 96000];
const bin = mkdtempSync(join(tmpdir(), 'looped-voice-'));
afterAll(() => rmSync(bin, { recursive: true, force: true }));

// source, module struct, voice array, function prefix, extra flags
const REPLAYERS: [string, string, string, string, ...string[]][] = [
  ['actionamics-wasm/src/actionamics.c', 'ActModule', 'channels', 'act'],
  ['activisionpro-wasm/src/activisionpro.c', 'AvpModule', 'channels', 'avp'],
  ['davidwhittaker-wasm/src/davidwhittaker.c', 'DwModule', 'mixer_channels', 'dw',
    '-DSETUP=m->number_of_channels = 4; m->mixer_channels = calloc(4, sizeof(DwMixerChannel));', '-DVOICE=c->has_loop = true;'],
  ['digmug-wasm/src/digmug.c', 'DmModule', 'channels', 'dm', '-DSETUP=m->number_of_channels = 4;', '-DVOICE=c->has_loop = true;'],
  ['dss-wasm/src/dss.c', 'DssModule', 'channels', 'dss'],
  ['facethemusic-wasm/src/facethemusic.c', 'FtmModule', 'channels', 'ftm', '-DSETUP=m->active_channel_count = 4;', '-DFREQ_IS_HZ=1'],
  ['fred-replayer-wasm/src/fred_replayer.c', 'FredModule', 'mix_channels', 'fred'],
  ['futurecomposer-wasm/src/futurecomposer.c', 'FcModule', 'channels', 'fc'],
  ['gmc-wasm/src/gmc.c', 'GmcModule', 'channels', 'gmc'],
  ['instereo2-wasm/src/instereo2.c', 'Is2Module', 'channels', 'is2'],
  ['oktalyzer-wasm/src/oktalyzer.c', 'OktModule', 'mix_channels', 'okt', '-DSETUP=m->chan_num = 4;', '-DMULTI_REST=,0,0,0,0'],
  ['quadracomposer-wasm/src/quadracomposer.c', 'QcModule', 'channels', 'qc'],
  ['ronklaren-wasm/src/ronklaren.c', 'RkModule', 'channels', 'rk'],
  ['sonic-arranger-wasm/src/sonic_arranger.c', 'SaModule', 'channels', 'sa'],
  ['soundcontrol-wasm/src/soundcontrol.c', 'ScModule', 'channels', 'sc'],
  ['soundfactory-wasm/src/soundfactory.c', 'SfModule', 'channels', 'sf'],
  ['soundfx-wasm/src/soundfx.c', 'SfxModule', 'channels', 'sfx', '-DF(name)=ch_##name'],
  ['synthesis-wasm/src/synthesis.c', 'SynModule', 'channels', 'syn'],
  ['wasm/amiga-replayers/soundmon-wasm/src/soundmon.c', 'SmModule', 'channels', 'sm'],
];

describe('looped sample in a song', () => {
  it.each(REPLAYERS)('%s plays it within 1 cent of its Paula pitch', (source, module, voices, prefix, ...flags) => {
    const exe = join(bin, prefix);
    execFileSync('cc', ['-std=gnu2x', '-O1', '-w', `-DSRC="${resolve(ROOT, source)}"`, `-DMOD=${module}`, `-DCH=${voices}`,
      `-DRENDER=${prefix}_render`, `-DMULTI=${prefix}_render_multi`, ...flags,
      resolve(ROOT, 'src/engine/__tests__/fixtures/loopedVoicePitchProbe.c'), '-lm', '-o', exe]);
    const rows = execFileSync(exe, { encoding: 'utf8' }).trim().split('\n');
    expect(rows).toHaveLength(9);
    for (const row of rows) {
      const [rate, period, stereo, perVoice] = row.split(' ').map(Number);
      expect(Math.abs(stereo), `${rate} Hz, period ${period}, stereo mix`).toBeLessThan(1);
      expect(Math.abs(perVoice), `${rate} Hz, period ${period}, voice output`).toBeLessThan(1);
    }
  }, 60_000);
});

describe('held SidMon key with a looped sample', () => {
  const LEN = 32;
  const blob = new Uint8Array(30 + LEN);
  blob[0] = 1;                    // sample instrument
  blob[3] = 15;                   // full sustain
  blob[18] = LEN;                 // length
  blob[26] = LEN;                 // loop length, from 0
  for (let i = 0; i < LEN; i++) blob[30 + i] = i * 8 - 128;

  it.each(RATES)('sounds within 1 cent of its key at %i Hz', async (rate) => {
    const { proc, send, posted } = await startWorklet('sidmon', 'SidMon', chainedHeapTransform);
    await send({ type: 'dispose' });
    await send({
      type: 'init', sampleRate: rate,
      wasmBinary: readFileSync(resolve(ROOT, 'public/sidmon/SidMon.wasm')),
      jsCode: chainedHeapTransform(readFileSync(resolve(ROOT, 'public/sidmon/SidMon.js'), 'utf8')),
    });
    for (const note of [60, 71]) {
      await send({ type: 'createPlayer' });
      const { handle } = posted.filter((m) => m.type === 'playerCreated').at(-1) as unknown as { handle: number };
      await send({ type: 'loadInstrument', handle, buffer: blob.slice().buffer });
      await send({ type: 'noteOn', handle, note, velocity: 100 });
      let first = -1, last = 0, passes = 0, before = 0;
      for (let at = 0; at < 4 * rate; at += 128) {
        const out = stereoOutputs(1);
        proc.process([], out);
        out[0][0].forEach((v, i) => {
          if (before < 0 && v >= 0) {
            if (first < 0) first = at + i; else passes++;
            last = at + i;
          }
          before = v;
        });
      }
      await send({ type: 'destroyPlayer', handle });
      const hz = (passes * rate) / (last - first);
      expect(Math.abs(1200 * Math.log2(hz / (440 * 2 ** ((note - 69) / 12)))), `key ${note}: ${hz.toFixed(2)} Hz`).toBeLessThan(1);
    }
  });
});
