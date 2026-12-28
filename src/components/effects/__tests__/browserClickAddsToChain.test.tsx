/**
 * Clicking an effect in the Master FX browser adds it to the chain.
 *
 * It used to add a "preview" that a second click replaced and that only an
 * "Add to Chain" button kept - the owner found the button confusing and
 * unneeded (2026-09-29): "add them directly to the chain".
 */
import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import { render, fireEvent, cleanup, screen } from '@testing-library/react';
import { EffectsEditor } from '../EffectsEditor';
import { useAudioStore } from '@stores/useAudioStore';

afterEach(cleanup);
beforeEach(() => useAudioStore.getState().setMasterEffects([]));

function clickBrowserEffect(label: string): void {
  // The browser takes the editor's place while an effect is added (one effects view, 2026-12-28).
  fireEvent.click(screen.getByRole('button', { name: 'Add effect' }));
  // Each browser row carries its own Add button (0b8bbf312); the row itself is not clickable.
  const buttons = screen.getAllByTitle(`Add ${label}`);
  fireEvent.click(buttons[buttons.length - 1]);
}

describe('Master FX browser', () => {
  it('each click adds the effect to the chain, with no confirm step', () => {
    render(<EffectsEditor isOpen onClose={() => {}} />);
    clickBrowserEffect('Compressor');
    clickBrowserEffect('Reverb');
    const types = useAudioStore.getState().masterEffects.map((fx) => fx.type);
    expect(types).toEqual(['Compressor', 'Reverb']);
    expect(screen.queryByText('Add to Chain')).toBeNull();
  });
});
