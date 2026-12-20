/**
 * The TFMX time axis is the decoder's: the song walk (tfmxSongWalk.ts) has every track on the same command, on the
 * same tick, as the real decoder (public/tfmx/TFMX.wasm) run tick by tick.
 *
 * Per pattern tick the decoder reports every track's command and the ticks it still waits there. A track starts a timed
 * command on the tick its wait is one short of the command's length; the walk must hold that command of that track
 * on that tick. Songs that are not in the checkout are skipped (tracked: hbtitle, turrican_bonus).
 */
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadTfmxWalkModule } from '@/engine/__tests__/helpers/tfmxWalkHost';
import { parseTFMXFile } from '@/lib/import/formats/TFMXParser';
import { walkTfmxSong } from '../tfmxSongWalk';
import { tfmxEventTicks, tfmxFollowVisit, tfmxLanes, tfmxRulerRows, tfmxRulerUnit, tfmxVisitAtTick } from '../tfmxTimeAxis';

const SONGS = resolve(import.meta.dirname, '../../../../public/data/songs/tfmx');
// [song, ruler unit, ticks of one pass, lines played]; totals from thoughts/shared/research/tfmx-display-model-2026-12-19.md.
// 0 = no total on record for that song: only the decoder match is asserted.
const CASES: [string, number, number, number][] = [
  ['hbtitle', 8, 12496, 92],
  ['turrican_bonus', 0, 768, 14],
  ['monkey island', 12, 3456, 1],
  ['rocknroll-intro', 0, 0, 0],
  ['m.u.d.s-2', 0, 0, 0],
];

describe.each(CASES)('TFMX time axis: mdat.%s', (name, unit, ticks, lines) => {
  const present = existsSync(`${SONGS}/mdat.${name}`) && existsSync(`${SONGS}/smpl.${name}`);

  it.skipIf(!present)('the walk has every track on the decoder\'s command on the decoder\'s tick', async () => {
    const mdat = new Uint8Array(readFileSync(`${SONGS}/mdat.${name}`)), smpl = new Uint8Array(readFileSync(`${SONGS}/smpl.${name}`));
    const native = parseTFMXFile(mdat.buffer.slice(mdat.byteOffset, mdat.byteOffset + mdat.byteLength) as ArrayBuffer, `mdat.${name}`).tfmxNative!;
    const walk = walkTfmxSong(mdat, native);
    if (unit) expect(tfmxRulerUnit(walk)).toBe(unit);
    if (ticks) expect([walk.ticks, walk.visits.length]).toEqual([ticks, lines]);

    // The axis helpers agree with the walk: lines lie end to end, and every tick is in exactly one of them.
    let at = 0;
    for (const v of walk.visits) { expect(v.tick).toBe(at); at += v.ticks; expect(tfmxRulerRows(v, tfmxRulerUnit(walk)) * tfmxRulerUnit(walk)).toBeGreaterThanOrEqual(v.ticks); }
    expect(at).toBe(walk.ticks);
    expect(tfmxVisitAtTick(walk, walk.ticks - 1)?.visit).toBe(walk.visits.length - 1);
    expect(tfmxVisitAtTick(walk, walk.ticks)).toBeUndefined();
    // A player that reports each line in turn is followed visit by visit, a line the song comes back to included
    // (a line that follows itself reports no change, so it is not told apart).
    for (let i = 1; i < walk.visits.length; i++) {
      if (walk.visits[i].step !== walk.visits[i - 1].step) expect(tfmxFollowVisit(walk, walk.visits[i].step, i - 1)).toBe(i);
    }
    expect(tfmxFollowVisit(walk, -1, 0)).toBe(-1);

    const starts = new Set<string>(); // `${track}:${tick}:${offset}` of the walk's timed commands
    for (const [track, events] of tfmxLanes(walk)) for (const e of events) if (tfmxEventTicks(e) > 0) starts.add(`${track}:${e.tick}:${e.offset}`);

    const session = (await loadTfmxWalkModule()).open(mdat, native.activeSubsong ?? 0, smpl);
    const wrong: string[] = [];
    let checked = 0;
    // One run(1) is one interrupt; a song with a speed above 0 takes several per pattern tick. A pattern tick has
    // passed when the decoder's track positions changed.
    let tick = -1, before = '';
    for (let calls = 0; calls < walk.ticks * 64 && tick < walk.ticks - 1; calls++) {
      session.run(1);
      const tracks = session.tracks();
      expect(tracks, 'the decoder reports its track positions').not.toBeNull();
      const now = tracks!.slice(1).join();
      if (now === before) continue;
      before = now;
      tick++;
      for (let t = 0; 2 + 2 * t < tracks!.length; t++) {
        const offset = tracks![1 + 2 * t], wait = tracks![2 + 2 * t];
        if (offset < 0 || offset + 4 > mdat.length) continue;
        const length = tfmxEventTicks({ aa: mdat[offset], bb: mdat[offset + 1], ee: mdat[offset + 3] });
        if (length === 0 || wait !== length - 1) continue; // not the tick the command starts on
        checked++;
        if (!starts.has(`${t}:${tick}:${offset}`)) wrong.push(`tick ${tick} track ${t}: decoder starts command ${offset}, the walk does not`);
      }
    }
    expect(checked, 'command starts checked').toBeGreaterThan(50);
    expect(wrong.length, `${wrong.length} of ${checked} command starts off:\n${wrong.slice(0, 12).join('\n')}`).toBe(0);
  }, 240_000);
});
