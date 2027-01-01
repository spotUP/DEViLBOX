/**
 * Owner 2027-01-01 (iPhone): "The instrument dialog needs to be it's own page on mobile". On a phone the instrument
 * editor is a view beside Tracker, DJ and Pads, held in `instrumentsPage` and not in `activeView`: every way into the
 * editor goes through openModal('instruments'), and on a phone that leads to the page. A desktop and a tablet keep
 * the dialog.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useUIStore } from '@stores/useUIStore';
import { MAIN_VIEWS, PHONE_LAYOUT_ATTRIBUTE, phoneLayoutShown } from '@stores/uiViews';

const ui = () => useUIStore.getState();
const phone = (on: boolean) => document.documentElement.toggleAttribute(PHONE_LAYOUT_ATTRIBUTE, on);

beforeEach(() => useUIStore.setState({ activeView: 'tracker', instrumentsPage: null, modalOpen: null, modalData: null, modalReturn: null }));
afterEach(() => phone(false));

describe('the Instruments page of a phone', () => {
  it('is where every way into the instrument editor leads on a phone: no dialog is opened', () => {
    phone(true);
    expect(phoneLayoutShown()).toBe(true);
    ui().openModal('instruments');
    expect(ui().instrumentsPage).toBe('sound');
    expect(ui().modalOpen).toBeNull();
  });

  it('is not used on a desktop or a tablet: the editor stays a dialog there', () => {
    ui().openModal('instruments');
    expect(ui().modalOpen).toBe('instruments');
    expect(ui().instrumentsPage).toBeNull();
  });

  it('keeps the view under it, so the way back finds Tracker, DJ or Pads as it was left', () => {
    phone(true);
    ui().setActiveView('drumpad');
    ui().showInstrumentsPage();
    expect(ui().instrumentsPage).toBe('sound');
    expect(ui().activeView).toBe('drumpad');
    ui().leaveInstrumentsPage();
    expect(ui().instrumentsPage).toBeNull();
    expect(ui().activeView).toBe('drumpad');
  });

  it('is left by switching to any view, the one under it included', () => {
    for (const view of ['tracker', 'drumpad'] as const) {
      ui().showInstrumentsPage('list');
      ui().setActiveView(view);
      expect(ui().instrumentsPage, view).toBeNull();
      expect(ui().activeView).toBe(view);
    }
  });

  it('opens on the list when asked to, and a dialog opened over it (Settings, Help) does not leave it', () => {
    phone(true);
    ui().showInstrumentsPage('list');
    expect(ui().instrumentsPage).toBe('list');
    ui().openModal('settings');
    ui().closeModal();
    expect(ui().instrumentsPage).toBe('list');
    // An Edit button pressed on the list leads to the sound.
    ui().openModal('instruments');
    expect(ui().instrumentsPage).toBe('sound');
  });

  it('is no name of activeView: a desktop that reads the stored view never finds a view it cannot draw', () => {
    expect((MAIN_VIEWS as readonly string[]).includes('instruments')).toBe(false);
  });
});
