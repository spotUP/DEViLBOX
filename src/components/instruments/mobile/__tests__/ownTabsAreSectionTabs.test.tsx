/**
 * Owner 2026-12-30, of two drawn layouts: "One row, the synth's tabs at the top". A synth editor with tabs of its own
 * showed two rows of tabs on a phone: the strip ("Sound", "Modulators", "Scope") and under it the editor's own row.
 * Now the editor's own tabs are the section tabs, with the header's panels last, and the editor's own row is put
 * away. One shared place does it (PhoneSectionTabs, collectOwnTabs), for every editor that marks its tabs as tabs;
 * the last test here holds every editor to that mark.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import React, { useState } from 'react';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TabStrip } from '@components/ui/TabStrip';
import { PhoneSectionTabs } from '../PhoneSectionTabs';
import { SidewaysEditorContext } from '../phoneEditorTabs';
import { collectOwnTabs, plainTabName } from '../instrumentTouchLayout';

afterEach(cleanup);

const PAGES = [{ id: 'kick', label: 'KICK' }, { id: 'snare', label: 'Snare' }, { id: 'hats', label: 'Hats' }] as const;

/** An editor as the real ones are: a row of tabs, the page of the chosen one, tabs of its own inside one page. */
const Editor: React.FC<{ marks?: 'selected' | 'pressed'; shared?: boolean }> = ({ marks = 'selected', shared }) => {
  const [page, setPage] = useState<string>('kick');
  return (
    <div>
      {marks === 'selected' && !shared && <TabStrip tabs={PAGES} active={page as 'kick'} onChange={setPage} ariaLabel="Drum" />}
      {(marks === 'pressed' || shared) && (
        <div data-testid="row">
          {shared && <button>Randomise</button>}
          {PAGES.map((p) => <button key={p.id} role="tab" aria-pressed={page === p.id} aria-selected={marks === 'selected' ? page === p.id : undefined} onClick={() => setPage(p.id)}>{p.label}</button>)}
        </div>
      )}
      <div data-testid="page">{page}</div>
      {page === 'snare' && <div role="tablist" aria-label="Snare part"><button role="tab" aria-selected>Body</button><button role="tab" aria-selected={false}>Wires</button></div>}
      <div data-phone-tab="Scope" hidden><span>scope</span></div>
      <span data-phone-header-end hidden />
    </div>
  );
};

const strip = () => within(screen.getByRole('tablist', { name: 'Section' })).getAllByRole('tab');
const names = () => strip().map((t) => t.textContent);
const chosen = () => strip().find((t) => t.getAttribute('aria-selected') === 'true')?.textContent;
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 5)); });

describe("the editor's own tabs are the section tabs on a phone", () => {
  it('one row: the own tabs in plain case, then the header panels; the own row is put away', async () => {
    const { container } = render(<PhoneSectionTabs enabled><Editor /></PhoneSectionTabs>);
    expect(names()).toEqual(['Kick', 'Snare', 'Hats', 'Scope']);
    const own = container.querySelector<HTMLElement>('[role="tablist"][aria-label="Drum"]')!;
    expect(own.hidden).toBe(true);
    expect(own.hasAttribute('data-phone-own-tabs')).toBe(true);
    for (const tab of strip()) expect(tab.style.minHeight).toBe('44px');
    expect(screen.queryByText('Sound')).toBeNull();
  });

  it('a tab of the strip opens the page of the editor, and the strip shows which one is open', async () => {
    render(<PhoneSectionTabs enabled><Editor /></PhoneSectionTabs>);
    fireEvent.click(strip()[1]);
    expect(screen.getByTestId('page').textContent).toBe('snare');
    expect(chosen()).toBe('Snare');
    await settle();
    expect(chosen()).toBe('Snare');
    // Tabs inside a page are that page's own and stay where they are.
    expect(screen.getByRole('tablist', { name: 'Snare part' }).hidden).toBe(false);
    expect(names()).toEqual(['Kick', 'Snare', 'Hats', 'Scope']);
  });

  it('Scope comes last, puts the controls away while it shows, and a tab of the editor brings them back', async () => {
    const { container } = render(<PhoneSectionTabs enabled><Editor /></PhoneSectionTabs>);
    const root = container.querySelector('[data-phone-sections-root]')!;
    fireEvent.click(strip()[3]);
    expect(chosen()).toBe('Scope');
    expect(root.hasAttribute('data-phone-extra')).toBe(true);
    expect(container.querySelector<HTMLElement>('[data-phone-tab="Scope"]')!.hidden).toBe(false);
    fireEvent.click(strip()[2]);
    await settle();
    expect(chosen()).toBe('Hats');
    expect(root.hasAttribute('data-phone-extra')).toBe(false);
    expect(screen.getByTestId('page').textContent).toBe('hats');
  });

  it('follows the editor when it changes its page itself', async () => {
    const { container } = render(<PhoneSectionTabs enabled><Editor /></PhoneSectionTabs>);
    await act(async () => { container.querySelectorAll<HTMLElement>('[role="tablist"][aria-label="Drum"] [role="tab"]')[2].click(); });
    await settle();
    expect(chosen()).toBe('Hats');
  });

  it('tabs that share their row with another control are put away one by one; the control stays', () => {
    render(<PhoneSectionTabs enabled><Editor shared /></PhoneSectionTabs>);
    expect(names()).toEqual(['Kick', 'Snare', 'Hats', 'Scope']);
    const row = screen.getByTestId('row');
    expect(row.hidden).toBe(false);
    expect(within(row).getByText('Randomise').hidden).toBe(false);
    expect([...row.querySelectorAll<HTMLElement>('[role="tab"]')].every((t) => t.hidden)).toBe(true);
  });

  it('reads a row that marks its choice as pressed', () => {
    const { container } = render(<PhoneSectionTabs enabled><Editor marks="pressed" /></PhoneSectionTabs>);
    fireEvent.click(strip()[2]);
    expect(collectOwnTabs(container.querySelector('[data-phone-sections-root]')!)?.active).toBe(2);
  });

  it('held sideways the same tabs stand in the column at the left', () => {
    render(<SidewaysEditorContext.Provider value={{ presetSlot: null }}><PhoneSectionTabs enabled><Editor /></PhoneSectionTabs></SidewaysEditorContext.Provider>);
    const column = screen.getByRole('tablist', { name: 'Section' });
    expect(column.getAttribute('aria-orientation')).toBe('vertical');
    expect(names()).toEqual(['Kick', 'Snare', 'Hats', 'Scope']);
    fireEvent.click(strip()[1]);
    expect(screen.getByTestId('page').textContent).toBe('snare');
  });

  it('the row scrolls sideways when the names do not fit, and keeps the chosen tab in sight', () => {
    const seen: string[] = [];
    const real = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = function (this: HTMLElement) { seen.push(this.textContent ?? ''); };
    try {
      render(<PhoneSectionTabs enabled><Editor /></PhoneSectionTabs>);
      const row = document.querySelector('[data-phone-section-strip]') as HTMLElement;
      expect(row.className.split(/\s+/)).toContain('overflow-x-auto');
      expect(within(row).getByRole('tablist').className.split(/\s+/)).toEqual(expect.arrayContaining(['flex-nowrap', 'w-max']));
      fireEvent.click(strip()[2]);
      expect(seen.at(-1)).toBe('Hats');
    } finally { HTMLElement.prototype.scrollIntoView = real; }
  });

  it('off a phone nothing is put away', () => {
    const { container } = render(<PhoneSectionTabs enabled={false}><Editor /></PhoneSectionTabs>);
    expect(container.querySelector('[data-phone-own-tabs]')).toBeNull();
    expect(screen.getByRole('tablist', { name: 'Drum' }).hidden).toBe(false);
  });
});

