/** The plain editor of the lemus SH-101 and TB-303: every control is there, and what needs the CPU ROM is marked, never in the way. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';

const store = vi.hoisted(() => ({ has: false }));
vi.mock('@engine/mame/MAMEROMStore', () => ({ hasROM: async () => store.has, loadROM: async () => null, saveROM: async () => {} }));

import { LEMUS_MACHINES, lemusValues, type LemusConfig, type LemusMachine } from '@engine/lemus/lemusMachines';
import { useRomDialogStore } from '@/stores/useRomDialogStore';
import { LemusMachineControls } from '../LemusMachineControls';

afterEach(() => { cleanup(); store.has = false; useRomDialogStore.getState().dismissRomDialog(); });

describe.each(['LemusSH101', 'LemusTB303'] as const)('%s', (type) => {
  const machine: LemusMachine = LEMUS_MACHINES[type];

  it('shows every control, marks what needs the ROM, and offers to load it', async () => {
    const { container, getByText, getByRole } = render(<LemusMachineControls synthType={type} config={{}} onChange={() => {}} instrumentId={7} />);
    const shown = container.textContent ?? '';
    for (const p of machine.params) expect(shown, p.key).toContain(p.name);
    for (const p of machine.params) if (p.needsRom && !p.button) expect(shown, p.key).toContain(`${p.name} (needs ROM)`);
    for (const p of machine.params) if (p.button) expect((getByRole('button', { name: `${p.name} (needs ROM)` }) as HTMLButtonElement).disabled).toBe(true);
    getByText(machine.rom!.missing);
    expect(useRomDialogStore.getState().pendingRomRequest, 'no dialog by itself').toBeNull();
    fireEvent.click(getByText('Load CPU ROM'));
    expect(useRomDialogStore.getState().pendingRomRequest).toMatchObject({ instrumentId: 7, synthType: type, optional: true });
  });

  it('with the ROM: no marks, and a panel button is down while it is held, or after a right-click', async () => {
    store.has = true;
    const seen: LemusConfig[] = [];
    const { container, getByRole, rerender } = render(<LemusMachineControls synthType={type} config={{}} onChange={(c) => seen.push(c)} />);
    await waitFor(() => expect(container.querySelector('[data-lemus-rom]')).toBeNull());
    expect(container.textContent).not.toContain('needs ROM');
    const index = machine.params.findIndex((p) => p.button), button = getByRole('button', { name: machine.params[index].name });
    fireEvent.pointerDown(button, { button: 0 });
    fireEvent.pointerUp(button, { button: 0 });
    expect(seen.map((c) => c.params[index])).toEqual([1, 0]);
    fireEvent.contextMenu(button);
    expect(seen.at(-1)!.params[index]).toBe(1);
    rerender(<LemusMachineControls synthType={type} config={seen.at(-1)!} onChange={(c) => seen.push(c)} />);
    expect(button.getAttribute('aria-pressed')).toBe('true');
    fireEvent.contextMenu(button);
    expect(seen.at(-1)!.params[index]).toBe(0);
  });

  it('has a default for every row', () => {
    expect(lemusValues(machine)).toEqual(machine.params.map((p) => p.def));
  });
});
