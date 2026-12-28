import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';

const isolation = vi.hoisted(() => ({ usable: true, reason: null as string | null, fader: true }));
vi.mock('@/hooks/useChannelIsolation', () => ({ useChannelIsolation: () => isolation, useFaderReachesSamples: () => isolation.fader }));

import { MixerDock, RETURNS_WIDTH, STRIP_WIDTH } from '../MixerPanel';
import { BOTTOM_PANEL_MAX_HEIGHT } from '@components/ui/BottomPanel';
import { MAX_INSERT_EFFECTS } from '@/lib/mixer/mixerRouting';
import { useMixerStore } from '@stores/useMixerStore';
import { useTrackerStore } from '@stores/useTrackerStore';
import { useSettingsStore } from '@stores/useSettingsStore';
import { useUIStore } from '@stores/useUIStore';

// MixerDock glides open (HeightGlide), which measures with a ResizeObserver.
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

describe('mixer panel', () => {
  beforeEach(() => {
    isolation.usable = true;
    isolation.reason = null;
    useMixerStore.getState().loadMixerState({ channels: [] });
    useUIStore.setState({ bottomPanel: 'mixer' });
  });
  afterEach(cleanup);

  const firstChannel = () => screen.getAllByRole('region')[0];

  it('stays closed until the Mixer button opens it', () => {
    useUIStore.setState({ bottomPanel: null });
    render(<MixerDock />);
    expect(screen.queryByText('Add Group')).toBeNull();
  });

  it('shows the used inserts and one Add row, the 6 sends beside the fader, and mutes the channel', () => {
    // Owner 2026-12-28: "to save on height in the mixer cant the inserts and sends be combined into one component?"
    // Eight insert slots over a sends block were 269px of a 620px strip. The combined block still left a strip of
    // 413px in a 332px row (measured 2026-12-28, column 1116 x 716), so the sends moved beside the fader.
    render(<MixerDock />);
    const strip = within(firstChannel());
    expect(strip.getByText('Inserts')).toBeTruthy();
    expect(strip.getByText('Sends')).toBeTruthy();
    expect(strip.queryAllByRole('button', { name: /, inserts \d: / })).toHaveLength(0);
    expect(strip.getAllByRole('button', { name: /, add insert$/ })).toHaveLength(1);
    const sends = strip.getByTestId('mixer-send-list');
    for (const letter of 'ABCDEF') expect(within(sends).getByText(letter)).toBeTruthy();
    expect(sends.querySelectorAll('[data-ui="fader-track"]')).toHaveLength(6);
    // an insert and a send read differently: a send has the send colour
    expect(within(sends).getByText('A').className).toContain('text-accent-highlight');
    // the sends use the height of the fader, not rows of their own
    expect(strip.getByTestId('mixer-fader-block').contains(sends)).toBe(true);
    fireEvent.click(strip.getByRole('button', { name: /^Mute / }));
    expect(useMixerStore.getState().channels[0].muted).toBe(true);
  });

  it('shows each insert by number and name, and the Add row only while a slot is free', () => {
    const fx = (i: number) => ({ id: `fx${i}`, category: 'tonejs' as const, type: 'Reverb' as const, enabled: true, wet: 100, parameters: {} });
    const { channels } = useMixerStore.getState();
    useMixerStore.setState({ channels: channels.map((c, i) => (i === 0 ? { ...c, insertEffects: [fx(1), fx(2)] } : i === 1 ? { ...c, insertEffects: Array.from({ length: MAX_INSERT_EFFECTS }, (_, k) => fx(k)) } : c)) });
    render(<MixerDock />);
    const [first, second] = screen.getAllByRole('region');
    expect(within(first).getAllByRole('button', { name: /, inserts \d: / })).toHaveLength(2);
    expect(within(first).getAllByRole('button', { name: /, add insert$/ })).toHaveLength(1);
    expect(within(second).getAllByRole('button', { name: /, inserts \d: / })).toHaveLength(MAX_INSERT_EFFECTS);
    expect(within(second).queryByRole('button', { name: /, add insert$/ })).toBeNull();
  });

  it('fits in height: the shared panel cap, strips as high as the panel, and only the insert list gives way', () => {
    // Owner 2026-12-28, 16 channels at 1800 x 1004: "neither dub deck nor mixer fit on the screen".
    // The panel was capped at 45vh and scrolled up and down over strips of 620px.
    render(<MixerDock />);
    const panel = screen.getByTestId('mixer-panel');
    for (const cls of BOTTOM_PANEL_MAX_HEIGHT.split(' ')) expect(panel.classList.contains(cls)).toBe(true);
    expect(panel.className).not.toMatch(/max-h-\[\d+vh\]/);
    const list = within(firstChannel()).getByTestId('mixer-insert-list');
    for (const cls of ['shrink', 'min-h-4', 'overflow-y-auto']) expect(list.classList.contains(cls)).toBe(true);
    // the list is a direct flex child of the strip, or it could not shrink alone
    expect(list.parentElement?.className).toBe('contents');
    expect(list.parentElement?.parentElement).toBe(firstChannel());
    // pan, mute and solo stand in the fader block, not in rows of their own, and the block takes the spare height
    const block = within(firstChannel()).getByTestId('mixer-fader-block');
    expect(block.classList.contains('flex-1')).toBe(true);
    expect(block.parentElement).toBe(firstChannel());
    expect(within(block).getByText('Pan')).toBeTruthy();
    // no empty spacer in a channel strip: spare height is fader length
    expect([...firstChannel().children].filter((c) => c.className === 'flex-1')).toHaveLength(0);
    for (const name of [/^Mute /, /^Solo /]) expect(within(block).getByRole('button', { name })).toBeTruthy();
    expect(block.querySelector('[data-ui="fader-track"]')).toBeTruthy();
  });

  it('keeps the send returns and the master in view at the right while channels and groups scroll', () => {
    render(<MixerDock />);
    fireEvent.click(screen.getByText('Add Group'));
    const scroller = screen.getByTestId('mixer-channels');
    const pinned = screen.getByTestId('mixer-pinned');
    // by the width of the editor column, not of the window: open side panels narrow the column only
    // sideways only: up and down the whole row of strips scrolls as one (mixer-strips)
    expect(scroller.className).toContain('[@container(min-width:700px)]:overflow-x-auto');
    expect(scroller.className).toContain('[@container(min-width:700px)]:min-w-0');
    expect(scroller.className).not.toMatch(/(^|\s)(max-)?lg:/);
    expect(pinned.className).toMatch(/(^|\s)shrink-0/);
    expect(pinned.className).not.toMatch(/overflow/);
    expect(scroller.contains(firstChannel())).toBe(true);
    expect(scroller.contains(screen.getByRole('region', { name: 'Group 1' }))).toBe(true);
    const returns = screen.getByRole('region', { name: 'Send Returns' });
    for (const region of [returns, screen.getByRole('region', { name: 'Master' })]) {
      expect(pinned.contains(region)).toBe(true);
      expect(scroller.contains(region)).toBe(false);
    }
    // six returns as rows of one block, each with its level, mute and effects
    for (const letter of 'ABCDEF') {
      const row = within(returns).getByRole('region', { name: `Send ${letter}` });
      expect(row.querySelector('[data-ui="fader-track"]')).toBeTruthy();
      expect(within(row).getByRole('button', { name: `Mute Send ${letter}` })).toBeTruthy();
      expect(within(row).getByRole('button', { name: `Send ${letter}, add effect` })).toBeTruthy();
    }
    for (const cls of RETURNS_WIDTH.split(' ')) expect(returns.classList.contains(cls)).toBe(true);
    // A width that the effect names cannot push out: with a basis and no min-w-0 the block was 388px wide with the
    // effects of Duty Cycle, and 3 channels were in view instead of 4 (measured in the page 2026-12-28, column 1012).
    expect(RETURNS_WIDTH.split(' ')).toContain('min-w-0');
    expect(RETURNS_WIDTH).toMatch(/(^|\s)w-\[\d+px\]/);
    // 16 channels: padding 8, returns, gap 4, master, gap 4, then strips with gaps of 4. The owner's column is
    // 1116px with the AI and instrument panels open (4 strips in view before, measured) and 1768px without.
    const px = (c: string) => Number(/(?:basis|w)-\[(\d+)px\]/.exec(c)?.[1]);
    const inView = (column: number) => Math.floor((column - 8 - px(RETURNS_WIDTH) - 4 - px(STRIP_WIDTH) - 4 + 4) / (px(STRIP_WIDTH) + 4));
    expect(inView(1116)).toBeGreaterThanOrEqual(5);
    expect(inView(1768)).toBeGreaterThanOrEqual(9);
  });

  it('shows all six send returns without a scroller, however many effects a return has', () => {
    // Measured 2026-12-28, column 1116 x 716, panel 380: the returns list was 312px high with 445px of content
    // (rows of 128, 94, 94, 43, 43, 43), because a return listed each effect on a line of its own.
    const fx = (i: number) => ({ id: `fx${i}`, category: 'tonejs' as const, type: 'Reverb' as const, enabled: true, wet: 100, parameters: {} });
    const { sendBuses } = useMixerStore.getState();
    useMixerStore.setState({ sendBuses: sendBuses.map((b, i) => ({ ...b, effects: Array.from({ length: i === 0 ? MAX_INSERT_EFFECTS : i === 1 ? 5 : 0 }, (_, k) => fx(k)) })) });
    render(<MixerDock />);
    const list = screen.getByTestId('mixer-return-list');
    expect(list.className, 'a hidden scroller inside the panel').not.toMatch(/overflow/);
    const LINE = 16;       // h-4: the one line of effects
    const RETURN = 1 + 4 + 20 + 2 + LINE; // border, py-0.5 twice, the level line (measured 20), gap-0.5, effects
    for (const [letter, effects] of [['A', MAX_INSERT_EFFECTS], ['B', 5], ['C', 0]] as const) {
      const row = within(list).getByRole('region', { name: `Send ${letter}` });
      const inserts = within(row).getByTestId('mixer-insert-list');
      // one line whatever the count: a fixed height, laid out in a row, never one effect per line
      expect(inserts.classList.contains('h-4'), `Send ${letter}`).toBe(true);
      expect(inserts.className).not.toMatch(/flex-col|flex-wrap|overflow/);
      // every effect is still a control of its own, and Add stays while a slot is free
      const buttons = within(inserts).queryAllByRole('button', { name: /, effects \d: / });
      expect(buttons).toHaveLength(effects);
      for (const b of buttons) for (const cls of ['flex-1', 'min-w-0']) expect(b.classList.contains(cls)).toBe(true);
      expect(within(inserts).queryAllByRole('button', { name: /, add effect$/ })).toHaveLength(effects < MAX_INSERT_EFFECTS ? 1 : 0);
      // nothing else in the return stacks lines: its children are the level line and the effects line
      expect(row.children).toHaveLength(2);
    }
    expect(within(list).getAllByRole('region')).toHaveLength(6);
    expect(6 * RETURN, 'six returns in the 312px list of the 380px panel').toBeLessThanOrEqual(312);
    // the app at 900px wide gave the panel 341px: the list is 39px lower there
    expect(6 * RETURN).toBeLessThanOrEqual(312 - 39);
  });

  it('keeps its bar on one line in a narrow column: the caption gives way, no control does', () => {
    // Measured 2026-12-28 at 1280 x 720, column 492 x 432: the bar wrapped and took 28px of a 224px panel.
    render(<MixerDock />);
    const caption = screen.getAllByTitle('Delay compensation').find((el) => el.tagName === 'SPAN')!;
    const bar = caption.parentElement!;
    // it may still wrap: in a pixel look at 513px a bar that could not ran its Delay unit tabs under the instruments
    expect(bar.classList.contains('flex-wrap')).toBe(true);
    for (const cls of ['flex-1', 'min-w-[3rem]', 'max-w-max', 'truncate']) expect(caption.classList.contains(cls)).toBe(true);
    for (const name of [/Add Group/, /Close the mixer/]) {
      expect(within(bar).getByRole('button', { name }).classList.contains('shrink-0')).toBe(true);
    }
  });

  it('gives channel, group and master strips the one shared width, wide enough for the Output box', () => {
    render(<MixerDock />);
    fireEvent.click(screen.getByText('Add Group'));
    const strips = [firstChannel(), screen.getByRole('region', { name: 'Group 1' }), screen.getByRole('region', { name: 'Master' })];
    for (const strip of strips) {
      for (const cls of STRIP_WIDTH.split(' ')) expect(strip.classList.contains(cls)).toBe(true);
      expect(strip.className).not.toMatch(/(^|\s)w-/);
    }
    // 12 letters of 8px, 32px of box inset and arrow, 14px of strip edge
    expect(Number(/basis-\[(\d+)px\]/.exec(STRIP_WIDTH)?.[1])).toBeGreaterThanOrEqual(12 * 8 + 32 + 14);
    // few strips grow into the free room, many scroll sideways
    expect(STRIP_WIDTH).toMatch(/(^|\s)grow(\s|$)/);
    expect(STRIP_WIDTH).toMatch(/(^|\s)shrink-0(\s|$)/);
  });

  it('adds a group with its own strip and removes it again', () => {
    render(<MixerDock />);
    fireEvent.click(screen.getByText('Add Group'));
    expect(screen.getByRole('region', { name: 'Group 1' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Remove Group 1' }));
    expect(useMixerStore.getState().groups).toHaveLength(0);
  });

  it('opens the effect window of the strip that was clicked', () => {
    render(<MixerDock />);
    fireEvent.click(screen.getByRole('button', { name: 'Send F, add effect' }));
    // the one effects editor, opened on that strip
    expect(screen.getByTitle(/^Choose the chain to edit/).textContent).toBe('Send F');
  });

  it('says why inserts are not available and disables them', () => {
    isolation.usable = false;
    render(<MixerDock />);
    expect(screen.getByText(/plays all its channels as one mix/)).toBeTruthy();
    for (const slot of within(firstChannel()).getAllByRole('button', { name: /, add insert$/ })) {
      expect((slot as HTMLButtonElement).disabled).toBe(true);
    }
  });

  it('says that the fader misses the samples only for a song where it does', () => {
    render(<MixerDock />);
    expect(screen.queryByText(/synths only/)).toBeNull();
    cleanup();
    isolation.fader = false;
    render(<MixerDock />);
    expect(screen.getByText(/volume reaches its synths only/)).toBeTruthy();
    isolation.fader = true;
  });

  it('always draws a channel meter in the channel colour, and group and master meters in the theme colour', () => {
    const before = useTrackerStore.getState().patterns;
    useTrackerStore.setState({ patterns: before.map((p) => ({ ...p, channels: p.channels.map((c, i) => (i === 0 ? { ...c, color: '#ff8800' } : c)) })) });
    useSettingsStore.setState({ channelColorAccents: true });
    try {
      render(<MixerDock />);
      fireEvent.click(screen.getByText('Add Group'));
      const meter = (strip: HTMLElement) => within(strip).getByTestId('mixer-meter');
      expect(meter(firstChannel()).style.backgroundColor).toBe('#ff8800');
      expect(meter(firstChannel()).className).not.toContain('bg-accent-success');
      for (const name of ['Group 1', 'Master']) {
        expect(meter(screen.getByRole('region', { name })).style.backgroundColor).toBe('');
        expect(meter(screen.getByRole('region', { name })).className).toContain('bg-accent-success');
      }
      // Settings > Channel Colors on Meters and Labels off: the mixer meter keeps the channel colour (owner 2026-12-27)
      cleanup();
      useSettingsStore.setState({ channelColorAccents: false });
      render(<MixerDock />);
      expect(meter(firstChannel()).style.backgroundColor).toBe('#ff8800');
    } finally {
      useSettingsStore.setState({ channelColorAccents: false });
      useTrackerStore.setState({ patterns: before });
    }
  });
});
