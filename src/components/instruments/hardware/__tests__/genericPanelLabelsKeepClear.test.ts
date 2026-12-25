/**
 * ZYN-KNOB-LABELS-OVERLAP (owner 2026-12-25: "fix the knob labels they oberlap"). The drawn panel of the VSTBridge synths gave
 * every knob a 52 px cell and printed its label on one line, so "Sub Bandwidth Scale" (94 px) ran over both neighbours. A 0..1
 * knob also snapped to 0 or 1. Runs the shipped module on a canvas that records the picture.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { getSynthLayout } from '@/constants/synthLayouts';
import { DEFAULT_ZYNADDSUBFX } from '@/engine/zynaddsubfx/ZynAddSubFXSynth';
import { buildInitBuffer } from '../VSTBridgeGenericHardware';

const DIR = resolve(__dirname, '../../../../../public/vstbridge');
const W = 640, H = 400;
const LABEL_COLOUR = 0xb4b4b4;

interface PanelModule {
  HEAPU8: Uint8Array;
  onParamChange?: (index: number, value: number) => void;
  _malloc(n: number): number;
  _vstbridge_generic_init_with_data(p: number, n: number, w: number, h: number): void;
  _vstbridge_generic_start(): void;
  _vstbridge_generic_shutdown(): void;
}
let running: PanelModule | null = null;
afterEach(() => { running?._vstbridge_generic_shutdown(); running = null; document.body.innerHTML = ''; });

const frames = () => new Promise((r) => setTimeout(r, 120));

async function open(synthType: string, parameters: Record<string, number>) {
  let picture = new Uint8ClampedArray(0);
  const canvas = document.createElement('canvas');
  canvas.id = 'canvas';
  document.body.appendChild(canvas);
  const context = {
    createImageData: (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
    putImageData: (image: { data: Uint8ClampedArray }) => { picture = image.data.slice(); },
  };
  Object.assign(canvas, {
    getContext: () => context,
    getBoundingClientRect: () => ({ left: 0, top: 0, x: 0, y: 0, width: W, height: H, right: W, bottom: H }),
  });
  const code = readFileSync(resolve(DIR, 'VSTBridgeGeneric.js'), 'utf8');
  // `process` is hidden: the module is built for the web and may refuse to start where it sees Node.
  const factory = new Function('process', `${code}\nreturn createVSTBridgeGeneric;`)(undefined) as (o: object) => Promise<PanelModule>;
  const mod = await factory({ canvas, wasmBinary: readFileSync(resolve(DIR, 'VSTBridgeGeneric.wasm')) });
  running = mod;
  const init = buildInitBuffer(synthType, parameters);
  const at = mod._malloc(init.length);
  mod.HEAPU8.set(init, at);
  mod._vstbridge_generic_init_with_data(at, init.length, W, H);
  mod._vstbridge_generic_start();
  await frames();
  return { mod, canvas, picture: () => picture };
}

/** Widths of the printed labels on the label line of a knob row: text with 9 or more empty columns on both sides. */
function printed(picture: Uint8ClampedArray, row: number): number[] {
  const top = 86 + row * 52;
  const widths: number[] = [];
  let start = -1, last = -1;
  for (let x = 13; x < 627; x++) {
    let ink = false;
    for (let y = top; y < top + 6; y++) {
      const i = (y * W + x) * 4;
      if (((picture[i] << 16) | (picture[i + 1] << 8) | picture[i + 2]) === LABEL_COLOUR) ink = true;
    }
    if (!ink) continue;
    if (start >= 0 && x - last > 9) { widths.push(last - start + 1); start = -1; }
    if (start < 0) start = x;
    last = x;
  }
  if (start >= 0) widths.push(last - start + 1);
  return widths;
}

/** The labels in the init buffer: 5 px a character, 1 px of it the gap. */
function labelWidths(init: Uint8Array): number[] {
  const out: number[] = [];
  let p = 4;
  p += 1 + init[p];
  p += 1 + init[p];
  for (let i = 0; i < init[0]; i++) {
    p += 1;
    out.push(init[p] * 5 - 1);
    p += 1 + init[p];
    p += 1 + init[p];
    p += 17;
  }
  return out;
}

const numbers = Object.fromEntries(Object.entries(DEFAULT_ZYNADDSUBFX).filter(([, v]) => typeof v === 'number')) as Record<string, number>;
const layoutKeys = (synthType: string): Record<string, number> => {
  const layout = getSynthLayout(synthType);
  const sections = [...(layout?.sections ?? []), ...(layout?.tabs?.flatMap((t) => t.sections) ?? [])];
  return Object.fromEntries(sections.flatMap((s) => s.controls).map((c) => [c.key, 0]));
};

describe('the drawn panel of the VSTBridge synths', () => {
  it.each(['ZynAddSubFX', 'MdaEPiano', 'MdaJX10', 'MdaDX10', 'ToneAM', 'RaffoSynth', 'CalfMono', 'SetBfree', 'SynthV1', 'TalNoizeMaker', 'Aeolus', 'FluidSynth'])(
    '%s: no knob label touches the next one', async (synthType) => {
      const parameters = synthType === 'ZynAddSubFX' ? numbers : layoutKeys(synthType);
      const expected = labelWidths(buildInitBuffer(synthType, parameters));
      expect(expected.length).toBeGreaterThan(3);
      const { picture } = await open(synthType, parameters);
      let next = 0;
      for (let row = 0; row < 6 && next < expected.length; row++) {
        const widths = printed(picture(), row);
        expect(widths.length, `row ${row}`).toBeGreaterThan(0);
        for (const w of widths) expect(w, `label ${next}, row ${row}`).toBeLessThanOrEqual(expected[next++]);
      }
    }, 20000);

  it('a dragged 0..1 knob stops between its ends', async () => {
    const { mod, canvas } = await open('ZynAddSubFX', { addVolume: 0, subNumHarmonics: 1 });
    const values: number[] = [];
    mod.onParamChange = (_index, value) => { values.push(value); };
    // Two knobs in cells of 94 px ("Sub Filter Stages" is 84 px) from x 18; the knob centre is 14 px under the row top at 56.
    const mouse = (type: string, y: number, target: EventTarget) =>
      target.dispatchEvent(new MouseEvent(type, { bubbles: true, button: 0, clientX: 65, clientY: y }));
    mouse('mousemove', 70, canvas);
    mouse('mousedown', 70, canvas);
    await frames();
    mouse('mousemove', 40, canvas);
    await frames();
    mouse('mouseup', 40, canvas);
    await frames();
    expect(values.at(-1)).toBeCloseTo(0.3, 2);
  }, 20000);
});
