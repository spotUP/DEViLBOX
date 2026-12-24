/** 2026-12-24: a key on an instrument of a whole-song player without a keyboard voice did nothing and said nothing. */
import { it, expect, vi } from 'vitest';

const { told } = vi.hoisted(() => ({ told: [] as string[] }));
vi.mock('@stores/useNotificationStore', async (orig) => {
  const real = await orig<typeof import('@stores/useNotificationStore')>();
  return { ...real, notify: { ...real.notify, info: (m: string) => { told.push(m); } } };
});

import { ToneEngine } from '../ToneEngine';
import { WHOLE_SONG_SYNTH_TYPES } from '../wholeSongSynths';
import { hasWholeSongKeyboard } from '../wholeSongKeyboard/WholeSongKeyboardSynth';
import { resetWholeSongKeyNotices } from '../wholeSongKeyboard';
import type { InstrumentConfig } from '@typedefs/instrument';

const press = (synthType: string, period?: number) =>
  ToneEngine.prototype.triggerNoteAttack.call(
    { getInstrument: () => null, amigaPeriodSong: false } as unknown as ToneEngine,
    1, 'C4', 0, 1, { id: 1, name: 'x', synthType } as unknown as InstrumentConfig, period);

it('every whole-song type without a voice gives the notice for a key, once, and none for a note of the song', () => {
  const types = [...WHOLE_SONG_SYNTH_TYPES].filter((t) => !hasWholeSongKeyboard(t));
  expect(types).toContain('GmeSynth');
  const wrong: string[] = [];
  for (const t of types) {
    resetWholeSongKeyNotices();
    told.length = 0;
    press(t, 428);
    const fromSong = told.length;
    press(t); press(t);
    if (fromSong !== 0 || told.length !== 1) wrong.push(`${t}: ${fromSong}, ${told.length}`);
  }
  expect(wrong).toEqual([]);
});
