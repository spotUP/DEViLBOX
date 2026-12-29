/** What the person sees and does before a plugin from another server is loaded. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor, act } from '@testing-library/react';

const engine = vi.hoisted(() => ({ getInstrument: vi.fn(), invalidateInstrument: vi.fn(), getEffectNodes: vi.fn(() => []) }));
vi.mock('@engine/ToneEngine', () => ({ getToneEngine: () => engine }));
vi.mock('@hooks/useEffectAnalyser', () => ({ useEffectAnalyser: () => ({ pre: null, post: null }) }));

import { WAMControls } from '@components/instruments/controls/WAMControls';
import { WAMEffectEditor } from '@components/effects/editors/WAMEffectEditor';
import { SettingsModal } from '@components/dialogs/SettingsModal';
import { WAM_EFFECT_URLS } from '@constants/wamPlugins';
import { usePluginPermissionStore } from '@stores/usePluginPermissionStore';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useTransportStore } from '@stores/useTransportStore';
import { useUIStore } from '@stores/useUIStore';
import { useCollaborationStore } from '@stores/useCollaborationStore';
import { applySettingsChange, type SettingsMsg } from '@lib/collaboration/songSettings';
import type { EffectConfig, InstrumentConfig } from '@typedefs/instrument';
import { PluginPermissionDialog } from '../PluginPermissionDialog';

const FOREIGN = 'https://plugins.invalid/synth/index.js';
const permissions = () => usePluginPermissionStore.getState();
const inst = (moduleUrl: string, name = 'Lead'): InstrumentConfig =>
  ({ id: 1, name, type: 'synth', synthType: 'WAM', wam: { moduleUrl, pluginState: null }, effects: [], volume: -12, pan: 0 }) as unknown as InstrumentConfig;

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('no network in tests'))));
  localStorage.clear();
  engine.getInstrument.mockReset();
  usePluginPermissionStore.setState({ allowed: [], waiting: [], deciding: null, declined: [] });
  useInstrumentStore.setState({ instruments: [inst(FOREIGN)] });
  useTransportStore.setState({ isPlaying: false });
  useUIStore.setState({ activeView: 'tracker' });
  useCollaborationStore.setState({ status: 'idle' });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('the dialog', () => {
  it('names the instrument and the full address; Do Not Load has the focus', async () => {
    render(<PluginPermissionDialog />);
    act(() => permissions().request(FOREIGN));
    expect(screen.getByText('Instrument 1, "Lead"')).toBeTruthy();
    expect(screen.getByTestId('plugin-host').textContent).toBe('plugins.invalid');
    expect(screen.getByTestId('plugin-address').textContent).toBe(FOREIGN);
    await waitFor(() => expect(document.activeElement?.textContent).toBe('Do Not Load'));
    fireEvent.click(screen.getByText('Do Not Load'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(permissions().allowed).toEqual([]);
  });

  it('Load Plugin works after a moment, not on the second click of a double click', async () => {
    render(<PluginPermissionDialog />);
    act(() => permissions().request(FOREIGN));
    const load = screen.getByText('Load Plugin').closest('button')!;
    fireEvent.click(load);
    expect(permissions().allowed).toEqual([]);
    await waitFor(() => expect(load.disabled).toBe(false), { timeout: 3000 });
    fireEvent.click(load);
    expect(permissions().allowed).toEqual([FOREIGN]);
  });

  it('Escape and Enter do not load', () => {
    render(<PluginPermissionDialog />);
    for (const key of ['Escape', 'Enter']) {
      usePluginPermissionStore.setState({ declined: [] });
      act(() => permissions().request(FOREIGN));
      expect(screen.getByRole('dialog')).toBeTruthy();
      fireEvent.keyDown(document.body, { key });
      expect(screen.queryByRole('dialog')).toBeNull();
    }
    expect(permissions().allowed).toEqual([]);
  });

  it('a name out of the song cannot bend or flood the text', () => {
    useInstrumentStore.setState({ instruments: [inst(FOREIGN, `Safe\u202E\n\u0000${'x'.repeat(200)}`)] });
    render(<PluginPermissionDialog />);
    act(() => permissions().request(FOREIGN));
    expect(screen.getByText(/^Instrument 1/).textContent).toBe(`Instrument 1, "Safe ${'x'.repeat(35)}..."`);
  });

  it.each([
    ['during playback', () => useTransportStore.setState({ isPlaying: true })],
    ['in the DJ view', () => useUIStore.setState({ activeView: 'dj' })],
    ['in a shared session', () => useCollaborationStore.setState({ status: 'connected' })],
  ])('does not open by itself %s, nor afterwards', (_name, start) => {
    render(<PluginPermissionDialog />);
    act(start);
    act(() => permissions().request(FOREIGN));
    expect(screen.queryByRole('dialog')).toBeNull();
    act(() => { useTransportStore.setState({ isPlaying: false }); useUIStore.setState({ activeView: 'tracker' }); useCollaborationStore.setState({ status: 'idle' }); });
    expect(screen.queryByRole('dialog')).toBeNull();
    act(() => permissions().decide(FOREIGN));
    expect(screen.getByRole('dialog')).toBeTruthy();
  });
});

describe('the instrument panel', () => {
  const show = (i: InstrumentConfig, onChange = vi.fn()) => { render(<><WAMControls instrument={i} onChange={onChange} /><PluginPermissionDialog /></>); return onChange; };
  const field = () => screen.getByPlaceholderText(/my-wam-plugin/) as HTMLInputElement;

  it('says why it is silent and has the button to decide', () => {
    show(inst(FOREIGN));
    expect(screen.getByRole('status').textContent).toMatch(/another server.*silent/);
    expect(engine.getInstrument).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Review Plugin'));
    expect(screen.getByTestId('plugin-address').textContent).toBe(FOREIGN);
  });

  it('a typed address is allowed at the moment of Load, not before', () => {
    const onChange = show(inst(''));
    fireEvent.change(field(), { target: { value: FOREIGN } });
    expect(permissions().allowed).toEqual([]);
    fireEvent.submit(field().closest('form')!);
    expect(permissions().allowed).toEqual([FOREIGN]);
    expect(onChange.mock.calls[0][0].wam.moduleUrl).toBe(FOREIGN);
  });

  it("Load on the song's own address in the field is a question, not a permission", () => {
    show(inst(FOREIGN));
    expect(field().value).toBe(FOREIGN);
    fireEvent.submit(field().closest('form')!);
    expect(permissions().allowed).toEqual([]);
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('refuses a typed address that carries code', () => {
    const onChange = show(inst(''));
    fireEvent.change(field(), { target: { value: 'javascript:alert(1)' } });
    fireEvent.submit(field().closest('form')!);
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByText(/must start with https/)).toBeTruthy();
  });

  it('a preset or a collaborator that changes the address gives no permission', () => {
    usePluginPermissionStore.setState({ allowed: [FOREIGN] });
    const other = 'https://elsewhere.invalid/index.js';
    act(() => { useInstrumentStore.getState().updateInstrument(1, { name: 'Preset', synthType: 'WAM', wam: { moduleUrl: other, pluginState: null } }); });
    show(useInstrumentStore.getState().instruments[0]);
    expect(screen.getByRole('status')).toBeTruthy();
    cleanup();
    const third = 'https://third.invalid/index.js';
    act(() => { applySettingsChange({ type: 'instrument', id: 1, changes: { wam: { moduleUrl: third, pluginState: null } }, removed: [] } as unknown as SettingsMsg); });
    expect(useInstrumentStore.getState().instruments[0].wam?.moduleUrl).toBe(third);
    show(useInstrumentStore.getState().instruments[0]);
    expect(screen.getByRole('status')).toBeTruthy();
    expect(permissions().allowed).toEqual([FOREIGN]);
  });
});

it('the effect panel says the sound passes through and has the button', () => {
  // No listed effect comes from another server any more; the panel still has to ask for one that would.
  WAM_EFFECT_URLS.ForeignEffect = FOREIGN;
  const effect = { id: 'e', category: 'wam', type: 'ForeignEffect', enabled: true, wet: 100, parameters: {} } as unknown as EffectConfig;
  render(<><WAMEffectEditor effect={effect} onUpdateParameter={() => {}} onUpdateWet={() => {}} /><PluginPermissionDialog /></>);
  expect(screen.getByRole('status').textContent).toMatch(/passes through/);
  fireEvent.click(screen.getByText('Review Plugin'));
  expect(screen.getByTestId('plugin-address').textContent).toBe(FOREIGN);
  delete WAM_EFFECT_URLS.ForeignEffect;
});

it('Settings lists the allowed addresses and takes one back', () => {
  permissions().allow(FOREIGN);
  render(<SettingsModal onClose={() => {}} />);
  expect(screen.getByText(FOREIGN)).toBeTruthy();
  fireEvent.click(screen.getByLabelText(`Remove permission for ${FOREIGN}`));
  expect(permissions().allowed).toEqual([]);
  expect(screen.getByText('No plugins allowed')).toBeTruthy();
});
