/** On a phone the menu fills the width, so a submenu opens below its parent item. */
import { describe, it, expect, afterEach } from 'vitest';
import { render, fireEvent, cleanup, screen } from '@testing-library/react';
import { ContextMenu } from '../ContextMenu';

const originalWidth = window.innerWidth;
afterEach(() => {
  cleanup();
  window.innerWidth = originalWidth;
});

function openSubmenu(width: number): HTMLElement {
  window.innerWidth = width;
  render(
    <ContextMenu
      items={[{ id: 'more', label: 'More', submenu: [{ id: 'child', label: 'Child', onClick: () => {} }] }]}
      position={{ x: 10, y: 10 }}
      onClose={() => {}}
    />,
  );
  const parent = screen.getByText('More').closest('[role="menuitem"]') as HTMLElement;
  parent.getBoundingClientRect = () => new DOMRect(10, 100, width - 20, 30);
  fireEvent.mouseEnter(parent);
  return screen.getByText('Child').closest('[role="menu"]') as HTMLElement;
}

describe('ContextMenu on a phone', () => {
  it('opens the submenu below the parent item', () => {
    const menu = openSubmenu(375);
    expect(menu.style.left).toBe('10px');
    expect(menu.style.top).toBe('130px');
  });

  it('still opens the submenu beside the parent item on a wide screen', () => {
    expect(openSubmenu(1200).style.top).toBe('96px');
  });
});
