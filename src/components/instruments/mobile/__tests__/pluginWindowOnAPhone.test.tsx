/**
 * Owner on the iPhone, 31 December 2026, of Surge's drawn editor: "it's not very useful, it's tiny". The window of a
 * desktop plugin was fitted to the width (Surge: 1141 px on 390), and a finger on it turned knobs only: once zoomed
 * in there was no way to move the picture. It opens enlarged now, with a Move button, and the keys give it their room.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { InstrumentConfig } from '@typedefs/instrument';

vi.mock('@/contexts/ResponsiveContext', () => ({ useResponsiveSafe: () => ({ isPhone: true, isCoarsePointer: true, width: 390, height: 660 }) }));
vi.mock('../../shared/useTestNotes', () => ({ useTestNotes: () => ({ attackNote: () => undefined, releaseNote: () => undefined }) }));

import { FaceplateTouchFrame } from '../FaceplateTouchFrame';
import { SidewaysInstrumentKeys, UprightInstrumentKeys } from '../PhoneInstrumentKeys';
import { PICTURE_OPEN_SCALE, pictureOpenZoom, rememberPicture, rememberedPicture } from '../pluginPicture';
import { faceplateZoom } from '../instrumentTouchLayout';

afterEach(cleanup);
const button = (name: string) => screen.queryByRole('button', { name });
const instrument = { id: 1, name: 'x', synthType: 'Surge' } as InstrumentConfig;

describe('the window of a desktop plugin on a phone', () => {
  it('opens at a scale where its own pixels are a quarter larger, not fitted to the width', () => {
    // Surge: 1141 px on a 390 px frame. Fitted, a pixel of it was 0.34 px.
    const zoom = pictureOpenZoom(1141, 390);
    expect((390 / 1141) * faceplateZoom(390, 390, zoom)).toBeCloseTo(PICTURE_OPEN_SCALE, 5);
    expect(pictureOpenZoom(300, 390), 'a picture that fits is not shrunk').toBe(1);
    expect(pictureOpenZoom(0, 390), 'not drawn yet').toBe(1);
  });

  it('has a Move button: on, a layer over the picture takes the finger and the plugin gets nothing of it', () => {
    const onDocument = vi.fn();
    for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) document.addEventListener(type, onDocument);
    const { container } = render(<FaceplateTouchFrame pluginWindow="test-a"><canvas width={1141} height={711} /></FaceplateTouchFrame>);
    const move = button('Move')!;
    expect(move.getAttribute('aria-pressed')).toBe('false');
    expect(move.className).toContain('min-h-[44px]');
    expect(container.querySelector('[data-faceplate-move]'), 'off: a finger reaches the knobs').toBeNull();

    fireEvent.click(move);
    expect(move.getAttribute('aria-pressed')).toBe('true');
    expect(move.className).toContain('bg-accent-primary');
    const layer = container.querySelector<HTMLElement>('[data-faceplate-move]')!;
    expect(layer.style.touchAction).toBe('pan-x pan-y'); // the frame scrolls under the finger
    expect(layer.parentElement).toBe(container.querySelector('canvas')!.parentElement);
    onDocument.mockClear();
    // The plugins follow the pointer on the document: a move with a finger down is a drag to them
    for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) fireEvent(layer, new MouseEvent(type, { bubbles: true }));
    expect(onDocument).not.toHaveBeenCalled();

    fireEvent.click(move);
    expect(container.querySelector('[data-faceplate-move]')).toBeNull();
    for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) document.removeEventListener(type, onDocument);
  });

  it('keeps its buttons in one row of 44 px', () => {
    const { container } = render(<FaceplateTouchFrame pluginWindow="test-b"><canvas width={1141} height={711} /></FaceplateTouchFrame>);
    const row = container.querySelector('[data-faceplate-buttons]')!;
    expect([...row.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Zoom out', 'Zoom in', 'Fit width', 'Move', 'Keys']);
    expect(row.className).not.toContain('flex-wrap');
    for (const b of row.querySelectorAll('button')) expect(b.className).toContain('min-h-[44px]');
  });

  it('takes the room of the keys until Keys is pressed, upright and sideways', () => {
    render(<>
      <FaceplateTouchFrame pluginWindow="test-c"><canvas width={1141} height={711} /></FaceplateTouchFrame>
      <UprightInstrumentKeys instrument={instrument} />
      <SidewaysInstrumentKeys instrument={instrument} />
    </>);
    const keys = () => [document.querySelector('[data-upright-instrument-keys]'), document.querySelector('[data-sideways-instrument-keys]')].map(Boolean);
    expect(keys()).toEqual([false, false]);
    fireEvent.click(button('Keys')!);
    expect(button('Keys')!.getAttribute('aria-pressed')).toBe('true');
    expect(keys()).toEqual([true, true]);
    fireEvent.click(button('Keys')!);
    expect(keys()).toEqual([false, false]);
  });

  it('gives the keys back when the picture goes, and the next picture starts with them closed', () => {
    const { rerender } = render(<>
      <FaceplateTouchFrame pluginWindow="test-d"><canvas width={1141} height={711} /></FaceplateTouchFrame>
      <UprightInstrumentKeys instrument={instrument} />
    </>);
    fireEvent.click(button('Keys')!);
    rerender(<><UprightInstrumentKeys instrument={instrument} /></>);
    expect(document.querySelector('[data-upright-instrument-keys]')).not.toBeNull();
    rerender(<>
      <FaceplateTouchFrame pluginWindow="test-d"><canvas width={1141} height={711} /></FaceplateTouchFrame>
      <UprightInstrumentKeys instrument={instrument} />
    </>);
    expect(document.querySelector('[data-upright-instrument-keys]')).toBeNull();
  });

  it('remembers Move and the scale per synth for the session', () => {
    rememberPicture('test-e', { zoom: 2, left: 300, top: 40, move: true });
    render(<FaceplateTouchFrame pluginWindow="test-e"><canvas width={1141} height={711} /></FaceplateTouchFrame>);
    expect(button('Move')!.getAttribute('aria-pressed')).toBe('true');
    expect(button('Fit width')!.hasAttribute('disabled'), 'not at fit width: the remembered scale').toBe(false);
    cleanup();
    render(<FaceplateTouchFrame pluginWindow="test-f"><canvas width={1141} height={711} /></FaceplateTouchFrame>);
    expect(button('Move')!.getAttribute('aria-pressed')).toBe('false');
    expect(rememberedPicture('test-e')?.move).toBe(true);
  });

  it('is told apart by the shared wrapper, for the five plugin windows only', () => {
    const wrapper = readFileSync(resolve(__dirname, '../../hardware/HardwareUIWrapper.tsx'), 'utf8');
    expect(wrapper).toContain('<FaceplateTouchFrame pluginWindow={panelIsPluginWindow(props.synthType) ? props.synthType : undefined}>');
  });
});

describe('every other drawn panel on a phone', () => {
  it('keeps its three buttons and its keys', async () => {
    const { container } = render(<>
      <FaceplateTouchFrame><div>panel</div></FaceplateTouchFrame>
      <UprightInstrumentKeys instrument={instrument} />
    </>);
    await act(async () => undefined);
    expect([...container.querySelectorAll('[data-faceplate-buttons] button')].map((b) => b.textContent)).toEqual(['Zoom out', 'Zoom in', 'Fit width']);
    expect(button('Fit width')!.hasAttribute('disabled'), 'opens fitted to the width').toBe(true);
    expect(document.querySelector('[data-upright-instrument-keys]')).not.toBeNull();
  });
});
