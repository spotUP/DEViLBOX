/** The pack creator, opened from the Up Rough Ting view: a sample goes on a pad, Save Pack gives a zip, the instrument stays as it was. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import JSZip from 'jszip';

vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => ({ ensureInstrumentReady: async () => {}, triggerNoteAttack: vi.fn(), triggerNoteRelease: vi.fn(), getInstrument: () => undefined, instruments: new Map(), invalidateInstrument: () => {} }),
}));
// no audio decoder in the test: a made tone stands for the file
const sample = vi.hoisted(() => ({ frames: 2000, counts: 1 })); // counts: frames of a real file that one frame here stands for
vi.mock('@engine/upRoughTing/upRoughTingPackMaker', async (actual) => ({
  ...(await actual<typeof import('@engine/upRoughTing/upRoughTingPackMaker')>()),
  decodeTingSample: async () => ({ rate: 22050, channels: 1 as const, frames: new Int16Array(sample.frames).fill(8000) }),
}));
vi.mock('@engine/upRoughTing/upRoughTingKit', async (actual) => {
  const kit = await actual<typeof import('@engine/upRoughTing/upRoughTingKit')>();
  return { ...kit, tingNoRoom: (sounds: Parameters<typeof kit.tingNoRoom>[0]) => kit.tingNoRoom(sounds.map((s) => ({ ...s, frames: s.frames * sample.counts }))) };
});
const saved = vi.hoisted(() => ({ files: [] as { blob: Blob; name: string }[] }));
vi.mock('@components/dialogs/coverDesigner/coverExport', () => ({ downloadBlob: (blob: Blob, name: string) => { saved.files.push({ blob, name }); } }));

import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useUpRoughTingStore } from '@stores/useUpRoughTingStore';
import { useNotificationStore } from '@stores/useNotificationStore';
import { TING_ROOM } from '@engine/upRoughTing/upRoughTingKit';
import { useConfirmStore } from '@stores/useConfirmStore';
import type { InstrumentConfig } from '@typedefs/instrument';
import { UpRoughTingPanel } from '../up-rough-ting/UpRoughTingPanel';

const ID = 1;
const KIT = { pad: { 0: { sound: 1 } }, sounds: [{ number: 1, name: 'one', rate: 22050, channels: 1 as const, pcm: btoa('\0'.repeat(300)) }] };
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
/** The Close button at the bottom; the cross in the title has the same name and does the same. */
const close = () => fireEvent.click(screen.getAllByRole('button', { name: 'Close' }).at(-1)!);
const addFile = (name: string) => fireEvent.change(screen.getByLabelText('Sample file for the pack'), { target: { files: [{ name, arrayBuffer: async () => new ArrayBuffer(8) }] } });

beforeEach(() => {
  sample.frames = 2000;
  sample.counts = 1;
  useNotificationStore.getState().clearAll();
  saved.files = [];
  useInstrumentStore.setState({ instruments: [{ id: ID, name: 'Ting', type: 'synth', synthType: 'UpRoughTing', effects: [], volume: 0, pan: 0, upRoughTing: KIT } as unknown as InstrumentConfig], currentInstrumentId: ID });
  useUpRoughTingStore.setState({ pads: {}, packs: {} });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('Up Rough Ting pack creator', () => {
  it('opens beside Load Pack, takes a sample on a pad and saves a zip with it', async () => {
    render(<UpRoughTingPanel instrumentId={ID} />);
    expect(screen.getAllByRole('button', { name: 'Create Pack' })).toHaveLength(1);
    press('Create Pack');
    expect((screen.getByRole('button', { name: 'Save Pack' }) as HTMLButtonElement).disabled).toBe(true);

    press('Pad B Bass 5');
    addFile('deep bass.wav');
    await waitFor(() => expect((screen.getByLabelText('Sample Name') as HTMLInputElement).value).toBe('deep bass'));
    fireEvent.change(screen.getByLabelText('Pack Name'), { target: { value: 'Yard Tape' } });
    fireEvent.change(screen.getByLabelText('Tempo (BPM)'), { target: { value: '88' } });
    press('Save Pack');
    await waitFor(() => expect(saved.files).toHaveLength(1));

    expect(saved.files[0].name).toBe('Yard Tape 88 BPM.zip');
    const zip = await JSZip.loadAsync(await saved.files[0].blob.arrayBuffer());
    expect(Object.keys(zip.files)).toEqual(['B05 deep bass.wav']);
    // the instrument is as it was
    expect(useInstrumentStore.getState().instruments[0].upRoughTing).toBe(KIT);
  });

  it('starts from the pads now loaded, and asks before it closes with changes', async () => {
    render(<UpRoughTingPanel instrumentId={ID} />);
    press('Create Pack');
    press('Pads Now Loaded');
    await waitFor(() => expect(screen.getByText('1 of 48 pads hold a sample')).toBeTruthy());
    press('Pad A Drums 9');
    addFile('rim.wav');
    await waitFor(() => expect(screen.getByText('2 of 48 pads hold a sample, not saved')).toBeTruthy());

    close();
    await waitFor(() => expect(useConfirmStore.getState().request?.title).toBe('Pack not saved'));
    useConfirmStore.getState()._cancel();
    expect(screen.getByRole('button', { name: 'Save Pack' })).toBeTruthy();
    close();
    await waitFor(() => expect(useConfirmStore.getState().request).not.toBeNull());
    useConfirmStore.getState()._confirm();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Save Pack' })).toBeNull());
  });

  it('says at once and again at Save Pack that a sample is too long to play, with the length that fits', async () => {
    const told = () => useNotificationStore.getState().notifications.filter((n) => n.type === 'warning').map((n) => n.message);
    sample.counts = TING_ROOM / 1024;
    sample.frames = 1025;
    render(<UpRoughTingPanel instrumentId={ID} />);
    press('Create Pack');
    press('Pad B Bass 5');
    addFile('whole song.wav');
    await waitFor(() => expect(told()).toEqual([expect.stringMatching(/^No memory for whole song\. It does not play\. .*seconds at 22050 Hz/)]), { timeout: 20_000 });
    press('Save Pack');
    await waitFor(() => expect(saved.files).toHaveLength(1), { timeout: 20_000 });
    expect(told()).toHaveLength(2);
  }, 60_000);
});
