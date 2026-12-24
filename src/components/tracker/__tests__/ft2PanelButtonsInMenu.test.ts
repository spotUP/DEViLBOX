/**
 * FT2-PANEL-BUTTONS (owner 2026-12-22): the panel's text buttons are drawn as buttons, and every panel button
 * is also an entry of the Menu, with the same label. MAIN-MENU-FIXED-BAR: the Menu itself is in the fixed top bar
 * (layout/MainMenu.tsx); the panel shows it only where the bar is hidden.
 * Owner 2026-12-22: the panel row is Play Song, Play Pattern, File, Share, Position; Load, Save, Save As and Export are
 * the File dropdown; Share, Send Changes Back, Copy Author Link and Collab the Share dropdown; Undo and Redo are in the Menu only; there is no second button row.
 * shortcut: read from the source, not a render (the toolbar needs every store and the audio engine); upgrade when the toolbar renders in a test.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const toolbar = readFileSync(resolve(import.meta.dirname, '..', 'FT2Toolbar', 'FT2Toolbar.tsx'), 'utf8');
const mainMenu = readFileSync(resolve(import.meta.dirname, '..', '..', 'layout', 'MainMenu.tsx'), 'utf8');
const between = (text: string, from: string, to: string): string => text.slice(text.indexOf(from), text.indexOf(to, text.indexOf(from)));
const panel = between(toolbar, 'const actionButtons = (', 'return (');
const menu = between(mainMenu, 'const items: MenuItemType[] = [', 'return (');
const file = between(mainMenu, 'export const fileMenuItems', 'export const waitingRepliesLabel');
const share = between(mainMenu, 'export const shareMenuItems', 'export const fileMenuItems');

/** Each <Button> of the panel: its attributes and its label. */
const buttons = [...panel.matchAll(/<Button\b([\s\S]*?)>([^<>]*)<\/Button>/g)].map(([, attrs, label]) => ({ attrs, label: label.trim() }));
/** The named handler a panel button runs on a plain click: `onClick={name}` or the last `else { name(); }` of a modifier-key handler. */
const handlerOf = (attrs: string): string | undefined =>
  /onClick=\{(\w+)\}/.exec(attrs)?.[1] ?? [...attrs.split('onContextMenu')[0].matchAll(/else \{ (\w+)\(\); \}/g)].pop()?.[1];

