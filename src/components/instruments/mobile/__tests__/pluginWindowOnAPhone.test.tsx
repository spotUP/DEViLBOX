/**
 * Owner on the iPhone, 31 December 2026, of Surge's drawn editor: "it's not very useful, it's tiny". The window of a
 * desktop plugin was fitted to the width (Surge: 1141 px on 390), and a finger on it turned knobs only: once zoomed
 * in there was no way to move the picture. It opens enlarged now, with a Move button, and the keys give it their room.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { InstrumentConfig, SynthType } from '@typedefs/instrument';

vi.mock('@/contexts/ResponsiveContext', () => ({ useResponsiveSafe: () => ({ isPhone: true, isCoarsePointer: true, width: 390, height: 660 }) }));
vi.mock('../../shared/useTestNotes', () => ({ useTestNotes: () => ({ attackNote: () => undefined, releaseNote: () => undefined }) }));

import { FaceplateTouchFrame } from '../FaceplateTouchFrame';
import { SidewaysInstrumentKeys, UprightInstrumentKeys } from '../PhoneInstrumentKeys';
import { pictureNativeWidth, pictureOpenZoom, rememberPicture, rememberedPicture, setPictureKeys } from '../pluginPicture';
import { hardwareCanvasScale } from '../../hardware/hardwareCanvasScale';
import { panelIsPluginWindow, pluginWindowOpenScale } from '../../hardware/HardwareUIWrapper';
import { editorKeys, faceplateZoom } from '../instrumentTouchLayout';

afterEach(cleanup);
const button = (name: string) => screen.queryByRole('button', { name });
const instrument = { id: 1, name: 'x', synthType: 'Surge' } as InstrumentConfig;

describe('the window of a desktop plugin on a phone', () => {
  it('opens at a scale of its own pixels, not fitted to the width', () => {
    // Surge: 1141 px on a 390 px frame. Fitted, a pixel of it was 0.34 px.
    const zoom = pictureOpenZoom(1141, 390, 1.6);
    // The frame's own limit of 4 times the drawn size stopped Surge at 1.37: a plugin's limit is in its own pixels
    expect((390 / 1141) * faceplateZoom(390, 390, zoom, (4 * 1141) / 390)).toBeCloseTo(1.6, 5);
    expect(faceplateZoom(390, 390, zoom)).toBe(4);
    expect(pictureOpenZoom(300, 390, 1.25), 'a picture that fits is not shrunk').toBe(1);
    expect(pictureOpenZoom(0, 390, 1.25), 'not drawn yet').toBe(1);
  });

  it('has a scale of its own for each window: the knob it has most of is about 44 px', () => {
    // One scale of 1.25 for all (71fb1276e) left the knobs of DX7 at 32 px and made OB-Xf's 52 px.
    // Diameters measured on the pictures, in the plugin's pixels; for Surge the height of a slider's row.
    const knob: Record<string, number> = { DX7: 26, OBXf: 42, Helm: 34, Surge: 27 };
    for (const [synthType, size] of Object.entries(knob)) {
      const scale = pluginWindowOpenScale(synthType as SynthType)!;
      expect(size * scale, synthType).toBeGreaterThanOrEqual(42);
      expect(size * scale, synthType).toBeLessThanOrEqual(46);
    }
    // Odin2: one module (355 px) is as wide as the phone, its knobs 26 to 51 px
    expect(355 * pluginWindowOpenScale('Odin2')!).toBeLessThanOrEqual(391);
    expect(pluginWindowOpenScale('Odin2')!).toBeLessThan(1.25);
    expect(pluginWindowOpenScale('TB303' as SynthType), 'no other panel').toBeUndefined();
    expect(panelIsPluginWindow('Odin2')).toBe(true);
  });

  it('takes the scale from the picture, not from a canvas drawn finer for a dense screen', () => {
    // DX7 draws at the density of the screen: its canvas is 2598 px wide on an iPhone for a picture of 866 px,
    // and the window opened three times as large as meant.
    const { container } = render(
      <FaceplateTouchFrame pluginWindow="test-dense" openScale={1.7}><div data-box><canvas width={2598} height={2022} /></div></FaceplateTouchFrame>,
    );
    const frame = container.querySelector<HTMLElement>('[data-faceplate-frame]')!;
    const box = container.querySelector<HTMLElement>('[data-box]')!;
    hardwareCanvasScale(box, 866, 674);
    expect(frame.dataset.nativeWidth).toBe('866');
    expect(pictureNativeWidth(frame, box)).toBe(866);
    delete frame.dataset.nativeWidth;
    expect(pictureNativeWidth(frame, box), 'nothing noted: the canvas').toBe(2598);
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
    expect(layer.style.touchAction).toBe('none'); // the frame carries the picture itself, both ways at once
    expect(layer.parentElement).toBe(container.querySelector('canvas')!.parentElement);
    onDocument.mockClear();
    // The plugins follow the pointer on the document: a move with a finger down is a drag to them
    for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) fireEvent(layer, new MouseEvent(type, { bubbles: true }));
    expect(onDocument).not.toHaveBeenCalled();

    fireEvent.click(move);
    expect(container.querySelector('[data-faceplate-move]')).toBeNull();
    for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) document.removeEventListener(type, onDocument);
  });

  it('moves both ways at once under a finger that goes aslant', () => {
    // Left to the browser, a drag of 150 px left and 90 px up moved the picture 137 px left and 0 px up.
    const { container } = render(<FaceplateTouchFrame pluginWindow="test-aslant"><canvas width={1141} height={711} /></FaceplateTouchFrame>);
    fireEvent.click(button('Move')!);
    const frame = container.querySelector<HTMLElement>('[data-faceplate-frame]')!;
    const layer = container.querySelector<HTMLElement>('[data-faceplate-move]')!;
    const at = (type: string, clientX: number, clientY: number) => fireEvent(layer, new MouseEvent(type, { bubbles: true, clientX, clientY }));
    at('pointerdown', 300, 400);
    at('pointermove', 150, 310);
    expect([frame.scrollLeft, frame.scrollTop]).toEqual([150, 90]);
    at('pointermove', 280, 380);
    expect([frame.scrollLeft, frame.scrollTop]).toEqual([20, 20]);
    at('pointerup', 280, 380);
    at('pointermove', 100, 100);
    expect(frame.scrollLeft, 'no finger down: nothing moves').toBe(20);
  });

  it('keeps its buttons in one row of 44 px', () => {
    const { container } = render(<FaceplateTouchFrame pluginWindow="test-b"><canvas width={1141} height={711} /></FaceplateTouchFrame>);
    const row = container.querySelector('[data-faceplate-buttons]')!;
    expect([...row.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Zoom out', 'Zoom in', 'Fit width', 'Move', 'Keys']);
    expect(row.className).not.toContain('flex-wrap');
    for (const b of row.querySelectorAll('button')) expect(b.className).toContain('min-h-[44px]');
  });

  // Owner 2027-01-01, on an iPhone: "Some hw ui's have no keyboard, surge for example, so i can't play it".
  it('opens with the keys under it, upright and sideways; Keys hides them for more room', () => {
    setPictureKeys(true);
    render(<>
      <FaceplateTouchFrame pluginWindow="test-c"><canvas width={1141} height={711} /></FaceplateTouchFrame>
      <UprightInstrumentKeys instrument={instrument} />
      <SidewaysInstrumentKeys instrument={instrument} />
    </>);
    const keys = () => [document.querySelector('[data-upright-instrument-keys]'), document.querySelector('[data-sideways-instrument-keys]')].map(Boolean);
    expect(keys()).toEqual([true, true]);
    expect(button('Keys')!.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(button('Keys')!);
    expect(button('Keys')!.getAttribute('aria-pressed')).toBe('false');
    expect(keys()).toEqual([false, false]);
    fireEvent.click(button('Keys')!);
    expect(keys()).toEqual([true, true]);
  });

  it('keeps the choice for the session: the next picture opens as the last one was left, and another panel has its keys', () => {
    setPictureKeys(true);
    const { rerender } = render(<>
      <FaceplateTouchFrame pluginWindow="test-d"><canvas width={1141} height={711} /></FaceplateTouchFrame>
      <UprightInstrumentKeys instrument={instrument} />
    </>);
    fireEvent.click(button('Keys')!);
    expect(document.querySelector('[data-upright-instrument-keys]')).toBeNull();
    // the picture goes: an editor without one always has its keys
    rerender(<><UprightInstrumentKeys instrument={instrument} /></>);
    expect(document.querySelector('[data-upright-instrument-keys]')).not.toBeNull();
    // another synth's picture: hidden as chosen
    rerender(<>
      <FaceplateTouchFrame pluginWindow="test-d2"><canvas width={992} height={734} /></FaceplateTouchFrame>
      <UprightInstrumentKeys instrument={instrument} />
    </>);
    expect(document.querySelector('[data-upright-instrument-keys]')).toBeNull();
    fireEvent.click(button('Keys')!);
    expect(document.querySelector('[data-upright-instrument-keys]')).not.toBeNull();
  });

  it('has lower keys under a picture when the phone is held sideways: the picture needs the height', () => {
    setPictureKeys(true);
    const { rerender } = render(<><SidewaysInstrumentKeys instrument={instrument} /><UprightInstrumentKeys instrument={instrument} /></>);
    const heights = () => [...document.querySelectorAll('[data-piano]')].map((el) => el.className.match(/h-(\[76px\]|16|24)/)?.[1]);
    expect(heights()).toEqual(['[76px]', '24']);
    rerender(<>
      <FaceplateTouchFrame pluginWindow="test-d3"><canvas width={1141} height={711} /></FaceplateTouchFrame>
      <SidewaysInstrumentKeys instrument={instrument} /><UprightInstrumentKeys instrument={instrument} />
    </>);
    expect(heights()).toEqual(['16', '24']);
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

  // Found 2027-01-01 at 390 x 660: DrumMachine, TR-707, TR-808 and TB-303 opened on knobs with no way to play a
  // note, and the eleven VIBE panels showed a drawn keyboard of about 8 px a key.
  it('an upright phone editor always has keys, whatever input the panel has of its own', () => {
    expect(editorKeys({ isPhone: true, sideways: false, ownInput: true })).toBe('upright');
    expect(editorKeys({ isPhone: true, sideways: false, ownInput: false })).toBe('upright');
    // held sideways and on a desktop as before
    expect(editorKeys({ isPhone: true, sideways: true, ownInput: false })).toBe('sideways');
    expect(editorKeys({ isPhone: true, sideways: true, ownInput: true })).toBeNull();
    expect(editorKeys({ isPhone: false, sideways: false, ownInput: false })).toBe('desktop');
    expect(editorKeys({ isPhone: false, sideways: false, ownInput: true })).toBeNull();
    const editor = readFileSync(resolve(__dirname, '../../EditInstrumentModal.tsx'), 'utf8');
    expect(editor).toContain("keysUnder === 'upright' && (\n              <UprightInstrumentKeys");
    expect(editor).not.toMatch(/hasBuiltInInput\(currentInstrument\.synthType as SynthType\) && !vibePanelShown && isPhone/);
  });

  it('is told apart by the shared wrapper, for the five plugin windows only', () => {
    const wrapper = readFileSync(resolve(__dirname, '../../hardware/HardwareUIWrapper.tsx'), 'utf8');
    expect(wrapper).toContain('<FaceplateTouchFrame pluginWindow={panelIsPluginWindow(props.synthType) ? props.synthType : undefined} openScale={pluginWindowOpenScale(props.synthType)} picture={pluginWindowPicture(props.synthType)}>');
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
