/**
 * Owner 2026-12-23: the DB303 tab words are mixed case in the Silver themes only (LFO and FX are abbreviations and
 * stay). Every other theme keeps the capitals.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup } from '@testing-library/react';

vi.mock('@engine/ToneEngine', () => {
  const engine = { instruments: new Map(), getInstrumentAnalyser: () => null, rebuildInstrumentEffects: () => Promise.resolve() };
  return { getToneEngine: () => engine, ToneEngine: { getInstance: () => engine } };
});

import { useThemeStore } from '@stores/useThemeStore';
import { DEFAULT_TB303 } from '@typedefs/instrument';
import { SILVER_THEME_ID } from '@components/mobile-mock/mobileMockFlag';
import { TB303Controls } from '../TB303Controls';

const before = useThemeStore.getState().currentThemeId;
const tabWords = () => [...render(<TB303Controls config={{ ...DEFAULT_TB303 }} onChange={() => {}} showFilterCurve={false} showHeader={false} isJC303 />)
  .container.querySelectorAll('[role="tab"]')].map((tab) => (tab.textContent ?? '').trim());

afterEach(() => { cleanup(); useThemeStore.setState({ currentThemeId: before }); });

describe('DB303 tab words', () => {
  it('are mixed case in a Silver theme', () => {
    useThemeStore.setState({ currentThemeId: `${SILVER_THEME_ID}day` });
    expect(tabWords()).toEqual(['Osc', 'Mojo', 'LFO', 'Devilfish', 'FX']);
  });

  it('stay capitals in every other theme', () => {
    expect(before.startsWith(SILVER_THEME_ID)).toBe(false);
    expect(tabWords()).toEqual(['OSC', 'MOJO', 'LFO', 'DEVILFISH', 'FX']);
  });
});
