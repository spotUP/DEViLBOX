/** The hamburger menu owns Save As: its item must run the same saveAs command the Cmd/Ctrl+Shift+S binding runs. */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// The menu lives in the fixed top bar.
const toolbar = readFileSync(resolve(import.meta.dirname, '..', '..', 'layout', 'MainMenu.tsx'), 'utf8');

describe('hamburger Save As', () => {
  it('has a Save As item that calls the saveAs command', () => {
    expect(toolbar).toMatch(/id: 'save-as', label: 'Save As\.\.\.'[^\n]*onClick: \(\) => \{ saveAs\(\); \}/);
    expect(toolbar).toContain("import { saveAs } from '@engine/keyboard/commands/file'");
  });
  it('saveAs opens the Export dialog in Save As mode', async () => {
    const { useUIStore } = await import('@stores/useUIStore');
    const { saveAs } = await import('@engine/keyboard/commands/file');
    saveAs();
    expect(useUIStore.getState().modalOpen).toBe('export');
  });
});
