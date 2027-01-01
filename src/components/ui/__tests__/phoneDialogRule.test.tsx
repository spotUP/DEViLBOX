/**
 * Dialogs and notices stay clear of the phone's bottom tab bar (owner 2026-12-29,
 * phone tour: "Next" of New Song and "Accept" of Groove Settings lay under the bar,
 * a notice covered the bar and the keys).
 *
 * One rule, at the end of src/index.css, keyed on `html[data-bottom-bar]`: a
 * `dialog-screen` ends above the bar and its dialog is never larger than it; the
 * `toast-stack` goes to the top. jsdom has no layout, so the tests hold the three
 * parts of the chain: the flag is set, the rule is in the stylesheet, and every
 * dialog carries the class.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup, renderHook, act } from '@testing-library/react';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { Modal } from '../Modal';
import { ToastNotification } from '../ToastNotification';
import { notify, useNotificationStore } from '@stores/useNotificationStore';
import { useBottomBarFlag } from '@components/layout/responsive/useBottomBarFlag';

const SRC = join(__dirname, '..', '..', '..');

afterEach(() => {
  cleanup();
  act(() => useNotificationStore.getState().clearAll());
});

describe('the bottom bar says that it is there', () => {
  it('sets data-phone on any phone, held sideways too, where there is no bar', () => {
    const { rerender } = renderHook(({ bar, phone }) => useBottomBarFlag(bar, phone), { initialProps: { bar: false, phone: true } });
    expect(document.documentElement.hasAttribute('data-phone')).toBe(true);
    expect(document.documentElement.hasAttribute('data-bottom-bar')).toBe(false);
    rerender({ bar: false, phone: false });
    expect(document.documentElement.hasAttribute('data-phone')).toBe(false);
  });

  it('sets data-bottom-bar on <html> while the bar is shown, and takes it away after', () => {
    const { rerender, unmount } = renderHook(({ shown }) => useBottomBarFlag(shown), { initialProps: { shown: true } });
    expect(document.documentElement.hasAttribute('data-bottom-bar')).toBe(true);
    rerender({ shown: false });
    expect(document.documentElement.hasAttribute('data-bottom-bar')).toBe(false);
    rerender({ shown: true });
    unmount();
    expect(document.documentElement.hasAttribute('data-bottom-bar')).toBe(false);
  });
});

describe('the stylesheet keeps dialogs and notices off the bar', () => {
  const css = readFileSync(join(SRC, 'index.css'), 'utf8');
  const rule = (selector: string): string => {
    const at = css.indexOf(`${selector} {`);
    expect(at, `rule "${selector}" is in index.css`).toBeGreaterThan(-1);
    return css.slice(at, css.indexOf('}', at));
  };

  it('ends a dialog screen above the bar and caps the dialog to the screen', () => {
    expect(rule('html[data-bottom-bar] .dialog-screen')).toMatch(/bottom:\s*calc\(var\(--mobile-tab-bar-height\)/);
    const dialog = rule('html[data-phone] .dialog-screen > *');
    expect(dialog).toMatch(/max-height:\s*100%/);
    expect(dialog).toMatch(/max-width:\s*100%/);
  });

  it('gives buttons, fields and tabs in a dialog finger size, but not a drawn front panel', () => {
    const at = css.indexOf(':where(html[data-phone] :is(.dialog-screen, .phone-touch))');
    expect(at).toBeGreaterThan(-1);
    const touch = css.slice(at, css.indexOf('}', at));
    expect(touch).toMatch(/min-height:\s*44px/);
    for (const part of ['button', 'input', 'select', "[role='tab']", '.toggle-switch', '[data-phone-front]']) expect(touch).toContain(part);
  });

  it('makes a small button of the design system finger wide too: one icon, or a short word', () => {
    // .btn-sm has a least width of 20 px of its own: under a rule kept below every class, the close button of
    // Groove Settings stayed 28 px wide, "Bus" and "Kill" of the Dub Deck 36 and 32 px (measured at 390 x 660).
    const small = css.match(/\.btn-sm\s*\{[^}]*\}/)?.[0] ?? '';
    expect(small).toMatch(/min-width:\s*20px/);
    const at = css.indexOf('html[data-phone] :is(.dialog-screen, .phone-touch)\n  :is(.btn-sm, .btn-compact):where(');
    expect(at).toBeGreaterThan(-1);
    const wide = css.slice(at, css.indexOf('}', at));
    expect(wide).toMatch(/min-width:\s*44px/);
    for (const part of ['[data-phone-front]', '[data-faceplate-frame]', '.db303-editor']) expect(wide, 'not in a drawn front panel').toContain(part);
    expect(wide.slice(0, wide.indexOf('{')), 'counts as classes, so it stands above .btn-sm').not.toMatch(/^:where/);
  });

  it('makes a tab with a short name finger wide', () => {
    // "EQ" of the Dub Deck: 31 px
    const at = css.indexOf("  :where([role='tab']):where(:not(");
    expect(at).toBeGreaterThan(-1);
    expect(css.slice(at, css.indexOf('}', at))).toMatch(/min-width:\s*44px/);
  });

  it('makes the line of a tick box or a choice finger high', () => {
    // The finger rule leaves the 16 px box out; its line was 20 px in Save As and 29 px in Song Cleanup (measured).
    const at = css.indexOf("  :where(label:has(> input:is([type='checkbox'], [type='radio'])))");
    expect(at).toBeGreaterThan(-1);
    expect(css.slice(css.lastIndexOf('\n', at - 2), at)).toContain(':where(html[data-phone] :is(.dialog-screen, .phone-touch))');
    const line = css.slice(at, css.indexOf('}', at));
    expect(line).toMatch(/min-height:\s*44px/);
    for (const part of ['[data-phone-front]', '[data-faceplate-frame]', '.db303-editor']) expect(line, 'not in a drawn front panel').toContain(part);
  });

  it('puts notices at the top, and shows only the newest and what must not be missed', () => {
    const stack = rule('html[data-phone] .toast-stack');
    expect(stack).toMatch(/bottom:\s*auto/);
    expect(stack).toMatch(/top:\s*calc\(/);
    expect(rule("html[data-phone] .toast-stack > [data-ui='toast']:not(:last-child):not([data-notice-keep])")).toMatch(/display:\s*none/);
  });
});

describe('every dialog follows the rule', () => {
  it('Modal: the screen carries dialog-screen and the dialog is its only child', () => {
    render(<Modal isOpen onClose={() => {}}>body</Modal>);
    const dialog = document.querySelector('[data-ui="modal"]')!;
    expect(dialog.parentElement!.classList.contains('dialog-screen')).toBe(true);
    expect(dialog.parentElement!.children.length).toBe(1);
  });

  it('the notice stack carries toast-stack, newest notice last', () => {
    render(<ToastNotification />);
    act(() => { notify.success('first'); notify.success('second'); });
    const stack = document.querySelector('.toast-stack')!;
    expect(stack).not.toBeNull();
    expect(stack.lastElementChild!.textContent).toContain('second');
  });

  it('an error and a notice with a button are kept beside a newer one', () => {
    render(<ToastNotification />);
    act(() => {
      notify.error('failed');
      useNotificationStore.getState().addNotification({ type: 'info', message: 'ask', action: { label: 'Undo', run: () => {} } });
      notify.success('saved');
    });
    const kept = [...document.querySelectorAll('[data-ui="toast"]')].map((el) => el.hasAttribute('data-notice-keep'));
    expect(kept).toEqual([true, true, false]);
  });

  it('Settings scrolls its page, so its Close button is never cut', () => {
    const settings = readFileSync(join(SRC, 'components/dialogs/SettingsModal.tsx'), 'utf8');
    expect(settings).toMatch(/max-h-full flex flex-col/);
    expect(settings).toMatch(/h-\[60vh\] min-h-0 overflow-y-auto/);
  });

  /**
   * A full-screen box that centres its child is a dialog screen. These are not dialogs, or are another lane's:
   * - GlobalDragDropHandler: the "drop a file" hint, no buttons, gone when the drag ends.
   * - ExposeOverlay: the window overview of the desktop.
   * - EditInstrumentModal: its phone view is being rebuilt by the instrument editor lane (2026-12-29).
   */
  const NOT_A_DIALOG = ['ui/GlobalDragDropHandler.tsx', 'ui/ExposeOverlay.tsx', 'instruments/EditInstrumentModal.tsx'];

  it('no one-off "fixed inset-0" dialog is without dialog-screen', () => {
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) { if (name !== '__tests__' && name !== 'node_modules') walk(path); }
        else if (name.endsWith('.tsx') && !name.includes('.test.')) files.push(path);
      }
    };
    walk(SRC);
    const missing: string[] = [];
    for (const file of files) {
      if (NOT_A_DIALOG.some((known) => file.endsWith(known))) continue;
      readFileSync(file, 'utf8').split('\n').forEach((line, index) => {
        if (line.includes('fixed inset-0') && line.includes('items-center') && line.includes('justify-center') && !line.includes('dialog-screen')) {
          missing.push(`${file.slice(SRC.length + 1)}:${index + 1}`);
        }
      });
    }
    expect(missing).toEqual([]);
  });
});
