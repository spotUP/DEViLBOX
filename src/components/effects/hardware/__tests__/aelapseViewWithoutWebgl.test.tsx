/** The Aelapse view in a browser without WebGL: only the springs picture is missing. The shipped UI build runs in the view. */
import { it, expect, afterEach, vi } from 'vitest';
import { render, cleanup, waitFor, act } from '@testing-library/react';
import { readFileSync } from 'node:fs';

vi.mock('@/engine/effects/AelapseEffect', () => ({ AelapseEffect: class {} }));
vi.mock('@/stores/useAudioStore', () => ({ useAudioStore: { getState: () => ({ toneEngineInstance: null }) } }));

import { AelapseHardwareUI } from '../AelapseHardwareUI';

type Create = (options: object) => Promise<object>;
const page = window as unknown as Record<string, unknown>;

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); delete page.createAelapseUIModule; });

it('draws the view, takes knob moves and says that the springs picture needs WebGL', async () => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  let picture = new Uint8ClampedArray();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((type: string) => (type === '2d' ? {
    createImageData: (width: number, height: number) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }),
    putImageData: (img: ImageData) => { picture = img.data; },
  } : null)) as unknown as HTMLCanvasElement['getContext']);
  Object.assign(process, { type: 'renderer' }); // the build takes the page path, see pluginViewsRestWhenIdle.test.ts
  const create = new Function('process', `${readFileSync('public/aelapse/AelapseUI.js', 'utf8')}\nreturn createAelapseUIModule;`)() as Create;
  page.createAelapseUIModule = () => create({ wasmBinary: readFileSync('public/aelapse/AelapseUI.wasm'), print: () => {}, printErr: () => {} });

  const moved = vi.fn();
  const { container } = render(<AelapseHardwareUI onUpdateParameter={moved} />);
  const canvas = container.querySelector('canvas')!;
  await waitFor(() => expect(container.textContent).not.toContain('Loading'), { timeout: 30000 });
  expect(container.textContent).not.toContain('Error');
  expect(container.textContent).toContain('The springs picture needs WebGL');
  expect(canvas.style.display).toBe('block');
  await waitFor(() => expect(new Set(picture).size).toBeGreaterThan(10)); // a drawn picture, not one flat colour

  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: canvas.width, height: canvas.height }) as DOMRect;
  const pointer = (type: string, x: number, y: number, buttons: number) => act(async () => {
    (type === 'pointerdown' ? canvas : document).dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y, buttons, bubbles: true }));
    await new Promise((done) => setTimeout(done, 20));
  });
  // drag upwards from points across the view until one of them is a knob
  for (let y = 80; y < canvas.height && !moved.mock.calls.length; y += 40) {
    for (let x = 30; x < canvas.width * 0.75 && !moved.mock.calls.length; x += 40) {
      await pointer('pointerdown', x, y, 1);
      await pointer('pointermove', x, y - 30, 1);
      await pointer('pointerup', x, y - 30, 0);
    }
  }
  expect(moved).toHaveBeenCalled();
}, 90000);
