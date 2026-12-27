/**
 * The Sync control names the note and time the engine really sets, not the full length of the chosen note.
 * RE Tape Echo holds 155 ms at most: at 60 BPM a 1/1 note (4 s) is halved to 1/32, 125 ms.
 */
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { useTransportStore } from '@stores/useTransportStore';
import { computeSyncedValue, type SyncDivision } from '@engine/bpmSync';
import { reTapeEchoRateToMs } from '@engine/effects/reTapeEchoRate';
import { BpmSyncControl, type BpmSyncControlProps } from '../BpmSyncControl';

/** The whole text of the control: the Sync button, the chosen note, then the note and time that sound. */
const shown = (effectType: string, bpm: number, syncDivision: SyncDivision): string => {
  useTransportStore.setState({ bpm });
  const props: BpmSyncControlProps = { effectType, bpmSync: 1, syncDivision, onToggleSync: () => {}, onChangeDivision: () => {} };
  return render(React.createElement(BpmSyncControl, props)).container.textContent ?? '';
};

afterEach(cleanup);

describe('Sync control text', () => {
  it('shows the halved note and time of an echo that cannot hold the chosen note', () => {
    // What the engine sends for this setting, as a time: the screen must say the same.
    expect(reTapeEchoRateToMs(computeSyncedValue(60, '1/1', 'reTapeEchoRate'))).toBeCloseTo(125, 5);
    expect(shown('RETapeEcho', 60, '1/1')).toMatch(/1\/32 125ms halved to fit$/);
  });

  it('shows a dotted note halved as a dotted note', () => {
    expect(shown('RETapeEcho', 120, '1/4d')).toMatch(/1\/32\. 94ms halved to fit$/);
  });

  it('says so when the effect stops at its limit and no note fits', () => {
    expect(shown('RETapeEcho', 174, '1/32')).toMatch(/[^ ]47ms limit of the effect$/);
  });

  it('shows the halved note of a delay whose range the note exceeds', () => {
    // Space Echo holds 1500 ms: 4 s at 60 BPM is halved twice.
    expect(shown('SpaceEcho', 60, '1/1')).toMatch(/1\/4 1\.00s halved to fit$/);
  });

  it('shows the halved note of the RE-201, whose head 1 holds 700 ms', () => {
    expect(shown('RE201', 60, '1/1')).toMatch(/1\/8 500ms halved to fit$/);
  });

  it('shows the time of the real beat when the song alternates its speed', () => {
    useTransportStore.setState({ beatTicks: 19 }); // rows of 12 and 7 ticks
    expect(shown('Delay', 125, '1/4')).toMatch(/380ms$/);
    useTransportStore.setState({ beatTicks: 24 });
  });

  it('shows only the time when the note plays as chosen', () => {
    const text = shown('Delay', 120, '1/4');
    expect(text).toMatch(/500ms$/);
    expect(text).not.toMatch(/ 500ms$/);
  });
});
