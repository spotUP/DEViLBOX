/**
 * A sample whose loop is set to ping-pong in the sample editor played forward-only from the computer
 * keyboard: the ToneEngine Player loops forward (Web Audio), and applyLoopToPlayer ignored loopType.
 * Owner rule: ping-pong reverses the FIRST time it reaches the loop end.
 *
 * Walks the frames the Player plays (buffer from 0, then [loopStart, loopEnd) forever) and checks the
 * heard source frames: attack up to the loop end, then back down to the loop start, then up again.
 */
import { it, expect } from 'vitest';
import { installRealWebAudio } from '@/test/audio/realWebAudio';
import type { SampleConfig } from '@typedefs/instrument';

installRealWebAudio();

const RATE = 8000;

it('a ping-pong loop set in the editor reverses at the loop end on a keyboard note', async () => {
  const { applyLoopToPlayer } = await import('@/engine/tone/samplePlayerLoop');
  // Each source frame holds its own index, so the heard sequence reads back as source frames.
  const source = new AudioBuffer({ numberOfChannels: 1, length: 30, sampleRate: RATE });
  source.copyToChannel(Float32Array.from({ length: 30 }, (_, i) => i), 0);
  let playing: AudioBuffer = source;
  const player = { loop: false, loopStart: 0, loopEnd: 0, buffer: { set: (b: AudioBuffer) => { playing = b; } } };
  const sample = { loop: true, loopType: 'pingpong', loopStart: 10, loopEnd: 15, sampleRate: RATE } as SampleConfig;

  applyLoopToPlayer(player as never, sample, source);

  expect(player.loop).toBe(true);
  const data = playing.getChannelData(0);
  const ls = Math.round(player.loopStart * RATE);
  const le = Math.round(player.loopEnd * RATE);
  const heard: number[] = [];
  for (let i = 0; heard.length < 30; i = i + 1 >= le ? ls : i + 1) heard.push(Math.round(data[i]));
  expect(heard).toEqual([
    0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, // attack to the last loop frame
    13, 12, 11, 10, // first turn: backward to the loop start
    11, 12, 13, 14, 13, 12, 11, 10, 11, 12, 13, // and on, bouncing
  ]);
});
