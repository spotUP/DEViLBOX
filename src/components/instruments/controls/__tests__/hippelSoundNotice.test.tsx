/**
 * Hippel instruments with sound sequence $80 set no sound: the player keeps the one the channel already plays, so they
 * are silent on the keyboard. The editor said nothing about it.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { songBuffer } from '@/engine/__tests__/workletHarness';
import { parseHippel7VPlayed } from '@/engine/__tests__/helpers/tfmxWalkHost';
import { TFMXControls } from '../TFMXControls';

const NOTICE = 'No sound of its own. It keeps the sound the channel already plays.';
afterEach(cleanup);

describe('the Hippel editor', () => {
  it('says which instruments of lethalxcess-intro have no sound of their own, on every tab', async () => {
    const { instruments } = await parseHippel7VPlayed(songBuffer('public/data/songs/hippel-7v/lethalxcess-intro.hip7'), 'lethalxcess-intro.hip7');
    const told: number[] = [];
    for (const i of instruments.filter((x) => x.tfmx)) {
      render(<TFMXControls config={i.tfmx!} onChange={() => {}} />);
      const perTab = screen.getAllByRole('tab').map((tab) => { fireEvent.click(tab); return screen.queryByText(NOTICE) !== null; });
      expect(new Set(perTab).size, `instrument ${i.id}`).toBe(1);
      if (perTab[0]) told.push(i.id);
      cleanup();
    }
    expect(told).toEqual([15, 17, 28, 30, 33]);
  });
});
