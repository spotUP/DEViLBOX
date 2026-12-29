/**
 * One effects view (owner 2026-12-28: "The master/channel/instrument fx could
 * be merged into one view maybe and you select what it applies to?").
 *
 * EffectsEditor edits the chain named by "Applies to": the master bus, a mixer
 * channel, a group, a send bus or an instrument. Each target reads and writes
 * its own store; switching the target writes nothing.
 */
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, fireEvent, cleanup, screen, within } from '@testing-library/react';

const engine = vi.hoisted(() => ({ calls: [] as string[] }));
vi.mock('@engine/ChannelEffectsManager', () => {
  const chains = new Map<number, unknown[]>();
  const note = (name: string) => (...args: unknown[]) => { engine.calls.push(`${name}:${String(args[0])}`); };
  return {
    getChannelEffectsManager: () => ({
      addEffect: async (key: number, fx: unknown) => { engine.calls.push(`add:${key}`); chains.set(key, [...(chains.get(key) ?? []), fx]); },
      removeEffect: (key: number, i: number) => { engine.calls.push(`remove:${key}`); chains.get(key)?.splice(i, 1); },
      toggleEffect: note('toggle'), moveEffect: note('move'), updateEffectParams: note('update'),
      getEffects: (key: number) => chains.get(key) ?? [],
    }),
  };
});
const isolation = vi.hoisted(() => ({ usable: true, reason: null as string | null, fader: true }));
vi.mock('@/hooks/useChannelIsolation', () => ({ useChannelIsolation: () => isolation, useFaderReachesSamples: () => isolation.fader }));

import { EffectsEditor } from '../EffectsEditor';
import { InstrumentEffectsModal } from '../InstrumentEffectsModal';
import { MixerDock } from '@components/mixer/MixerPanel';
import { copyEffectsToTarget, fxChainActions, readFxChain, useFxTargetMemory, type FxChainTarget } from '../fxChainTarget';
import { useAudioStore } from '@stores/useAudioStore';
import { useMixerStore } from '@stores/useMixerStore';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useTransportStore } from '@stores/useTransportStore';
import { useUIStore } from '@stores/useUIStore';
import { MAX_INSERT_EFFECTS } from '@/lib/mixer/mixerRouting';
import { MASTER_FX_PRESETS } from '@constants/fxPresets';
import type { EffectConfig, InstrumentConfig } from '@typedefs/instrument';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const fx = (type = 'Compressor', extra: Partial<EffectConfig> = {}): EffectConfig =>
  ({ id: `seed-${type}-${Math.random()}`, category: 'tonejs', type, enabled: true, wet: 100, parameters: {}, ...extra }) as EffectConfig;

const MASTER: FxChainTarget = { kind: 'master' };
const CHANNEL: FxChainTarget = { kind: 'channel', channel: 1 };
const SEND: FxChainTarget = { kind: 'send', bus: 1 };
const INSTRUMENT: FxChainTarget = { kind: 'instrument', instrumentId: 7 };
const group = (): FxChainTarget => ({ kind: 'group', id: useMixerStore.getState().groups[0].id });
const all = (): FxChainTarget[] => [MASTER, CHANNEL, group(), SEND, INSTRUMENT];
const types = (t: FxChainTarget): string[] => readFxChain(t).map((e) => e.type);

beforeEach(() => {
  engine.calls.length = 0;
  isolation.usable = true;
  useAudioStore.getState().setMasterEffects([]);
  const m = useMixerStore.getState();
  m.resetInsertEffects();
  m.resetChannelStrips();
  for (const g of useMixerStore.getState().groups) m.removeGroup(g.id);
  m.addGroup();
  for (let bus = 0; bus < useMixerStore.getState().sendBuses.length; bus++) {
    for (let i = readFxChain({ kind: 'send', bus }).length - 1; i >= 0; i--) m.removeChainEffect({ kind: 'send', bus }, i);
  }
  useInstrumentStore.setState({
    instruments: [
      { id: 7, name: 'Acid bass with a long resonant tail', effects: [] },
      { id: 8, name: 'Open hat washed in plate', effects: [] },
    ] as unknown as InstrumentConfig[],
    currentInstrumentId: 7,
  });
  useFxTargetMemory.setState({ recent: [] });
});
afterEach(cleanup);

