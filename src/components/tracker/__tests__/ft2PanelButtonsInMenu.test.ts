/**
 * FT2-PANEL-BUTTONS (owner 2026-12-22): the panel's text buttons are drawn as buttons, and every panel button
 * is also an entry of the hamburger menu with the same label and the same handler.
 * shortcut: read from the source, not a render (the toolbar needs every store and the audio engine); upgrade when the toolbar renders in a test.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const toolbar = readFileSync(resolve(import.meta.dirname, '..', 'FT2Toolbar', 'FT2Toolbar.tsx'), 'utf8');
const between = (from: string, to: string): string => toolbar.slice(toolbar.indexOf(from), toolbar.indexOf(to, toolbar.indexOf(from)));
const panel = between('const actionButtons = (', 'return (');
const menu = between('const hamburgerMenuItems', 'const actionButtons = (');
const share = between('const shareMenuItems', 'const hamburgerMenuItems');

/** Each <Button> of the panel: its attributes and its label. */
const buttons = [...panel.matchAll(/<Button\b([\s\S]*?)>([^<>]*)<\/Button>/g)].map(([, attrs, label]) => ({ attrs, label: label.trim() }));
/** The named handler a panel button runs on a plain click: `onClick={name}` or the last `else { name(); }` of a modifier-key handler. */
const handlerOf = (attrs: string): string | undefined =>
  /onClick=\{(\w+)\}/.exec(attrs)?.[1] ?? [...attrs.split('onContextMenu')[0].matchAll(/else \{ (\w+)\(\); \}/g)].pop()?.[1];
const menuHandler = (id: string): string | undefined => new RegExp(`id: '${id}',[^\\n]*onClick: (\\w+) \\}`).exec(menu)?.[1];

describe('FT2 panel buttons', () => {
  it('finds the panel buttons', () => {
    expect(buttons.map((b) => handlerOf(b.attrs))).toEqual(['handlePlaySong', 'handlePlayPattern', 'handleLoad', 'handleSave', 'handleReviewReply', 'handleUndo', 'handleRedo']);
  });

  it('draws none of them as bare text: no ghost button in the panel', () => {
    expect(panel).not.toContain('ghost');
    expect(panel).toMatch(/<Menu size=\{14\} \/> Menu/);
    expect(panel).toMatch(/Share <ChevronDown/);
  });

  it('has every panel button in the hamburger menu with the same handler', () => {
    const ids = ['play-song', 'play-pattern', 'load', 'save', 'review-reply', 'undo', 'redo'];
    buttons.forEach((button, index) => expect(menuHandler(ids[index]), ids[index]).toBe(handlerOf(button.attrs)));
    // In panel order, before the first divider.
    const top = menu.slice(0, menu.indexOf("type: 'divider'"));
    const order = ['play-song', 'play-pattern', "'load'", "'save'", 'shareMenuItems()', 'review-reply', "'undo'", "'redo'"].map((needle) => top.indexOf(needle));
    expect(order.every((at) => at >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it('shows the same labels and disabled states', () => {
    expect(menu).toMatch(/id: 'play-song', label: isPlayingSong \? 'Stop Song' : 'Play Song'/);
    expect(menu).toMatch(/id: 'load', label: 'Load',[^\n]*disabled: isLoading/);
    expect(panel).toMatch(/onClick=\{handleLoad\} disabled=\{isLoading\}/);
    expect(menu).toMatch(/id: 'undo', label: 'Undo',[^\n]*disabled: !canUndo\(\)/);
    expect(menu).toMatch(/id: 'redo', label: 'Redo',[^\n]*disabled: !canRedo\(\)/);
    expect(menu).toMatch(/id: 'review-reply', label: waitingLabel, disabled: inboxBusy/);
    expect(panel).toMatch(/disabled=\{inboxBusy\} onClick=\{handleReviewReply\}>\s*\{waitingLabel\}/);
  });

  it('feeds the Share dropdown and the menu from one list', () => {
    expect(panel).toMatch(/items=\{shareMenuItems\}/);
    expect(menu).toContain('...shareMenuItems()');
    for (const id of ['share', 'send-back', 'author-link']) expect(share.split(`id: '${id}'`).length).toBe(2);
    expect(toolbar.split("id: 'send-back'").length).toBe(2);
  });
});
