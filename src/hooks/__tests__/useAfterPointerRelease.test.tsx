/**
 * The Modulators panel of an instrument appears with the first value a knob stores, that is in the middle of the
 * drag that turns the knob: the editor slid away under the finger (new Odin2, 2026-12-30). A part that comes into
 * being that way waits for the release.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup, act } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { useAfterPointerRelease } from '../useAfterPointerRelease';

const Panel = ({ wanted }: { wanted: boolean }) => (useAfterPointerRelease(wanted) ? <div data-testid="panel" /> : null);
const panel = () => document.querySelector('[data-testid="panel"]');
const pointer = (type: string, pointerId = 1) =>
  act(() => { window.dispatchEvent(Object.assign(new Event(type, { bubbles: true }), { pointerId })); });

afterEach(() => { pointer('pointerup', 1); pointer('pointerup', 2); cleanup(); });

describe('a part that may not appear under a held pointer', () => {
  it('appears at once while no pointer is held', () => {
    const view = render(<Panel wanted={false} />);
    expect(panel()).toBeNull();
    view.rerender(<Panel wanted />);
    expect(panel()).not.toBeNull();
  });

  it('waits for the release when it becomes wanted during a drag', () => {
    const view = render(<Panel wanted={false} />);
    pointer('pointerdown');
    view.rerender(<Panel wanted />);
    expect(panel()).toBeNull();
    pointer('pointerup');
    expect(panel()).not.toBeNull();
  });

  it('waits for the last of two fingers, and for a cancelled touch as for a release', () => {
    const view = render(<Panel wanted={false} />);
    pointer('pointerdown', 1);
    pointer('pointerdown', 2);
    view.rerender(<Panel wanted />);
    pointer('pointerup', 1);
    expect(panel()).toBeNull();
    pointer('pointercancel', 2);
    expect(panel()).not.toBeNull();
  });

  it('stays while a pointer is pressed later, and goes at once when no longer wanted', () => {
    const view = render(<Panel wanted />);
    pointer('pointerdown');
    expect(panel()).not.toBeNull();
    view.rerender(<Panel wanted={false} />);
    expect(panel()).toBeNull();
  });

  it('is what decides the Modulators panel in both places that draw it, and Odin2 has its Scope tab on a phone from the start', () => {
    const header = readFileSync(join(process.cwd(), 'src/components/instruments/shared/EditorHeader.tsx'), 'utf-8');
    expect(header.match(/useAfterPointerRelease\(hasMacros\(instrument\)\)/g)).toHaveLength(2);
    expect(header).not.toMatch(/hasMacros\(instrument\) &&/);
    expect(header).toContain('{(!hideVisualization || scopeTabOnPhone) && (');
    const dispatcher = readFileSync(join(process.cwd(), 'src/components/instruments/editors/SynthTypeDispatcher.tsx'), 'utf-8');
    const odin = dispatcher.slice(dispatcher.indexOf('const odinHeaderBg'), dispatcher.indexOf('const odinHeaderBg') + 1600);
    expect(odin).toMatch(/hideVisualization=\{uiMode === 'hardware'\}[\s\S]*?\n\s*scopeTabOnPhone\n/);
  });
});
