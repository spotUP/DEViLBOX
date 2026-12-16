import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import { DockHost, DockSlot } from '@components/layout/dock/DockHost';
import { ResponsivePanel } from '@components/layout/responsive/ResponsivePanel';
import { setPanelPoppedOut, useDockLayoutStore } from '@stores/useDockLayoutStore';

// The popup itself needs a real browser; assert the one pop-out path is called.
vi.mock('@stores/useDockLayoutStore', async (orig) => ({
  ...(await orig<typeof import('@stores/useDockLayoutStore')>()),
  setPanelPoppedOut: vi.fn(),
}));

/** Owner E8: the instrument list and the automation editor had no pop-out button while at home. */
describe('docked panels offer pop-out at home', () => {
  beforeEach(() => {
    useDockLayoutStore.setState({ layouts: {} });
    vi.mocked(setPanelPoppedOut).mockClear();
  });
  afterEach(cleanup);

  it.each([
    ['instrument-list', 'Instruments'],
    ['automation-editor', 'Automation Editor'],
  ] as const)('%s pops out from home', (id, title) => {
    render(
      <DockHost view="tracker">
        <DockSlot slot="home:automation-editor" />
        <ResponsivePanel id={id} title={title} phone="keep"
          {...(id === 'automation-editor' ? { homeSlot: 'home:automation-editor', onClose: () => {} } : {})}>
          <div>body</div>
        </ResponsivePanel>
      </DockHost>,
    );
    fireEvent.click(screen.getByRole('button', { name: `Pop ${title} out into its own window` }));
    expect(setPanelPoppedOut).toHaveBeenCalledWith(id, true, expect.objectContaining({ w: expect.any(Number) }));
  });
});
