/**
 * The length shown for a song is the time its own player (nuade, headless) plays one pass. Before 2026-12-24 Thomas Hermann
 * songs were shown at 125 BPM whatever their timer, Richard Joseph songs counted the blank rows that filled the last pattern
 * to 64, MMDC songs had OctaMED's tempo instead of the timer of the MMDC player, and Digital Sound Studio loops were dropped.
 */
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { songRowTimeline } from '@/engine/dj/songRowTimeline';
import { NuadeHeadless } from '@/engine/nuade/nuadeHeadless';
import { exportNativeSong } from '@/lib/export/nativeExportRouter';
import { parseModuleToSong } from '@/lib/import/parseModuleToSong';
import { encodeDSSCell } from '@/engine/uade/encoders/DSSEncoder';
import { parseDigitalSoundStudioFile } from '@/lib/import/formats/DigitalSoundStudioParser';
import { timeOrderPositions } from '@/lib/tracker/orderWalk';
import { baselineOf, setGridBaseline } from '@/lib/song/gridBaseline';

const SONGS = join(__dirname, '../../../../public/data/songs');
const RATE = 48000;
const CHUNK = RATE / 100;

/** The file, its companion beside it, the nuade player, and the error allowed in seconds. */
const CASES: Array<[file: string, companion: string | null, player: string, within: number]> = [
  ['thomas-hermann/Thomas Hermann/thm.blueangel69', 'smp.blueangel69', 'thomashermann', 0.1],
  ['thomas-hermann/Thomas Hermann/thm.nightdawn', 'smp.nightdawn', 'thomashermann', 0.1],
  ['richard-joseph/cannon fodder (intro).sng', 'cannon fodder (intro).ins', 'richardjoseph', 0.2],
  ['richard-joseph/Richard Joseph/aquatic games.sng', 'aquatic games.ins', 'richardjoseph', 0.2],
  ['octamed-mmdc/captain planet and the planeteers - title.mmdc', null, 'mmdc', 0.2],
  ['octamed-mmdc/Ratt/captain planet and the planeteers - 1.mmdc', null, 'mmdc', 0.2],
  ['octamed-mmdc/Ratt/captain planet and the planeteers - 2.mmdc', null, 'mmdc', 0.2],
];

/** No Digital Sound Studio song here uses a loop, so these put one in channel 4 of the first pattern that plays all its rows. */
const DSS_LOOPS: Array<[file: string, what: string, effects: Array<[row: number, effect: number, arg: number]>]> = ['doxtro3.dss', 'zrimay.dss'].flatMap((f) => [
  [f, 'a loop played four times', [[2, 0x14, 0], [9, 0x15, 3]]],
  [f, 'a second loop end after the finished loop', [[2, 0x14, 0], [9, 0x15, 3], [12, 0x15, 2]]],
  [f, 'a loop without a start', [[9, 0x15, 3]]],
] as Array<[string, string, Array<[number, number, number]>]>);
const bytesOf = (path: string) => new Uint8Array(readFileSync(path));

describe('the shown song length', { timeout: 300_000 }, () => {
  it.each(CASES.filter(([f]) => existsSync(join(SONGS, f))))('%s: is what the player plays, and an unedited export is the file', async (path, companion, player, within) => {
    await check(path, bytesOf(join(SONGS, path)), companion, player, within);
  });

  it.each(DSS_LOOPS)('%s with %s: is what the player plays, and an unedited export is the file', async (file, _what, effects) => {
    const path = `digital-sound-studio/${file}`;
    const bytes = bytesOf(join(SONGS, path));
    const plain = parseDigitalSoundStudioFile(bytes.slice(), file)!;
    const pattern = timeOrderPositions(plain).positions.find((p) => p.rows === 64)!.patternIndex;
    const patterns = 0x61e, channel = 3; // the pattern data (dss.c)
    const cellAt = (row: number) => patterns + pattern * 1024 + row * 16 + channel * 4;
    for (const [row, effect, arg] of effects) bytes.set([effect, arg], cellAt(row) + 2);
    const song = await check(path, bytes, null, 'dss', 0.15);
    const loops = effects[0][1] === 0x14;
    expect(songRowTimeline(song).endMs > songRowTimeline(plain).endMs + 1).toBe(loops);
    // The shown loop cells write back the loop commands they came from.
    for (const [row, effect, arg] of effects) {
      const cell = song.patterns[pattern].channels[channel].rows[row];
      expect([cell.effTyp, cell.eff]).toEqual([0xe, 0x60 | arg]);
      expect([...encodeDSSCell(cell)].slice(2)).toEqual([effect, arg]);
    }
  });

  async function check(path: string, bytes: Uint8Array, companion: string | null, player: string, within: number) {
    const name = basename(path);
    const beside = companion ? bytesOf(join(SONGS, path, '..', companion)) : null;
    const companions = new Map<string, ArrayBuffer>(companion ? [[companion, beside!.slice().buffer as ArrayBuffer]] : []);
    const song = await parseModuleToSong(new File([bytes.slice()], name), 0, undefined, undefined, companions);

    const nuade = await NuadeHeadless.create(RATE);
    nuade.clearFiles();
    if (companion) nuade.addFile(companion, beside!);
    nuade.open(bytes, name, player);
    expect(nuade.start(nuade.defaultSubsong)).toBe(true);
    let frames = 0, flags = 0;
    while (!flags && frames < 900 * RATE) {
      const r = nuade.render(CHUNK);
      frames += r.frames;
      flags = r.flags;
      if (r.frames < CHUNK) break;
    }
    nuade.close();

    const shown = songRowTimeline(song).endMs / 1000, played = frames / RATE;
    console.info(`[shownLength] ${name}: shown ${shown.toFixed(2)} s, player ${played.toFixed(2)} s, ${song.initialBPM} BPM, speed ${song.initialSpeed}`);
    setGridBaseline(baselineOf(song.patterns));
    const exported = await exportNativeSong(song);
    expect(Buffer.from(exported!.data as Uint8Array).equals(Buffer.from(bytes))).toBe(true);
    expect(Math.abs(shown - played), `shown ${shown} s, player ${played} s`).toBeLessThan(within);
    return song;
  }

  it('has a song to measure for every format', () => {
    for (const format of ['thomashermann', 'richardjoseph', 'mmdc']) expect(CASES.some(([f, , p]) => p === format && existsSync(join(SONGS, f))), format).toBe(true);
  });
});
