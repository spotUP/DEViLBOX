/**
 * Phone, 30 December 2026: Panels > Editor > Automation opened a dialog that held a title, Cancel and OK and nothing
 * else. The editor itself was drawn under the tracker, behind the dialog's backdrop, out of reach. A phone does not
 * dock, so the panel was drawn where the code mounts it and never moved into the dialog body (its home slot). The
 * Auto DJ popover of a phone held sideways had the same fault.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

const size = vi.hoisted(() => ({ isPhone: true, isCoarsePointer: true, width: 390, height: 660 }));
vi.mock('@/contexts/ResponsiveContext', () => ({ useResponsiveSafe: () => size, useResponsive: () => size }));

import { DockHost, DockSlot } from '@components/layout/dock/DockHost';
import { ResponsivePanel } from '@components/layout/responsive/ResponsivePanel';

afterEach(() => { cleanup(); Object.assign(size, { isPhone: true, width: 390, height: 660 }); });

const view = (dialogOpen: boolean) => (
  <DockHost view="tracker">
    <div data-testid="page">
      <ResponsivePanel id="automation-editor" title="Automation Editor" phone="keep" homeSlot="home:automation-editor" onClose={() => {}}>
        <div>the curve editor</div>
      </ResponsivePanel>
    </div>
    {dialogOpen && <div data-testid="dialog"><DockSlot slot="home:automation-editor" /></div>}
  </DockHost>
);

describe('a panel whose home is a dialog body, on a phone', () => {
  it.each([[390, 660], [844, 390]])('is drawn inside that dialog at %i x %i, not under the view', (width, height) => {
    Object.assign(size, { width, height });
    render(view(true));
    const editor = screen.getByText('the curve editor');
    expect(screen.getByTestId('dialog').contains(editor)).toBe(true);
    expect(screen.getByTestId('page').contains(editor)).toBe(false);
  });

  it('follows the dialog: nothing is drawn before it opens, and the editor is in it when it does', () => {
    const { rerender } = render(view(false));
    expect(screen.queryByText('the curve editor')).toBeNull();
    rerender(view(true));
    expect(screen.getByTestId('dialog').contains(screen.getByText('the curve editor'))).toBe(true);
  });

  it('a kept panel without such a home stays where the code mounts it', () => {
    render(
      <DockHost view="tracker">
        <div data-testid="page"><ResponsivePanel id="dub-deck" title="Dub Deck" phone="keep"><div>the deck</div></ResponsivePanel></div>
      </DockHost>,
    );
    expect(screen.getByTestId('page').contains(screen.getByText('the deck'))).toBe(true);
  });
});
