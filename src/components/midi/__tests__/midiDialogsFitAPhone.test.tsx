/**
 * Owner 2026-12-29, phone tour: MIDI Controller Setup was 800 px wide whatever the screen, so
 * its left half and its title were off a phone; the Controller Mapper's "Done" was off the right
 * edge, because a dialog footer did not wrap.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ModalFooter } from '@components/ui/ModalFooter';

afterEach(cleanup);

describe('MIDI dialogs on a phone', () => {
  const setup = readFileSync(join(__dirname, '..', 'MIDILearnModal.tsx'), 'utf8');

  it('MIDI Controller Setup is as wide as the screen allows, 800 px at most', () => {
    expect(setup).not.toMatch(/[\s"'`]w-\[800px\]/);
    expect(setup).toContain('w-full max-w-[800px]');
  });

  it('its tab row scrolls sideways and no tab is squeezed', () => {
    const row = setup.slice(setup.indexOf('data-midi-setup-tabs'), setup.indexOf('data-midi-setup-tabs') + 200);
    expect(row).toContain('overflow-x-auto');
    expect(setup).toMatch(/shrink-0 whitespace-nowrap flex items-center gap-2 px-4/);
  });

  it('a dialog footer wraps its buttons', () => {
    render(<ModalFooter align="between"><button>MIDI Learn</button><button>Done</button></ModalFooter>);
    expect(document.querySelector('[data-ui="modal-footer"]')!.className).toContain('flex-wrap');
  });
});
