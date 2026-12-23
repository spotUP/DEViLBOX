import { it, expect, vi, afterEach } from 'vitest';
import { render, cleanup, waitFor } from '@testing-library/react';
import { JamCrackerControls } from '@/components/instruments/controls/JamCrackerControls';
import { LiveFilterCurve } from '@/components/visualization/LiveFilterCurve';
import { DEFAULT_JAMCRACKER } from '@/types/instrument';

// happy-dom holds MutationObserver callbacks only weakly, so the colour cache's observer can be
// collected mid-test and serve the old colour. A browser keeps it: hold the references strongly.
vi.hoisted(() => {
  globalThis.WeakRef = class { target: object; constructor(target: object) { this.target = target; } deref() { return this.target; } } as unknown as WeakRefConstructor;
});

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); document.documentElement.removeAttribute('style'); });

it('repaints a control plot in the new colours after a live theme switch', async () => {
  const fills: string[] = [];
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (t, k: string) => k === 'fillRect'
      ? () => fills.push(String(t.fillStyle))
      : (k in t ? t[k] : () => undefined),
  });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never);
  document.documentElement.style.setProperty('--color-bg', '#111111');
  render(<JamCrackerControls config={DEFAULT_JAMCRACKER} onChange={() => {}} instrumentId={1} />);
  await waitFor(() => expect(fills).toContain('#111111'));
  document.documentElement.style.setProperty('--color-bg', '#eeeeee');
  await waitFor(() => expect(fills).toContain('#eeeeee'));
});

it('repaints the live filter curve in the new colours after a live theme switch', async () => {
  const fills: string[] = [];
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (t, k: string) => k === 'fillRect'
      ? () => fills.push(String(t.fillStyle))
      : (k in t ? t[k] : () => undefined),
  });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never);
  vi.stubGlobal('Path2D', class { lineTo() {} moveTo() {} closePath() {} });
  document.documentElement.style.setProperty('--color-bg', '#111111');
  render(<LiveFilterCurve instrumentId={1} type="lowpass" cutoff={1000} resonance={1} backgroundColor="var(--color-bg)" />);
  await waitFor(() => expect(fills).toContain('#111111'));
  document.documentElement.style.setProperty('--color-bg', '#eeeeee');
  await waitFor(() => expect(fills).toContain('#eeeeee'));
});
