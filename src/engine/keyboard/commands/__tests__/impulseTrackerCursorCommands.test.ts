/** Impulse Tracker Ctrl+C (centralise cursor) and Ctrl+H (row highlight): the key reaches a command that changes what the grid draws. */
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { useUIStore } from '@stores/useUIStore';
import { toggleCentraliseCursor, toggleCurrentRowHighlight } from '../misc';

const scheme = JSON.parse(readFileSync(resolve(process.cwd(), 'public/keyboard-schemes/impulse-tracker.json'), 'utf8')) as {
  platform: { pc: Record<string, string>; mac: Record<string, string> };
};
const handler = readFileSync(resolve(process.cwd(), 'src/hooks/useGlobalKeyboardHandler.ts'), 'utf8');

describe('Impulse Tracker cursor commands', () => {
  beforeEach(() => useUIStore.setState({ centraliseCursor: true, showCurrentRowHighlight: true }));

  it('Ctrl+C toggles centralise cursor', () => {
    expect(scheme.platform.pc['Ctrl+C']).toBe('toggle_centralise_cursor');
    expect(handler).toMatch(/'toggle_centralise_cursor',.*handler: toggleCentraliseCursor,/);
    toggleCentraliseCursor();
    expect(useUIStore.getState().centraliseCursor).toBe(false);
    toggleCentraliseCursor();
    expect(useUIStore.getState().centraliseCursor).toBe(true);
  });

  it('Ctrl+H toggles the current row highlight', () => {
    expect(scheme.platform.pc['Ctrl+H']).toBe('toggle_current_row_highlight');
    expect(handler).toMatch(/'toggle_current_row_highlight',.*handler: toggleCurrentRowHighlight,/);
    toggleCurrentRowHighlight();
    expect(useUIStore.getState().showCurrentRowHighlight).toBe(false);
  });
});
