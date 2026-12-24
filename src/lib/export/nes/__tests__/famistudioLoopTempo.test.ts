import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseFurnaceSong } from '../../../import/formats/FurnaceSongParser';
import { furnaceToFamistudio, rowFrameAt, type FamistudioSong } from '../famistudioSong';

const parse = (name: string) => {
  const fur = readFileSync(path.resolve(import.meta.dirname, '../../../../../public/data/songs/furnace/nes', name));
  return parseFurnaceSong(fur.buffer.slice(fur.byteOffset, fur.byteOffset + fur.length) as ArrayBuffer);
};
const convert = async (name: string): Promise<FamistudioSong> => furnaceToFamistudio(await parse(name), 0, 0x2000);

describe('FamiStudio export: loop pass and mid-song tempo', () => {
  // Famitune1 (56 Hz) is over the 16 KiB area with the loop pass on all 8 channels. Dropping the whole pass made both
  // pulses replay first-pass arp phases after the loop (614 bad frames each in tools/nes-famistudio-check.ts).
  it('Famitune1 keeps the loop pass on the 2A03 pulses and triangle when it does not fit on every channel', async () => {
    const song = await convert('Famitune1.fur');
    expect(song.music.length).toBeLessThanOrEqual(16384);
    expect(song.fme7).toBeFalsy();
    const kept = song.lossy.map((l) => /loop pass kept on channels 1-(\d+)/.exec(l)?.[1]).find(Boolean);
    expect(kept === undefined || Number(kept) >= 3).toBe(true);
    expect(song.sizes.streams[0]).toBeGreaterThan(1400); // pulse 1 with its loop pass (1663 bytes; 1019 without)
  }, 300_000);

  // The loop pass is 6582.86 frames long, so the third pass needs macro steps at a third phase; the stream holds two passes
  // (whole-song trace: 0 differences up to frame 13,165, 126 / 120 / 146 frames on the VRC6 channels in the 656 after it).
  it('names the macro steps that shift when a song off the console rate repeats, and only then', async () => {
    const m = await parse('Famitune1.fur');
    const shifts = (hz: number): number =>
      furnaceToFamistudio({ ...m, subsongs: m.subsongs.map((x) => ({ ...x, hz })) }, 0, 0x2000).lossy.filter((l) => l.includes('when the song repeats')).length;
    // 6,144 ticks: 6582.86 frames at 56 Hz, 7680 at 48 Hz (every pass has the same phases).
    expect([shifts(56), shifts(48), shifts(60)]).toEqual([1, 0, 0]);
  }, 300_000);

  // Byte-Sized Bop: FD68 on order 8 slows the rows by 155/104; ignoring it put every later row on the wrong frame.
  it('Byte-Sized Bop applies the FDxx virtual tempo change', async () => {
    const song = await convert('Byte-Sized Bop.fur');
    expect(song.lossy.filter((l) => l.includes('virtual tempo'))).toEqual([]);
  }, 300_000);

  // Super cool and awesome samurai (128 Hz, speed 6): step 8192 x speed 90 puts row 8 exactly at 22.5 frames. Furnace's
  // sample-quantised tick lands it on frame 22, so the accumulator starts at 6 x 256 + step / 2 (ties fire early).
  it('a 128 Hz song fires a half-way row on the earlier frame', async () => {
    const song = await convert('Super cool and awesome samurai.fur');
    expect(song.tempoAcc).toBe(0x600 + 4096);
  }, 300_000);

  // smashtv: a new note under a running 00xy keeps Furnace's arpStage (playback.cpp resets it only under
  // resetArpPhaseOnNewNote / rowResetsArpPos). Restarting at step 0 put pulse 1 off by an arp step for 1604 frames.
  it('smashtv keeps the 00xy arp phase across notes unless resetArpPhaseOnNewNote', async () => {
    const m = await parse('smashtv.fur');
    expect(m.compatFlags?.resetArpPhaseOnNewNote).toBeFalsy();
    expect(m.compatFlags?.rowResetsArpPos).toBeFalsy();
    const kept = furnaceToFamistudio(m, 0, 0x2000).music;
    const reset = furnaceToFamistudio({ ...m, compatFlags: { ...m.compatFlags!, resetArpPhaseOnNewNote: true } }, 0, 0x2000).music;
    expect(Buffer.from(kept).equals(Buffer.from(reset))).toBe(false);
  }, 300_000);
});

describe('FamiStudio export: row to frame mapping matches the player tempo start', () => {
  // Super cool and awesome samurai (128 Hz, speed 6) puts row 8 at 22.5 frames. The player (tempoAcc 6 x 256 + step / 2,
  // step 32 per frame, speed byte 90) fires it on frame 22; the converter rounded the tie to 23, so every note's macro
  // phase started a step early and all five channels ran one frame ahead from frame 22 (tools/nes-famistudio-check.ts).
  it('Samurai: the converter frame and the player frame agree on a half-frame tie', async () => {
    const song = await convert('Super cool and awesome samurai.fur');
    expect(song.tempoAcc).toBe(0x600 + 4096);
    // FamiTracker-tempo driver loop (famistudio_ca65.s): row when acc_hi >= speed, then acc += step.
    let acc = song.tempoAcc ?? 0, row = -1;
    const rowFrames: number[] = [];
    for (let frame = 0; rowFrames.length < 9; frame++) {
      if (acc >> 8 >= 90) { acc -= 90 << 8; row++; rowFrames.push(frame); }
      else if (row < 0) { row = 0; rowFrames.push(frame); }
      acc += 8192;
    }
    expect(rowFrames[8]).toBe(rowFrameAt(8 * 2.8125, true));
    expect(rowFrameAt(22.5, true)).toBe(22);
  }, 300_000);

  // 60 Hz with a virtual tempo (infinity, 200/150) starts the accumulator elsewhere: the player plays a tie on the later frame.
  it('60 Hz rows keep rounding a tie up', () => {
    expect(rowFrameAt(1.5, false)).toBe(2);
    expect(rowFrameAt(22.4, true)).toBe(22);
    expect(rowFrameAt(22.6, true)).toBe(23);
  });
});