describe('a plain tab name', () => {
  it.each([
    ['SAM TEXT', 'Commodore SAM Sam', 'Text'],
    ['VOCAL CHARACTER', 'Commodore SAM Sam', 'Vocal character'],
    ['OSCILLATOR', '', 'Oscillator'],
    ['LFO', '', 'LFO'],
    ['Wobble and envelope', 'Wobble Bass WobbleBass', 'Wobble and envelope'],
    ['FILTER EG', '', 'Filter EG'],
    ['Devil Fish', 'TB-303 TB303', 'Devil Fish'],
    ['SAM', 'Commodore SAM Sam', 'SAM'],
    ['Speech Text', 'V2 Speech V2Speech', 'Text'],
    ['Voice', 'V2 Speech V2Speech', 'Voice'],
    ['Speech', 'V2 Speech V2Speech', 'Speech'],
  ])('%s of %s is %s', (title, synth, plain) => expect(plainTabName(title, synth)).toBe(plain));
});

/** Every editor file under components/instruments, tests and the phone's own parts left out. */
const editorFiles = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? (['__tests__', 'mobile'].includes(e.name) ? [] : editorFiles(join(dir, e.name))) : e.name.endsWith('.tsx') ? [join(dir, e.name)] : []);

describe('every editor with tabs of its own', () => {
  const root = join(process.cwd(), 'src/components/instruments');
  const files = editorFiles(root).map((path) => ({ name: path.slice(root.length + 1), text: readFileSync(path, 'utf-8') }));
  /** Keeps a tab in its state, but draws none itself: the dialogs around the editors, and a page that is handed its tab. */
  const NO_ROW_OF_ITS_OWN = ['EditInstrumentModal.tsx', 'InstrumentEditorPopout.tsx', 'editors/VisualSynthEditorContent.tsx', 'shared/SynthEditorTabs.tsx'];

  it('marks them as tabs, so the phone finds them: none keeps a tab in its state without a tab role or the TabStrip', () => {
    const withTabState = files.filter((f) => /activeTab|setActiveTab|useState<\w*Tab\w*>/.test(f.text) && !NO_ROW_OF_ITS_OWN.includes(f.name));
    expect(withTabState.length).toBeGreaterThanOrEqual(30);
    expect(withTabState.filter((f) => !/role="tab"|<TabStrip\b/.test(f.text)).map((f) => f.name)).toEqual([]);
  });

  it('says which tab is chosen: every element with the tab role carries aria-selected', () => {
    const missing: string[] = [];
    for (const f of files) {
      for (const m of f.text.matchAll(/role="tab"/g)) {
        const tag = f.text.slice(f.text.lastIndexOf('<', m.index), m.index + 600);
        const end = /[^=]>\s*\n|\/>/.exec(tag);
        if (!(end ? tag.slice(0, end.index + end[0].length) : tag).includes('aria-selected')) missing.push(`${f.name}:${f.text.slice(0, m.index).split('\n').length}`);
      }
    }
    expect(missing).toEqual([]);
  });
});
