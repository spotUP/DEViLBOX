/**
 * Reachability for the AMB-1 panel: Fm1AmbControls renders with the real wasm parameter table, the real
 * CurveCanvas draws on a (recording) 2D context, and a Glide value change redraws the bass glide plot.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, act, findByText, waitFor } from '@testing-library/react';
import { readFm1AmbWasmData } from '@/engine/fm1amb/fm1ambWasm';
import { FM1AMB_CP } from '../fm1ambCurves';

vi.mock('@/engine/fm1amb/fm1ambWasm', async (orig) => {
  const real = await orig<typeof import('@/engine/fm1amb/fm1ambWasm')>();
  const dir = path.join(process.cwd(), 'public/fm1amb');
  const data = real.readFm1AmbWasmData(fs.readFileSync(path.join(dir, 'Fm1Amb.js'), 'utf8'), fs.readFileSync(path.join(dir, 'Fm1Amb.wasm')));
  return { ...real, loadFm1AmbWasmData: () => data };
});

import { Fm1AmbControls } from '../../controls/Fm1AmbControls';

let strokes: number[][] = [];
let line: number[] = [];
const noopCtx = new Proxy({} as Record<string, unknown>, { get: () => () => {}, set: () => true });
const ctxStub = new Proxy({} as Record<string, unknown>, {
  get: (_t, prop: string) => {
    if (prop === 'beginPath') return () => { line = []; };
    if (prop === 'moveTo' || prop === 'lineTo') return (x: number, y: number) => { line.push(Math.round(x * 100) / 100, Math.round(y * 100) / 100); };
    if (prop === 'stroke') return () => { if (line.length > 4) strokes.push([...line]); };
    return () => {};
  },
  set: () => true,
});

beforeEach(() => {
  strokes = [];
  vi.stubGlobal('ResizeObserver', class {
    cb: (e: Array<{ contentRect: { width: number } }>) => void;
    constructor(cb: (e: Array<{ contentRect: { width: number } }>) => void) { this.cb = cb; }
    observe() { this.cb([{ contentRect: { width: 300 } }]); }
    disconnect() {}
  });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    return (this.style.width === '100%' ? ctxStub : noopCtx) as never;
  });
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('Fm1AmbControls draws plots that follow their knobs', () => {
  it('a Glide change redraws the drawn strokes', async () => {
    expect(readFm1AmbWasmData).toBeDefined();
    const params = (glide: number) => Array.from({ length: 28 }, (_, i) => (i === FM1AMB_CP.GLIDE ? glide : i === FM1AMB_CP.TEMPO ? 72 : 50));
    const { container, rerender } = render(<Fm1AmbControls config={{ params: params(0), followBpm: true }} onChange={() => {}} />);
    await findByText(container, 'Pulse', { selector: 'span' });
    await waitFor(() => expect(strokes.length).toBeGreaterThan(0));
    const before = strokes.map((s) => s.join(','));
    expect(before.length, 'the plots were drawn at all').toBeGreaterThan(0);
    strokes = [];
    act(() => { rerender(<Fm1AmbControls config={{ params: params(100), followBpm: true }} onChange={() => {}} />); });
    await waitFor(() => expect(strokes.length).toBeGreaterThan(0));
    const after = strokes.map((s) => s.join(','));
    expect(after.length, 'a Glide change redrew').toBeGreaterThan(0);
    expect(after.some((s) => !before.includes(s)), 'a stroke differs after the Glide change').toBe(true);
  });
});