const trigger = (): HTMLElement => screen.getByTitle(/^Choose the chain to edit/);
function addFromBrowser(label: string): void {
  const buttons = screen.getAllByTitle(`Add ${label}`);
  fireEvent.click(buttons[buttons.length - 1]);
}
function choose(name: RegExp): void {
  fireEvent.click(trigger());
  // a chain shown before is listed twice: under "Last used" and in its kind
  fireEvent.click(within(screen.getByTestId('fx-target-list')).getAllByRole('option', { name })[0]);
}

describe('one effects view: each target has its own chain', () => {
  it.each([
    ['master', () => MASTER, 'Master'],
    ['a channel', () => CHANNEL, 'Channel 2'],
    ['a group', group, 'Group 1'],
    ['a send bus', () => SEND, 'Send B'],
    ['an instrument', () => INSTRUMENT, 'Instrument 07 Acid bass with a long resonant tail'],
  ] as const)('opened on %s it shows that chain and adds to it alone', (_name, target, label) => {
    const t = target();
    fxChainActions(t).add(fx('Reverb'));
    render(<EffectsEditor isOpen onClose={() => {}} target={t} />);
    expect(trigger().textContent).toBe(label);
    expect(screen.getAllByTestId('fx-chain-card')).toHaveLength(1);

    addFromBrowser('Compressor');

    for (const other of all()) {
      expect(types(other), other.kind).toEqual(other.kind === t.kind ? ['Reverb', 'Compressor'] : []);
    }
  });

  it('writes parameters, mix, on/off, order and removal through the target\'s own store', async () => {
    for (const t of all()) {
      const chain = fxChainActions(t);
      chain.add(fx('Reverb'));
      chain.add(fx('Delay'));
      const [first, second] = chain.read();
      chain.update(first.id, { parameters: { decay: 3 }, wet: 40 });
      chain.update(second.id, { enabled: false });
      // the master batches knob writes into the next frame
      await vi.waitFor(() => expect(chain.read()[0], t.kind).toMatchObject({ type: 'Reverb', wet: 40, parameters: { decay: 3 } }));
      expect(chain.read()[1].enabled, t.kind).toBe(false);
      chain.reorder(0, 1);
      expect(types(t), t.kind).toEqual(['Delay', 'Reverb']);
      chain.remove(second.id);
      expect(types(t), t.kind).toEqual(['Reverb']);
    }
    // five chains, one effect each, none in another's place
    for (const t of all()) expect(readFxChain(t)).toHaveLength(1);
  });

  it('shows what only the master can do on the master alone', () => {
    useAudioStore.getState().setMasterEffects([fx('Compressor')]);
    fxChainActions(CHANNEL).add(fx('Compressor'));
    const { unmount } = render(<EffectsEditor isOpen onClose={() => {}} />);
    expect(screen.getByText('Apply to')).toBeTruthy();
    expect(screen.getByText('Quantize')).toBeTruthy();
    expect(screen.getByLabelText('Open in a window of its own')).toBeTruthy();
    unmount();
    render(<EffectsEditor isOpen onClose={() => {}} target={CHANNEL} />);
    expect(screen.queryByText('Apply to')).toBeNull();
    expect(screen.queryByText('Quantize')).toBeNull();
    expect(screen.queryByLabelText('Open in a window of its own')).toBeNull();
    expect(screen.getByTestId('fx-target-sentence').textContent).toMatch(/Only channel 2/);
  });

  it('says how a send bus and a group get their sound', () => {
    const { rerender } = render(<EffectsEditor isOpen onClose={() => {}} target={SEND} />);
    expect(screen.getByTestId('fx-target-sentence').textContent).toMatch(/Nothing is sent here yet\. Raise send B/);
    rerender(<EffectsEditor isOpen onClose={() => {}} target={group()} />);
    expect(screen.getByTestId('fx-target-sentence').textContent).toMatch(/No channel plays into this group yet/);
  });
});

