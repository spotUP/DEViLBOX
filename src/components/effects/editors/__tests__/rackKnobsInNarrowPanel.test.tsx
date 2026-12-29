/**
 * The BBE 362 and the Alesis 3630 are 19 inch units: in the narrow side panel their drawn front was a strip with controls of a
 * few pixels. Owner 2026-12-29, pick "A: knobs": there the editor opens on the knobs, and the drawn front is one press away.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { EffectConfig } from '@typedefs/instrument';

vi.mock('../../hardware/LemusEffectPanel', () => ({ Bbe362Panel: () => <div data-testid="front" />, A3630Panel: () => <div data-testid="front" /> }));
vi.mock('../LemusScope', () => ({ LemusScope: () => null }));

import { Bbe362Editor } from '../Bbe362Editor';
import { A3630Editor } from '../A3630Editor';
import { EffectPageBareContext } from '../../effectPageChrome';

let width = 0;
const spy = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => width);
afterEach(() => { cleanup(); spy.mockClear(); });

const units = [['LemusBbe362', Bbe362Editor], ['LemusA3630', A3630Editor]] as const;
const open = (at: number, [type, Editor]: (typeof units)[number], bare = false) => {
  width = at;
  const effect = { id: 'fx', category: 'wasm', type, enabled: true, wet: 100, parameters: {} } as unknown as EffectConfig;
  render(<EffectPageBareContext.Provider value={bare}><Editor effect={effect} onUpdateParameter={() => {}} onUpdateWet={() => {}} /></EffectPageBareContext.Provider>);
};

describe.each(units)('%s', (...unit) => {
  it('opens on the knobs in a narrow panel, and on the front where it has room', () => {
    open(235, unit);
    expect(screen.queryByTestId('front')).toBeNull();
    cleanup();
    open(700, unit);
    expect(screen.getByTestId('front')).toBeTruthy();
  });

  it('keeps what the user chose', () => {
    open(235, unit);
    fireEvent.click(screen.getByText('Show Faceplate'));
    expect(screen.getByTestId('front')).toBeTruthy();
    fireEvent.click(screen.getByText('Show Knobs'));
    expect(screen.queryByTestId('front')).toBeNull();
  });

  it("opens on the front on the phone's effect page, which scrolls it", () => {
    open(366, unit, true);
    expect(screen.getByTestId('front')).toBeTruthy();
  });
});
