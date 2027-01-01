/**
 * Owner on the iPhone, 31 December 2026, of a plugin's window: "tiny"; it opens enlarged since (FaceplateTouchFrame).
 * Enlarged, a picture drawn once per pixel of the plugin was a blown-up bitmap: Surge at 1.6 on a screen of density 3
 * put each drawn pixel on 4.8 screen pixels. The shipped views draw at any scale from 1 to 4; only DX7 asked for it.
 */
import { describe, expect, it, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pictureDensity } from '../hardwareCanvasScale';

type Exports = Record<string, (...args: number[]) => number> & { HEAPU8: Uint8Array };

async function load(file: string, factory: string): Promise<Exports> {
  const source = readFileSync(resolve('public', `${file}.js`), 'utf8');
  Object.assign(process, { type: 'renderer' });
  const create = new Function('process', `${source}\nreturn ${factory};`)() as (options: object) => Promise<Exports>;
  return create({ wasmBinary: readFileSync(resolve('public', `${file}.wasm`)), print: () => {}, printErr: () => {} });
}

const screenDensity = (value: number) => Object.defineProperty(window, 'devicePixelRatio', { value, configurable: true });
afterEach(() => { screenDensity(1); document.body.innerHTML = ''; });

describe('how fine a plugin view is drawn', () => {
  it('is the density of the screen, 2 at most, where the picture is shown enlarged on a phone', () => {
    document.body.innerHTML = '<div data-faceplate-frame><div id="in"></div></div><div id="out"></div>';
    const inFrame = document.getElementById('in'), outside = document.getElementById('out');
    screenDensity(3);
    expect(pictureDensity(inFrame)).toBe(2); // Odin2 at 3 would be 3600 x 2772, 40 MB a copy
    expect(pictureDensity(outside), 'the desktop keeps its picture').toBe(1);
    expect(pictureDensity(null)).toBe(1);
    screenDensity(1.5);
    expect(pictureDensity(inFrame)).toBe(1.5);
    screenDensity(1);
    expect(pictureDensity(inFrame)).toBe(1);
  });

  it.each([['Helm', 'helm'], ['OBXf', 'obxf'], ['Odin2', 'odin2'], ['Surge', 'surge']])('%s asks its view for that density and sizes the picture by its own pixels', (name, prefix) => {
    const source = readFileSync(resolve(__dirname, `../${name}HardwareUI.tsx`), 'utf8');
    expect(source).toContain('const density = pictureDensity(containerRef.current);');
    expect(source).toContain(`m._${prefix}_ui_init_scaled(density);`);
    expect(source, 'the plain start draws one pixel for one').not.toContain(`m._${prefix}_ui_init();`);
    // The canvas has the view's pixels; the frame and the scale are told the picture's own
    expect(source).not.toMatch(/hardwareCanvasScale\(container, w, h\)/);
  });

  it.each([['Helm', 'helm/HelmUI', 'createHelmUIModule', 'helm', 992, 734], ['OB-Xf', 'obxf/OBXfUI', 'createOBXfUIModule', 'obxf', 1150, 576]] as const)(
    'the shipped %s view draws twice as fine when asked', async (_name, file, factory, prefix, width, height) => {
      const m = await load(file, factory);
      m[`_${prefix}_ui_init_scaled`](2);
      expect([m[`_${prefix}_ui_get_width`](), m[`_${prefix}_ui_get_height`]()]).toEqual([width * 2, height * 2]);
      for (let i = 0; i < 3; i++) m[`_${prefix}_ui_tick`]();
      const start = m[`_${prefix}_ui_get_fb`]();
      const picture = m.HEAPU8.subarray(start, start + width * 2 * height * 2 * 4);
      // Drawn to its far corner: the last quarter of the rows is not left empty
      let drawn = 0;
      for (let i = Math.floor(picture.length * 0.75); i < picture.length; i += 4 * 97) if (picture[i] || picture[i + 1] || picture[i + 2]) drawn++;
      expect(drawn).toBeGreaterThan(1000);
      m[`_${prefix}_ui_shutdown`]();
    }, 120000);
});