describe('one effects view: the limit of a mixer chain', () => {
  it('a channel takes 8 effects; then every Add in the browser is off and it says why', () => {
    for (let i = 0; i < MAX_INSERT_EFFECTS + 2; i++) fxChainActions(CHANNEL).add(fx());
    expect(readFxChain(CHANNEL)).toHaveLength(MAX_INSERT_EFFECTS);
    render(<EffectsEditor isOpen onClose={() => {}} target={CHANNEL} />);
    expect(screen.getByTestId('fx-chain-count').textContent).toBe(`${MAX_INSERT_EFFECTS}/${MAX_INSERT_EFFECTS}`);
    expect((screen.getAllByTitle('Add Compressor')[0] as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/a mixer chain holds 8 effects/)).toBeTruthy();
    expect(within(screen.getByTestId('fx-browser-column')).getByRole('status').textContent).toMatch(/Channel 2 is full/);
    fireEvent.click(screen.getAllByTitle('Add Compressor')[0]);
    expect(readFxChain(CHANNEL)).toHaveLength(MAX_INSERT_EFFECTS);
  });

  it('the master and an instrument have no limit', () => {
    for (const t of [MASTER, INSTRUMENT]) {
      for (let i = 0; i < MAX_INSERT_EFFECTS + 2; i++) fxChainActions(t).add(fx());
      expect(readFxChain(t)).toHaveLength(MAX_INSERT_EFFECTS + 2);
    }
    render(<EffectsEditor isOpen onClose={() => {}} />);
    expect(screen.getByTestId('fx-chain-count').textContent).toBe(String(MAX_INSERT_EFFECTS + 2));
    expect((screen.getAllByTitle('Add Compressor')[0] as HTMLButtonElement).disabled).toBe(false);
  });

  it('a preset replaces a mixer chain, cut to the limit', () => {
    fxChainActions(SEND).add(fx('Chorus'));
    const long = Array.from({ length: MAX_INSERT_EFFECTS + 3 }, () => fx('Delay'));
    fxChainActions(SEND).setAll(long);
    expect(types(SEND)).toEqual(Array(MAX_INSERT_EFFECTS).fill('Delay'));
  });

  it('loads a factory preset on a channel from the same preset list as the master', () => {
    render(<EffectsEditor isOpen onClose={() => {}} target={CHANNEL} />);
    fireEvent.click(screen.getByText(/^Presets:/));
    const preset = MASTER_FX_PRESETS.find((p) => p.effects.length > 0 && p.effects.length <= MAX_INSERT_EFFECTS)!;
    const rows = screen.getAllByText(preset.name);
    fireEvent.click(rows[rows.length - 1]);
    expect(types(CHANNEL)).toEqual(preset.effects.map((e) => e.type));
    expect(types(MASTER)).toEqual([]);
  });
});

describe('one effects view: opening from each place', () => {
  it('with no target it opens on the master (master button, phone row, shortcut)', () => {
    render(<EffectsEditor isOpen onClose={() => {}} />);
    expect(trigger().textContent).toBe('Master');
  });

  it('the instrument editor opens it on the current instrument', () => {
    useInstrumentStore.setState({ currentInstrumentId: 8 });
    render(<InstrumentEffectsModal isOpen onClose={() => {}} />);
    expect(trigger().textContent).toBe('Instrument 08 Open hat washed in plate');
  });

  it('a mixer strip opens it on that strip: channel, group and send', () => {
    useUIStore.setState({ bottomPanel: 'mixer' });
    render(<MixerDock />);
    const open = (button: string): string => {
      fireEvent.click(screen.getByRole('button', { name: button }));
      const text = trigger().textContent ?? '';
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }));
      return text;
    };
    expect(open('Channel 1, add insert')).toBe('Channel 1');
    expect(open('Group 1, add insert')).toBe('Group 1');
    expect(open('Send A, add effect')).toBe('Send A');
  });
});

