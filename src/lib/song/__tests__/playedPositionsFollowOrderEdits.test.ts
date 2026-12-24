/**
 * Face The Music: the player's own loops repeat measures (playedPositions). The list names positions of the order the
 * file was loaded with; after an order edit the song time and the start row were counted through the wrong positions.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { useTrackerStore } from '@stores/useTrackerStore';
import { useFormatStore } from '@stores/useFormatStore';
import { parseFaceTheMusicFile } from '@/lib/import/formats/FaceTheMusicParser';
import { timeOrderPositions } from '@/lib/tracker/orderWalk';
import { liveTrackerSong } from '../liveSong';

const DIR = resolve(__dirname, '../../../../public/data/songs/face-the-music');
const parsed = () => ['rock.ftm', 'staticoscillations.ftm']
  .map((f) => parseFaceTheMusicFile(new Uint8Array(readFileSync(resolve(DIR, f))), f)!)
  .find((s) => s.playedPositions)!;
const looped = parsed();

const st = () => useTrackerStore.getState();
const walked = () => timeOrderPositions(liveTrackerSong()).positions.map((p) => p.index);
const straight = () => st().patternOrder.map((_, i) => i);

describe('the player loops of a Face The Music song and an edited order', () => {
  beforeEach(() => {
    const song = parsed();
    st().loadPatterns(song.patterns, song.songPositions);
    useFormatStore.getState().applyEditorMode(song);
  });

  it('follows the loops of the file while the order is the loaded one', () => {
    expect(walked()).toEqual(looped.playedPositions);
    expect(walked()).not.toEqual(straight());
  });

  it.each<[string, () => void]>([
    ['insertInOrder', () => st().insertInOrder(0, 0)],
    ['addToOrder', () => st().addToOrder(0, 1)],
    ['duplicatePosition', () => st().duplicatePosition(0)],
    ['reorderPositions', () => st().reorderPositions(0, 2)],
    ['setPatternOrder', () => st().setPatternOrder([1, ...st().patternOrder])],
  ])('%s: plays every position of the new order once, not the old loops', (_name, edit) => {
    edit();
    expect(walked()).toEqual(straight());
  });

  it('taking the inserted position out again brings the loops back', () => {
    st().insertInOrder(0, 0);
    st().removeFromOrder(0);
    expect(walked()).toEqual(looped.playedPositions);
  });

  it('a played order handed over by the caller does not take the loops of the loaded one', () => {
    const reversed = [...st().patternOrder].reverse();
    expect(liveTrackerSong({ songPositions: reversed }).playedPositions).toBeUndefined();
  });
});
