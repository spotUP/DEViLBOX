/**
 * Phone held sideways (390 px high), 30 December 2026: the "Skip" of the ROM dialog lay under the lower edge and the
 * dialog could not be scrolled, so the dialog could not be left. A Modal is a column capped to the screen with
 * `overflow-hidden`; a body that neither shrinks nor scrolls pushes the footer out. One rule in src/index.css: on a
 * phone, what stands between the header and the footer of a Modal shrinks and scrolls.
 * happy-dom has no layout, so the rule is matched against a real Modal.
 */
import { cleanup, render } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { Modal } from '../Modal';
import { ModalFooter } from '../ModalFooter';
import { ModalHeader } from '../ModalHeader';

afterEach(() => { cleanup(); document.documentElement.removeAttribute('data-phone'); });

const css = readFileSync(join(__dirname, '..', '..', '..', 'index.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
  .filter(([, selector, body]) => selector.includes("[data-ui='modal']") && /min-height:\s*0\s*;/.test(body) && /overflow-y:\s*auto\s*;/.test(body))
  .map((m) => m[1].trim());
// happy-dom does not match `:where(a b) > :where(:not(x, y))`, so the selector is held as text and asked in its parts.
const RULE = ":where(html[data-phone] [data-ui='modal']) > :where(:not([data-ui='modal-header'], [data-ui='modal-footer']))";
const hit = (el: Element) => rules.includes(RULE)
  && !!el.parentElement?.matches("html[data-phone] [data-ui='modal']")
  && !el.matches("[data-ui='modal-header']") && !el.matches("[data-ui='modal-footer']");

const dialog = () => {
  render(
    <Modal isOpen onClose={() => {}} size="md">
      <ModalHeader title="ROM Required" />
      <div data-testid="body">a body taller than the screen</div>
      <ModalFooter><button>Skip</button></ModalFooter>
    </Modal>,
  );
  const q = (s: string) => document.querySelector(s)!;
  return { body: q('[data-testid="body"]'), header: q('[data-ui="modal-header"]'), footer: q('[data-ui="modal-footer"]'), modal: q('[data-ui="modal"]') };
};

describe('a dialog taller than the phone', () => {
  it('lets its body shrink and scroll, and keeps header and footer whole', () => {
    document.documentElement.setAttribute('data-phone', '');
    const d = dialog();
    expect(rules.length).toBeGreaterThan(0);
    expect(d.body.parentElement).toBe(d.modal);
    expect(hit(d.body)).toBe(true);
    expect(hit(d.header)).toBe(false);
    expect(hit(d.footer)).toBe(false);
    expect(d.footer.className).toContain('shrink-0');
  });

  it('changes nothing off a phone', () => {
    expect(hit(dialog().body)).toBe(false);
  });

  it('stays below every class, so a body with an overflow of its own keeps it', () => {
    for (const selector of rules) expect(selector.replace(/:where\([^()]*(?:\([^()]*\)[^()]*)*\)/g, '').replace(/[\s>]/g, '')).toBe('');
  });
});
