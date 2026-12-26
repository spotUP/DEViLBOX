/**
 * A dropdown builds its items when it opens, not on every render.
 *
 * Every channel header carries a ChannelContextMenu whose item tree is a few
 * hundred entries. Built on each render, the seven menus of a playing song took
 * about a quarter of the main thread (2026-09-28 trace), all for menus that
 * were closed.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, fireEvent, cleanup } from '@testing-library/react';
import { DropdownButton } from '../ContextMenu';

afterEach(cleanup);

describe('DropdownButton with an item builder', () => {
  it('calls the builder only once the menu is opened', () => {
    const build = vi.fn(() => [{ id: 'a', label: 'Alpha', onClick: () => {} }]);
    const { getByRole, rerender, getByText } = render(<DropdownButton items={build}>open</DropdownButton>);
    rerender(<DropdownButton items={build}>open</DropdownButton>);
    rerender(<DropdownButton items={build}>open</DropdownButton>);
    expect(build).not.toHaveBeenCalled();

    fireEvent.click(getByRole('button'));
    expect(build).toHaveBeenCalled();
    expect(getByText('Alpha')).toBeTruthy();
  });
});

describe('DropdownButton trigger and the looks', () => {
  // Every look styles [data-ui="button"]; a name there left Menu, Learn, File and Share flat (2026-12-26).
  it('a named trigger is a button to the looks and keeps its name in data-menu', () => {
    const { getByRole } = render(<DropdownButton items={[]} dataUi="main-menu">Menu</DropdownButton>);
    expect(getByRole('button').getAttribute('data-ui')).toBe('button');
    expect(getByRole('button').getAttribute('data-menu')).toBe('main-menu');
  });
  it('a select trigger stays a select', () => {
    const { getByRole } = render(<DropdownButton items={[]} dataUi="select">x</DropdownButton>);
    expect(getByRole('button').getAttribute('data-ui')).toBe('select');
    expect(getByRole('button').hasAttribute('data-menu')).toBe(false);
  });
});
