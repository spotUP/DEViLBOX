/**
 * TB303-MODELS-AND-CASES, step 1. Owner 2026-12-26: "the devilfish panel is always visible in the 303 ui it should
 * only be visible when devilfish mode is active". The Model select in the panel header is the one switch: the Devil
 * Fish plate, the mode keys and the pages show the controls the chosen model has (engine/db303/tb303Models.ts) and
 * no others, on the drawn unit, the Silver themes' panel and the phone panel. A hidden control keeps its value:
 * the panel writes the model and nothing else.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/react';

vi.mock('@engine/ToneEngine', () => {
  const engine = { instruments: new Map(), getInstrumentAnalyser: () => null, rebuildInstrumentEffects: () => Promise.resolve() };
  return { getToneEngine: () => engine, ToneEngine: { getInstance: () => engine } };
});

import { DEFAULT_TB303 } from '@typedefs/instrument';
import type { TB303Config } from '@typedefs/instrument';
import type { TB303Model } from '@typedefs/instrument/tonejs';
import { BUZZ3O3_PARAMS } from '@engine/buzzmachines/buzz3o3Params';
import { JC303StyledKnobPanel } from '../../controls/JC303StyledKnobPanel';
import { DB303PhonePanel } from '../../controls/DB303PhonePanel';
import { TB303DevilFishPanel } from '../TB303DevilFishPanel';
import type { DB303PanelProps } from '../../controls/useDB303Panel';

const MODELS: TB303Model[] = ['original', 'devilFish', 'moddedOut', 'everything'];
const stored = (model?: TB303Model): TB303Config => ({
  ...DEFAULT_TB303, model,
  devilFish: { ...DEFAULT_TB303.devilFish, filterFmDepth: 0.7, enabled: false } as TB303Config['devilFish'],
});
const open = (Panel: React.ComponentType<DB303PanelProps>, config: TB303Config, props: Partial<DB303PanelProps> = {}) => {
  const writes: Array<Partial<TB303Config>> = [];
  const view = render(<Panel config={config} onChange={(u) => writes.push(u)} {...props} />);
  const params = () => [...view.container.querySelectorAll('[data-param]')].map((el) => el.getAttribute('data-param'));
  return { ...view, writes, params, plate: () => view.container.querySelector('[data-section="devilfish-plate"]'), tabs: () => view.queryAllByRole('tab').map((t) => (t.textContent ?? '').trim()) };
};

afterEach(cleanup);

describe('TB-303 model switch', () => {
  it('draws the Devil Fish plate only on a model with Devil Fish controls', () => {
    expect(open(TB303DevilFishPanel, stored('original')).plate(), 'Original').toBeNull();
    cleanup();
    for (const model of MODELS.slice(1)) {
      expect(open(TB303DevilFishPanel, stored(model)).plate(), model).not.toBeNull();
      cleanup();
    }
  });

  it('shows every control and all five mode keys for a song with no stored model, also with the old Devil Fish switch off', () => {
    const none = open(TB303DevilFishPanel, stored(undefined));
    expect(none.plate()).not.toBeNull();
    expect(none.tabs()).toHaveLength(5);
    expect(none.params()).toContain('filterFmDepth');
    expect(none.params()).toContain('subOscGain');
    expect(none.container.querySelector('[aria-label="Devil Fish On"]'), 'one switch: the Model select').toBeNull();
  });

  it('gives a page a mode key only when the model has a control on it', () => {
    for (const model of MODELS.slice(0, 3)) {
      const panel = open(TB303DevilFishPanel, stored(model));
      expect(panel.tabs(), model).toEqual([]);
      expect(panel.params().includes('subOscGain'), `${model}: Sub Oscillator`).toBe(model === 'moddedOut');
      expect(panel.params(), `${model}: the 303's own knobs`).toEqual(expect.arrayContaining(['cutoff', 'resonance', 'envMod', 'decay', 'accent', 'tuning', 'volume', 'waveform']));
      cleanup();
    }
  });

  it('writes the model and nothing else, and a control that comes back has its stored value', () => {
    const panel = open(TB303DevilFishPanel, stored('everything'));
    fireEvent.click(panel.getByTitle('Model'));
    fireEvent.click(panel.getByText('Original'));
    expect(panel.writes).toEqual([{ model: 'original' }]);
    panel.rerender(<TB303DevilFishPanel config={stored('original')} onChange={() => {}} />);
    expect(panel.plate()).toBeNull();
    panel.rerender(<TB303DevilFishPanel config={stored('devilFish')} onChange={() => {}} />);
    expect(panel.container.querySelector('[data-param="filterFmDepth"] [role="slider"], [data-param="filterFmDepth"][role="slider"]')?.getAttribute('aria-valuenow')).toBe('0.7');
  });

  it('has no Model select where the engine ignores the model, and keeps every control there', () => {
    for (const props of [{ isBuzz3o3: true }, { enabledParams: BUZZ3O3_PARAMS }, { title: 'SID 303' }] as Array<Partial<DB303PanelProps>>) {
      const panel = open(TB303DevilFishPanel, stored('original'), props);
      expect(panel.queryByTitle('Model'), JSON.stringify(Object.keys(props))).toBeNull();
      expect(panel.plate()).not.toBeNull();
      cleanup();
    }
  });

  it.each([['Silver themes panel', JC303StyledKnobPanel], ['phone panel', DB303PhonePanel]] as const)('%s follows the same table', (_name, Panel) => {
    const walk = (model?: TB303Model) => {
      const panel = open(Panel, stored(model));
      const seen = new Set<string | null>();
      const count = panel.tabs().length;
      for (let i = 0; i < count; i++) { fireEvent.click(panel.getAllByRole('tab')[i]); panel.params().forEach((k) => seen.add(k)); }
      if (!count) panel.params().forEach((k) => seen.add(k));
      const out = { count, seen, select: panel.queryByTitle('Model'), wide: panel.container.querySelector('[aria-label="Wide Cutoff"]') };
      cleanup();
      return out;
    };
    const original = walk('original');
    expect(original.select, 'Model select').not.toBeNull();
    expect(original.seen.has('filterFmDepth')).toBe(false);
    expect(original.seen.has('subOscGain')).toBe(false);
    expect(original.seen.has('waveform')).toBe(true);
    expect(original.wide).toBeNull();
    expect(original.count).toBe(1);
    const fish = walk('devilFish');
    expect(fish.seen.has('filterFmDepth')).toBe(true);
    expect(fish.seen.has('subOscGain')).toBe(false);
    expect(fish.seen.has('lfoRate')).toBe(false);
    expect(walk('moddedOut').seen.has('subOscGain')).toBe(true);
    const all = walk(undefined);
    expect(all.count).toBe(5);
    expect(all.seen.has('lfoRate')).toBe(true);
    expect(all.wide).not.toBeNull();
  });
});