describe('FT2 panel buttons', () => {
  it('finds the panel buttons', () => {
    expect(buttons.map((b) => handlerOf(b.attrs))).toEqual(['handlePlaySong', 'handlePlayPattern', 'handleReviewReply']);
    // Undo and Redo left the panel; their handlers stay registered for the Menu and the keyboard.
    expect(toolbar).not.toMatch(/>(Undo|Redo|Load|Save)<\/Button>/);
  });

  it('draws none of them as bare text: no ghost button in the panel', () => {
    expect(panel).not.toContain('ghost');
    expect(panel).toMatch(/File <ChevronDown/);
    expect(panel).toMatch(/Share <ChevronDown/);
  });

  it('has one Menu: the list lives in the top bar, the panel shows it only where the bar is hidden', () => {
    expect(toolbar).not.toContain('hamburgerMenuItems');
    expect(toolbar).not.toMatch(/id: '(load|save|export|new|help)'/);
    expect(panel).toContain('{topBarHidden && !railShown && <MainMenu size="sm" />}');
    expect(mainMenu).toMatch(/<Menu size=\{14\} \/> Menu/);
  });

  it('has every panel button in the Menu, in panel order, before the first divider', () => {
    const top = menu.slice(0, menu.indexOf("type: 'divider'"));
    const order = ['play-song', 'play-pattern', 'fileMenuItems(isLoading)', 'shareMenuItems()', 'review-reply', "'undo'", "'redo'"].map((needle) => top.indexOf(needle));
    expect(order.every((at) => at >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it('runs the same action from the Menu as from the panel', () => {
    // Play: the handlers the toolbar registers (they outlive it). Load: the same App-level file browser. Save: saveSong.
    expect(menu).toMatch(/id: 'play-song',[^\n]*onClick: \(\) => playSong\?\.\(\)/);
    expect(menu).toMatch(/id: 'play-pattern',[^\n]*onClick: \(\) => playPattern\?\.\(\)/);
    expect(file).toMatch(/load: \(\) => void = \(\) => useUIStore\.getState\(\)\.setShowFileBrowser\(true\)/);
    expect(file).toMatch(/id: 'load',[^\n]*onClick: load/);
    expect(panel).toMatch(/items=\{\(\) => fileMenuItems\(isLoading, handleLoad\)\}/);
    expect(toolbar).toMatch(/const handleLoad = \(\) => setShowFileBrowser\(true\)/);
    expect(file).toMatch(/id: 'save',[^\n]*Ctrl\+S[^\n]*saveSong\(\)/);
    expect(file).toMatch(/id: 'save-as',[^\n]*saveAs\(\)/);
    expect(file).toMatch(/id: 'export',[^\n]*openModal\('export'\)/);
    expect(menu).toMatch(/id: 'undo',[^\n]*undoEdit\(\)/);
    expect(menu).toMatch(/id: 'redo',[^\n]*redoEdit\(\)/);
    expect(menu).toMatch(/id: 'review-reply',[^\n]*reviewNextReply\(\)/);
  });

  it('shows the same labels and disabled states', () => {
    expect(menu).toMatch(/id: 'play-song', label: isPlayingSong \? 'Stop Song' : 'Play Song'/);
    expect(file).toMatch(/id: 'load', label: 'Load',[^\n]*disabled: isLoading/);
    expect(menu).toMatch(/id: 'undo', label: 'Undo',[^\n]*!canUndo/);
    expect(menu).toMatch(/id: 'redo', label: 'Redo',[^\n]*!canRedo/);
    expect(menu).toMatch(/id: 'review-reply', label: waitingRepliesLabel\(newReplies\), disabled: inboxBusy/);
    expect(toolbar).toMatch(/const waitingLabel = waitingRepliesLabel\(newReplies\)/);
    expect(panel).toMatch(/disabled=\{inboxBusy\} onClick=\{handleReviewReply\}>\s*\{waitingLabel\}/);
  });

  it('feeds the File and Share dropdowns and the Menu from the same two lists', () => {
    expect(menu).toContain('...fileMenuItems(isLoading)');
    expect(menu).toContain('...shareMenuItems()');
    expect(file).not.toContain('shareMenuItems()');
    expect(panel).toContain('items={() => shareMenuItems()}');
    const ids = [...file.matchAll(/id: '([\w-]+)'/g)].map((m) => m[1]);
    expect(ids).toEqual(['load', 'save', 'save-as', 'export']);
    for (const id of ['load', 'save', 'save-as', 'export']) expect(mainMenu.split(`id: '${id}'`).length, id).toBe(2);
    expect([...share.matchAll(/id: '([\w-]+)'/g)].map((m) => m[1])).toEqual(['share', 'send-back', 'author-link', 'collab']);
    // Collab has one entry point: the bar has no button of its own.
    expect(readFileSync(resolve(import.meta.dirname, '..', '..', 'layout', 'NavBar.tsx'), 'utf8')).not.toMatch(/openModal\('collab'\)/);
    expect(mainMenu.split("id: 'send-back'").length).toBe(2);
    expect(toolbar).not.toContain("id: 'send-back'");
  });

  it('never puts a panel button behind More in the calmer Modern Dark layout', () => {
    expect(panel).not.toContain('more.wrap');
  });

  it('has one row: Play Song, Play Pattern, File, Share, then Position; Transport group first, File group second', () => {
    const at = (needle: string): number => panel.indexOf(needle);
    const order = ['label="Transport" flat hideLabel', 'data-transport="play-song"', 'data-transport="play-pattern"', 'label="File" flat hideLabel', 'File <ChevronDown', 'Share <ChevronDown', 'handleReviewReply'].map(at);
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    const view = toolbar.slice(toolbar.indexOf('return (', toolbar.indexOf('const actionButtons = (')));
    // Shown twice (fullscreen compact row, normal row), each time before the position field, hidden while the dub deck is open.
    const uses = [...view.matchAll(/\{stripCollapsed && actionButtons\}/g)].map((m) => m.index);
    expect(uses).toHaveLength(2);
    expect(view.split('{actionButtons}').length).toBe(1);
    expect(uses[0]).toBeLessThan(view.indexOf('label="Pos"'));
    expect(view.indexOf('label="Pos"')).toBeLessThan(uses[1]);
    expect(uses[1]).toBeLessThan(view.indexOf('label="Position"'));
    expect(view).toContain('<PlatformLogos rows={1} />');
  });
});
