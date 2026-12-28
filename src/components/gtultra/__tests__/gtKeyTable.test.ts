/**
 * GT Ultra key names follow the effective key scheme: the "?" sheet (gtKeyTable) and the tutorial text
 * (tutorialKeys) match the keys originalFormatKeys.ts acts on in original GoatTracker mode, and the global
 * scheme's keys when the user switched GT Ultra to it.
 */
import { describe, it, expect, vi } from 'vitest';

vi.mock('@/engine/keyboard/commands/transport', () => ({ playSong: vi.fn(), playPattern: vi.fn(), stopPlayback: vi.fn() }));
vi.mock('@/engine/keyboard/commands/playFromCursor', () => ({ playFromCursor: vi.fn() }));
vi.mock('@/engine/keyboard/commands/file', () => ({ saveSong: vi.fn() }));
vi.mock('@/engine/keyboard/commands/channel', () => ({ soloChannel: vi.fn(), unmuteAll: vi.fn() }));
vi.mock('@/components/gtultra/GTBlockOperations', () => ({
  gtCopy: vi.fn(), gtPaste: vi.fn(), gtDelete: vi.fn(), gtTranspose: vi.fn(), gtInsertRow: vi.fn(), gtDeleteRow: vi.fn(),
}));
vi.mock('@hooks/useEffectiveKeyScheme', () => ({ getEffectiveKeyScheme: () => 'goattracker' }));

import { handleOriginalFormatKey } from '@/components/tracker/originalFormatKeys';
import { GT_KEY_GROUPS, GT_ORIGINAL_BINDINGS, gtKeyGroups } from '../gtKeyTable';
import { resolveKeyPlaceholders } from '@/engine/tour/tutorialKeys';
import { GT_ULTRA_TUTORIAL } from '@/engine/tour/tutorials/gtUltraTutorial';
import goattracker from '../../../../public/keyboard-schemes/goattracker.json';
import fasttracker2 from '../../../../public/keyboard-schemes/fasttracker2.json';

const NAMED: Record<string, string> = { Space: ' ' };

/** A sheet key token ("Shift+F2", "Ctrl+C", "Space") as a keydown; null for prose ("Arrow keys", "Z to M"). */
function event(token: string): KeyboardEvent | null {
  const parts = token.split('+');
  const k = parts.pop()!;
  if (parts.some((m) => m !== 'Shift' && m !== 'Ctrl')) return null;
  const shiftKey = parts.includes('Shift');
  const ctrlKey = parts.includes('Ctrl');
  if (/^[A-Z]$/.test(k)) return new KeyboardEvent('keydown', { key: shiftKey ? k : k.toLowerCase(), code: `Key${k}`, shiftKey, ctrlKey });
  if (NAMED[k] || /^(F\d+|Insert|Delete|Backspace|Escape)$/.test(k)) return new KeyboardEvent('keydown', { key: NAMED[k] ?? k, shiftKey, ctrlKey });
  return null;
}

const claimed = (token: string): boolean | null => {
  const e = event(token);
  return e ? handleOriginalFormatKey(e, null, true) : null;
};

describe('GT Ultra "?" key sheet', () => {
  it('lists exactly the keys the original GoatTracker map claims', () => {
    for (const b of GT_ORIGINAL_BINDINGS) expect(claimed(b.keys), b.keys).toBe(true);
    expect(GT_ORIGINAL_BINDINGS.map((b) => b.keys)).toEqual(
      Object.entries(goattracker.platform.pc).filter(([, cmd]) => cmd !== 'focus_channel_lanes').map(([keys]) => keys));
  });

  it('lists the DEViLBOX key for one channel with its lanes once, outside the original keys', () => {
    expect(goattracker.platform.pc['Ctrl+Shift+U']).toBe('focus_channel_lanes');
    expect(gtKeyGroups('goattracker').slice(1).flatMap((g) => g.bindings).filter((b) => b.keys === 'Ctrl+Shift+U')).toHaveLength(1);
  });

  it('marks a handler binding original exactly when the original map claims one of its keys', () => {
    for (const g of GT_KEY_GROUPS) {
      for (const b of g.bindings) {
        const verdicts = b.keys.split(' / ').map(claimed).filter((v): v is boolean => v !== null);
        if (verdicts.length === 0) continue;
        expect(verdicts.some(Boolean), b.keys).toBe(b.original === true);
      }
    }
  });

  it('shows the original keys in original mode and the handler keys on the global scheme', () => {
    const original = gtKeyGroups('goattracker');
    expect(original[0].bindings).toBe(GT_ORIGINAL_BINDINGS);
    expect(original.flatMap((g) => g.bindings).some((b) => b.keys === 'F3')).toBe(true);
    expect(original.flatMap((g) => g.bindings).some((b) => b.original)).toBe(false);
    expect(gtKeyGroups('fasttracker2')).toBe(GT_KEY_GROUPS);
  });
});

describe('GT Ultra tutorial key names', () => {
  const step = (id: string) => GT_ULTRA_TUTORIAL.chapters.flatMap((c) => c.steps).find((s) => s.id === id)!;

  it('names the original GoatTracker 2 keys in original mode', () => {
    const b = goattracker.platform.pc;
    expect(resolveKeyPlaceholders(step('gt-1-play').narration, b)).toBe(
      'Press F1 to play from the start of the song, or F2 from the current order position. Record switches on and off with Space.');
    expect(resolveKeyPlaceholders(step('gt-1-stop').narration, b)).toMatch(/^Press F4 to stop\./);
    expect(resolveKeyPlaceholders(step('gt-1-record').narration, b)).toContain('Press Space, or use the Record button');
  });

  it('names the global scheme keys when the user switched to it', () => {
    const b = fasttracker2.platform.pc;
    expect(resolveKeyPlaceholders(step('gt-1-play').narration, b)).toMatch(/^Press Space to play from the start/);
    expect(resolveKeyPlaceholders(step('gt-1-stop').narration, b)).toMatch(/^Press Escape to stop\./);
  });

  it('falls back to the toolbar button while the bindings load', () => {
    expect(resolveKeyPlaceholders(step('gt-1-stop').narration, null)).toMatch(/^Press the Stop button to stop\./);
  });

  it('leaves no fixed play, stop or record key names in the first chapter', () => {
    for (const id of ['gt-1-record', 'gt-1-play', 'gt-1-stop']) {
      expect(step(id).narration, id).not.toMatch(/\b(F1|F2|F3|F4|Escape|Space)\b/);
    }
  });
});