describe('one effects view: switching the target', () => {
  it('while the song plays, switching writes to no store and to no engine, and nothing is lost', async () => {
    useAudioStore.getState().setMasterEffects([fx('Reverb')]);
    fxChainActions(CHANNEL).add(fx('Delay'));
    fxChainActions(INSTRUMENT).add(fx('Chorus'));
    useTransportStore.setState({ isPlaying: true });
    render(<EffectsEditor isOpen onClose={() => {}} />);

    // an edit on the master, written at once
    const master = fxChainActions(MASTER);
    master.update(master.read()[0].id, { wet: 33, parameters: { decay: 7 } });
    await vi.waitFor(() => expect(readFxChain(MASTER)[0].wet).toBe(33));

    const before = all().map((t) => readFxChain(t));
    engine.calls.length = 0;

    choose(/Channel 2|^2/);
    expect(trigger().textContent).toBe('Channel 2');
    expect(screen.getAllByTestId('fx-chain-card')).toHaveLength(1);
    choose(/Acid bass/);
    expect(trigger().textContent).toMatch(/^Instrument 07/);
    choose(/^Master/);
    expect(trigger().textContent).toBe('Master');

    // the very same arrays: no chain was rebuilt
    all().forEach((t, i) => expect(readFxChain(t), t.kind).toBe(before[i]));
    expect(engine.calls).toEqual([]);
    expect(useTransportStore.getState().isPlaying).toBe(true);
    expect(readFxChain(MASTER)[0]).toMatchObject({ wet: 33, parameters: { decay: 7 } });
    useTransportStore.setState({ isPlaying: false });
  });

  it('the choice is searched by name, shows how many effects a chain holds, and lists the last ones first', () => {
    fxChainActions(INSTRUMENT).add(fx('Chorus'));
    fxChainActions(INSTRUMENT).add(fx('Delay'));
    render(<EffectsEditor isOpen onClose={() => {}} />);
    fireEvent.click(trigger());
    const list = within(screen.getByTestId('fx-target-list'));
    fireEvent.change(list.getByLabelText('Search effect chains'), { target: { value: 'resonant' } });
    const rows = list.getAllByRole('option');
    expect(rows).toHaveLength(1);
    expect(within(rows[0]).getByTitle('2 effects').textContent).toBe('2');
    fireEvent.click(rows[0]);
    expect(trigger().textContent).toMatch(/^Instrument 07/);

    // back on the list, the master, shown just before, is first under "Last used"
    fireEvent.click(trigger());
    const again = within(screen.getByTestId('fx-target-list'));
    expect(again.getByText('Last used')).toBeTruthy();
    expect(again.getAllByRole('option')[0].textContent).toMatch(/^Master/);
  });

  it('a chain that goes away (a removed group) leaves the editor on the master, not on nothing', () => {
    const g = group();
    render(<EffectsEditor isOpen onClose={() => {}} target={g} />);
    expect(trigger().textContent).toBe('Group 1');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    cleanup();
    render(<EffectsEditor isOpen onClose={() => {}} target={g} />);
    useMixerStore.getState().removeGroup((g as { id: number }).id);
    cleanup();
    render(<EffectsEditor isOpen onClose={() => {}} target={g} />);
    expect(trigger().textContent).toBe('Master');
  });
});

describe('one effects view: copy to another chain', () => {
  it('copies one effect with its settings; master-only routing stays behind', () => {
    const source = fx('Reverb', { wet: 55, parameters: { decay: 4, sidechainSource: 2 }, selectedChannels: [0, 1], channelRole: 'nonDrums' });
    expect(copyEffectsToTarget([source], CHANNEL)).toBe(1);
    const [copy] = readFxChain(CHANNEL);
    expect(copy).toMatchObject({ type: 'Reverb', wet: 55, parameters: { decay: 4 } });
    expect(copy.id).not.toBe(source.id);
    expect(copy.selectedChannels).toBeUndefined();
    expect(copy.channelRole).toBeUndefined();
    expect(copy.parameters.sidechainSource).toBeUndefined();
    // a copy is its own effect: changing it leaves the source alone
    fxChainActions(CHANNEL).update(copy.id, { parameters: { decay: 9 } });
    expect(source.parameters.decay).toBe(4);
  });

  it('a full chain takes what fits and reports the number that arrived', () => {
    for (let i = 0; i < MAX_INSERT_EFFECTS - 1; i++) fxChainActions(SEND).add(fx());
    expect(copyEffectsToTarget([fx('Reverb'), fx('Delay'), fx('Chorus')], SEND)).toBe(1);
    expect(readFxChain(SEND)).toHaveLength(MAX_INSERT_EFFECTS);
  });

  it('Copy chain in the editor adds the chain to the chosen target and keeps the source', () => {
    useAudioStore.getState().setMasterEffects([fx('Reverb'), fx('Delay')]);
    render(<EffectsEditor isOpen onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: /Copy chain/ }));
    const list = within(screen.getByTestId('fx-target-list'));
    expect(list.getByText('Copy 2 effects to')).toBeTruthy();
    expect(list.queryByRole('option', { name: /^Master/ })).toBeNull();
    fireEvent.click(list.getByRole('option', { name: /Send B/ }));
    expect(types(SEND)).toEqual(['Reverb', 'Delay']);
    expect(types(MASTER)).toEqual(['Reverb', 'Delay']);
    // the editor still shows the master
    expect(trigger().textContent).toBe('Master');
  });
});

