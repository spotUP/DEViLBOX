/**
 * The effects view on a phone is a list (owner 2026-12-29: "master effects page is not useable on phone", then of
 * the two layouts drawn "A:list is my pick"): a row per effect with its switch, Add and Reorder at the thumb, one
 * effect at a time on its own page, and the rest in sheets.
 */
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, fireEvent, cleanup, screen, within } from '@testing-library/react';

vi.mock('@/hooks/useChannelIsolation', () => ({
  useChannelIsolation: () => ({ usable: true, reason: null, fader: true }), useFaderReachesSamples: () => true,
}));

import { EffectsEditor } from '../EffectsEditor';
import { Modal } from '@components/ui/Modal';
import { BottomSheet } from '@components/ui/BottomSheet';
import { useAudioStore } from '@stores/useAudioStore';
import type { EffectConfig } from '@typedefs/instrument';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const fx = (type: string, extra: Partial<EffectConfig> = {}): EffectConfig =>
  ({ id: `seed-${type}`, category: 'tonejs', type, enabled: true, wet: 100, parameters: {}, ...extra }) as EffectConfig;
const chain = () => useAudioStore.getState().masterEffects;
const types = () => chain().map((e) => e.type);

let width = 0;
beforeEach(() => {
  width = window.innerWidth;
  window.innerWidth = 390;
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('pointer: coarse'), media: query,
    addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {},
  }));
  useAudioStore.getState().setMasterEffects([fx('Compressor'), fx('Reverb', { wet: 35 }), fx('Chorus', { enabled: false })]);
});
afterEach(() => {
  cleanup();
  window.innerWidth = width;
  vi.unstubAllGlobals();
});

const rows = () => within(screen.getByTestId('fx-chain-scroll')).getAllByRole('listitem');

describe('effects on a phone: the chain is a list', () => {
  it('has one row per effect, in order, with its mix and its own switch', () => {
    render(<EffectsEditor isOpen onClose={() => {}} />);
    expect(rows()).toHaveLength(3);
    expect(rows()[1].textContent).toContain('Reverb');
    expect(rows()[1].textContent).toContain('35%');
    fireEvent.click(within(rows()[2]).getByRole('button', { name: 'Chorus on' }));
    expect(chain()[2].enabled).toBe(true);
    // the switch does not open the effect
    expect(screen.queryByTestId('fx-phone-effect-name')).toBeNull();
  });

  it('a tap on a row opens that effect on its own page, with the name once and a way back', () => {
    render(<EffectsEditor isOpen onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Open Reverb' }));
    expect(screen.getByTestId('fx-phone-effect-name').textContent).toBe('Reverb');
    expect(screen.queryByTestId('fx-chain-scroll')).toBeNull();
    // the page's top row has the mix; the editor below does not draw a second mix knob
    expect(screen.getAllByText('Mix')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'The effect after' }));
    expect(screen.getByTestId('fx-phone-effect-name').textContent).toBe('Chorus');
    fireEvent.click(screen.getByRole('button', { name: 'Back to the chain' }));
    expect(rows()).toHaveLength(3);
  });

  it('Reorder turns the rows into move and remove, and Done turns them back', () => {
    render(<EffectsEditor isOpen onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Reorder' }));
    expect(screen.queryByRole('button', { name: 'Open Reverb' })).toBeNull();
    expect((screen.getByRole('button', { name: 'Move Compressor up' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Move Compressor down' }));
    expect(types()).toEqual(['Reverb', 'Compressor', 'Chorus']);
    fireEvent.click(screen.getByRole('button', { name: 'Remove Chorus' }));
    expect(types()).toEqual(['Reverb', 'Compressor']);
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.getByRole('button', { name: 'Open Reverb' })).toBeTruthy();
  });

  it('the effect page removes its effect from the More sheet and goes back to the chain', () => {
    render(<EffectsEditor isOpen onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Open Reverb' }));
    fireEvent.click(screen.getByRole('button', { name: /^More: remove/ }));
    fireEvent.click(within(screen.getByTestId('fx-phone-effect-more')).getByRole('button', { name: /Remove from the chain/ }));
    expect(types()).toEqual(['Compressor', 'Chorus']);
    expect(rows()).toHaveLength(2);
  });

  it('the add page lists effects as whole rows under their category, and a tap adds', () => {
    render(<EffectsEditor isOpen onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add effect' }));
    fireEvent.change(screen.getByLabelText('Search effects'), { target: { value: 'compressor' } });
    fireEvent.click(screen.getAllByTitle('Add Compressor')[0]);
    expect(types()).toEqual(['Compressor', 'Reverb', 'Chorus', 'Compressor']);
  });
});

describe('a sheet over a dialog takes Escape', () => {
  it('Escape closes the sheet and leaves the dialog open', () => {
    const closeDialog = vi.fn();
    const closeSheet = vi.fn();
    // The sheet opens later than the dialog, as in the app: it then follows the dialog in the document.
    const view = (sheet: boolean) => (
      <Modal isOpen onClose={closeDialog}>
        <button>Inside</button>
        <BottomSheet isOpen={sheet} onClose={closeSheet} title="Presets"><button>Row</button></BottomSheet>
      </Modal>
    );
    const { rerender } = render(view(false));
    rerender(view(true));
    fireEvent.keyDown(screen.getByText('Row'), { key: 'Escape' });
    expect(closeSheet).toHaveBeenCalledTimes(1);
    expect(closeDialog).not.toHaveBeenCalled();
  });

  it('without a sheet, Escape closes the dialog as before', () => {
    const closeDialog = vi.fn();
    render(<Modal isOpen onClose={closeDialog}><button>Inside</button></Modal>);
    fireEvent.keyDown(screen.getByText('Inside'), { key: 'Escape' });
    expect(closeDialog).toHaveBeenCalledTimes(1);
  });
});
