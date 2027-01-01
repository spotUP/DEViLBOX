/**
 * The drawn DX7 editor before it has the voice of its instrument. It stores a turn as the difference to that voice,
 * so until the engine has answered nothing can be stored: the knobs turned all the same and nothing was kept, and
 * without a firmware ROM the engine never answers (found on a phone without the ROM, 31 December 2026). The picture
 * takes no press now and the notices say why; both go the moment the voice is there.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const engine = vi.hoisted(() => ({ instruments: new Map<number, unknown>() }));
vi.mock('@engine/ToneEngine', () => {
  const known: Record<string, unknown> = { instruments: engine.instruments, getInstrumentKey: (id: number) => (id << 16) | 0xffff };
  const fake = new Proxy(known, { get: (t, p: string) => (p in t ? t[p] : () => undefined) });
  return { getToneEngine: () => fake, ToneEngine: { getInstance: () => fake } };
});
vi.mock('@components/instruments/controls/usePatchPicker', () => ({ usePatchPicker: () => ({ openPicker: () => {}, picker: null }) }));

import { DexedHardwareUI } from '../DexedHardwareUI';
import { PICTURE_NOTICE_DELAY_MS, PictureKeepsNothingNotice } from '../PictureKeepsNothingNotice';
import { RomMissingNotice } from '../../shared/RomMissingNotice';
import { DX7Synth } from '@engine/dx7/DX7Synth';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useRomDialogStore } from '@stores/useRomDialogStore';
import type { InstrumentConfig } from '@typedefs/instrument';

const ID = 7;
const VOICE_PTR = 2048;
const win = window as unknown as Record<string, unknown>;

function uiModule() {
  const HEAPU8 = new Uint8Array(8192);
  const down = vi.fn();
  const own: Record<string, unknown> = {
    HEAPU8, _malloc: () => 1024, _dexed_ui_get_width: () => 2, _dexed_ui_get_height: () => 2, _dexed_ui_on_mouse_down: down,
    _dexed_ui_get_voice_data: () => VOICE_PTR,
    _dexed_ui_load_sysex: (ptr: number, len: number) => HEAPU8.copyWithin(VOICE_PTR, ptr, ptr + len),
  };
  const mod = new Proxy(own, { get: (t, p) => (typeof p !== 'string' || p === 'then' ? undefined : p in t ? t[p] : () => 0) });
  return { mod, HEAPU8, down };
}
const dx7 = (id: number) => ({ id, name: 'x', type: 'synth', synthType: 'DX7', effects: [], volume: 0, pan: 0 }) as unknown as InstrumentConfig;
const stored = () => useInstrumentStore.getState().instruments.find((i) => i.id === ID)!;
const layer = () => document.querySelector('[data-picture-no-edits]');

async function open(view = <><RomMissingNotice instrumentId={ID} /><PictureKeepsNothingNotice instrumentId={ID} /><DexedHardwareUI instrumentId={ID} /></>) {
  const ui = uiModule();
  win.createDexedUIModule = () => Promise.resolve(ui.mod);
  render(view);
  await waitFor(() => expect(win._dexedUIMidiCallback).toBeTypeOf('function'));
  await waitFor(() => expect(document.querySelector('canvas')!.style.display).toBe('block'));
  return ui;
}

beforeEach(() => {
  engine.instruments.clear();
  useInstrumentStore.setState({ instruments: [dx7(ID)], currentInstrumentId: ID });
  useRomDialogStore.setState({ pendingRomRequest: null, missingRoms: {}, skippedThisSession: {}, openInstrumentId: null });
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    createImageData: () => ({ data: new Uint8ClampedArray(16) }), putImageData: () => {},
  } as unknown as null);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('the drawn DX7 editor before it has the voice of its instrument', () => {
  it('takes no press, and stores nothing of what the picture shows', async () => {
    // The engine is there and silent: no firmware ROM, so it never hands out its voice
    engine.instruments.set((ID << 16) | 0xffff, { readVoice: () => Promise.resolve(null) });
    const ui = await open();
    const cover = layer() as HTMLElement;
    expect(cover, 'a layer lies over the picture').not.toBeNull();
    expect(cover.parentElement).toBe(document.querySelector('canvas')!.parentElement);
    // The plugin follows the pointer on the document: nothing of a press on the layer gets there
    const onDocument = vi.fn();
    for (const type of ['pointerdown', 'pointermove', 'pointerup']) document.addEventListener(type, onDocument);
    for (const type of ['pointerdown', 'pointermove', 'pointerup']) fireEvent(cover, new MouseEvent(type, { bubbles: true }));
    expect(onDocument).not.toHaveBeenCalled();
    expect(ui.down).not.toHaveBeenCalled();
    for (const type of ['pointerdown', 'pointermove', 'pointerup']) document.removeEventListener(type, onDocument);
    ui.HEAPU8[VOICE_PTR + 16] = 77;
    await act(() => new Promise((done) => setTimeout(done, 300)));
    expect(stored().dx7?.vced).toBeUndefined();
  });

  it('says so with the Load ROM button of the editor while the ROM is missing', async () => {
    engine.instruments.set((ID << 16) | 0xffff, { readVoice: () => Promise.resolve(null) });
    useRomDialogStore.setState({ missingRoms: { [ID]: 'DX7' } });
    await open();
    const line = document.querySelector('[data-rom-missing]')!;
    expect(line.textContent).toContain('the ROM is missing');
    expect(line.textContent).toContain('Its picture takes no changes until the ROM is loaded.');
    expect(document.querySelector('[data-picture-keeps-nothing]'), 'one line, not two').toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Load ROM' }));
    expect(useRomDialogStore.getState().pendingRomRequest).toMatchObject({ instrumentId: ID, synthType: 'DX7' });
  });

  it('says that the instrument has not started when no ROM is noted as missing, after a moment', async () => {
    engine.instruments.set((ID << 16) | 0xffff, { readVoice: () => Promise.resolve(null) });
    await open();
    expect(document.querySelector('[data-picture-keeps-nothing]'), 'a start takes a moment: nothing flashes').toBeNull();
    await act(() => new Promise((done) => setTimeout(done, PICTURE_NOTICE_DELAY_MS + 100)));
    expect(document.querySelector('[data-picture-keeps-nothing]')!.textContent).toContain('this picture takes no changes');
  }, 15000);

  it('lets go as soon as the voice is there: the layer and the sentence leave, and a turn is stored', async () => {
    let voice: Uint8Array | null = null;
    engine.instruments.set((ID << 16) | 0xffff, { readVoice: () => Promise.resolve(voice), setVcedParam: vi.fn() });
    useRomDialogStore.setState({ missingRoms: { [ID]: 'DX7' } });
    const ui = await open();
    expect(layer()).not.toBeNull();
    voice = new Uint8Array(155).fill(40); // the ROM was loaded and the engine answers
    await waitFor(() => expect(layer()).toBeNull());
    expect(document.querySelector('[data-rom-missing]')!.textContent).not.toContain('Its picture takes no changes');
    ui.HEAPU8[VOICE_PTR + 16] = 77;
    await waitFor(() => expect(stored().dx7?.vced).toEqual({ '16': 77 }));
  });

  it('has its ROM noted as missing on every DX7 of the song, and on none once it is loaded', async () => {
    // Noted on the first DX7 only, the editor of a second one said nothing of a ROM
    useInstrumentStore.setState({ instruments: [dx7(3), dx7(ID), { ...dx7(9), synthType: 'Surge' } as InstrumentConfig] });
    const synth = DX7Synth as unknown as { requestRom(reason: string): Promise<void>; romArrived(): Promise<void> };
    await synth.requestRom('loaded');
    expect(useRomDialogStore.getState().missingRoms).toEqual({ 3: 'DX7', [ID]: 'DX7' });
    await synth.romArrived();
    expect(useRomDialogStore.getState().missingRoms).toEqual({});
  });
});