describe('one effects view: the effect browser is always there on a desktop', () => {
  const search = (): HTMLInputElement => screen.getByPlaceholderText('Search effects...') as HTMLInputElement;

  it('shows the search on open with an empty chain; one press on Add adds, and the search stays as typed', () => {
    render(<EffectsEditor isOpen onClose={() => {}} />);
    expect(screen.queryByRole('button', { name: 'Add effect' })).toBeNull();
    expect(screen.getByText(/effect browser at the right puts the first one here/)).toBeTruthy();
    fireEvent.change(search(), { target: { value: 'compressor' } });
    fireEvent.click(screen.getAllByTitle('Add Compressor')[0]);
    expect(types(MASTER)).toEqual(['Compressor']);
    expect(search().value).toBe('compressor');
    fireEvent.click(screen.getAllByTitle('Add Compressor')[0]);
    expect(types(MASTER)).toEqual(['Compressor', 'Compressor']);
  });

  it('on a phone the Add effect flow still adds', () => {
    const width = window.innerWidth;
    window.innerWidth = 390;
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('pointer: coarse'), media: query,
      addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {},
    }));
    try {
      render(<EffectsEditor isOpen onClose={() => {}} />);
      expect(screen.getByTestId('fx-editor-phone')).toBeTruthy();
      expect(screen.queryByPlaceholderText('Search effects...')).toBeNull();
      // at the thumb, below the chain and outside its scroller: never off screen below a long chain
      const add = screen.getByRole('button', { name: 'Add effect' });
      const scroller = screen.getByTestId('fx-chain-scroll');
      expect(scroller.contains(add)).toBe(false);
      expect(scroller.compareDocumentPosition(add) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      fireEvent.click(add);
      fireEvent.click(screen.getAllByTitle('Add Compressor')[0]);
      expect(types(MASTER)).toEqual(['Compressor']);
    } finally {
      window.innerWidth = width;
      vi.unstubAllGlobals();
    }
  });
});

describe('one effects view: "Applies to" chooses a chain, it adds no effect', () => {
  it('says what it chooses, and a search for an effect name points to the effect browser', () => {
    render(<EffectsEditor isOpen onClose={() => {}} />);
    fireEvent.click(trigger());
    const list = within(screen.getByTestId('fx-target-list'));
    expect(list.getByText('Choose where the effects go')).toBeTruthy();
    fireEvent.change(list.getByLabelText('Search effect chains'), { target: { value: 'delay' } });
    const text = list.getByTestId('fx-target-no-match').textContent ?? '';
    expect(text).toMatch(/No channel, group, send or instrument is called "delay"/);
    expect(text).toMatch(/Delay.* (is an effect|are effects): add (it|them) in the effect browser/);
    fireEvent.change(list.getByLabelText('Search effect chains'), { target: { value: 'zzqq' } });
    expect(list.getByTestId('fx-target-no-match').textContent).toMatch(/Effects are added in the effect browser/);
  });
});

describe('one effects view: the Master FX quick switch is told in the dialog', () => {
  afterEach(() => useAudioStore.getState().setMasterEffectsBypassed(false));

  it('says master effects are off, cards do not read On, and its switch turns them on again', () => {
    useAudioStore.getState().setMasterEffects([fx('Compressor')]);
    useAudioStore.getState().setMasterEffectsBypassed(true);
    render(<EffectsEditor isOpen onClose={() => {}} />);
    const notice = screen.getByTestId('fx-master-off-notice');
    expect(notice.textContent).toMatch(/Master effects are switched off/);
    const chainText = () => screen.getByTestId('fx-chain-scroll').textContent ?? '';
    expect(chainText()).toMatch(/Not heard, mix/);
    expect(chainText()).not.toMatch(/On, mix/);
    // the header over the open effect's editor does not claim it either
    expect(document.body.textContent).not.toMatch(/Active \| Mix/);
    fireEvent.click(within(notice).getByLabelText('Master effects'));
    expect(useAudioStore.getState().masterEffectsBypassed).toBe(false);
    expect(screen.queryByTestId('fx-master-off-notice')).toBeNull();
    expect(chainText()).toMatch(/On, mix/);
  });

  it('a channel chain shows no such notice: the switch is the master chain only', () => {
    useAudioStore.getState().setMasterEffectsBypassed(true);
    render(<EffectsEditor isOpen onClose={() => {}} target={CHANNEL} />);
    expect(screen.queryByTestId('fx-master-off-notice')).toBeNull();
  });
});
