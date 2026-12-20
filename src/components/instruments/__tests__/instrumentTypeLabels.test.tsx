/**
 * The instrument list and the editor header name every instrument by what it is in its song. The synth slots of
 * storm.synmod said "Sampler" because a looped sample plays them (owner 2026-12-19), and the generated AProSys
 * instruments said "???" because their type had no name (owner 2026-12-20).
 */
import { readFileSync } from 'node:fs';
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup, act, screen } from '@testing-library/react';

const engine = vi.hoisted(() => ({}));
vi.mock('@/engine/ToneEngine', () => {
  Object.assign(engine, {
    releaseAll: vi.fn(), disposeAllInstruments: vi.fn(), preloadInstruments: vi.fn(async () => {}),
    invalidateInstrument: vi.fn(), setBPM: vi.fn(), ensureInstrumentReady: vi.fn(),
  });
  return { getToneEngine: () => engine };
});
vi.mock('@/stores/useNotificationStore', () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));

import { parseModuleToSong } from '@lib/import/parseModuleToSong';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { getInstrumentSynthInfo } from '@constants/synthCategories';
import { parseSunTronicFile } from '@lib/import/formats/SunTronicParser';
import type { InstrumentConfig } from '@typedefs/instrument';
import { InstrumentList } from '../InstrumentList';
import { instrumentTypeLabel } from '../instrumentListColumns';
import { EditorHeader } from '../shared/EditorHeader';
import { WasmInfoEditor } from '../controls/WasmInfoEditor';
import { getEditorMode } from '../editors/UnifiedInstrumentEditor';
import { useFormatStore } from '@stores/useFormatStore';

const bytes = (path: string) => new Uint8Array(readFileSync(`public/data/songs/${path}`)).buffer;
// The app's load route; its engine start needs a real AudioContext, so the instruments go to the store directly.
const open = async (path: string) => {
  const { instruments } = await parseModuleToSong(new File([bytes(path)], path.split('/').pop()!));
  useInstrumentStore.setState({ instruments });
  return instruments;
};
const labels = (list: InstrumentConfig[], bank: string) => [...new Set(list.filter((i) => i.metadata?.bank === bank).map(instrumentTypeLabel))];
const header = (instrument: InstrumentConfig) => render(
  <EditorHeader instrument={instrument} onChange={() => {}} vizMode={'oscilloscope' as never} onVizModeChange={() => {}} hideVisualization />,
);

afterEach(cleanup);

describe('instrument type labels', () => {
  it('storm.synmod: the synth slots say Synth, the sample slots say Sampler, in the list and in the editor header', async () => {
    const list = await open('syntracker/storm.synmod');
    expect([labels(list, 'synth'), labels(list, 'sample')]).toEqual([['Synth'], ['Sampler']]);
    expect(list[0].synthType).toBe('Sampler'); // the engine that plays it stays
    act(() => useInstrumentStore.setState({ currentInstrumentId: 1 }));
    for (const variant of ['ft2', 'default'] as const) {
      const { container } = render(<InstrumentList variant={variant} />);
      const row = (id: number) => container.querySelector<HTMLElement>(`[data-instrument-id="${id}"]`)!;
      const text = (id: number) => [row(id).textContent, ...Array.from(row(id).querySelectorAll('[title]')).map((e) => e.getAttribute('title'))].join(' ');
      expect(text(1), variant).toContain('Synth');
      expect(text(1), variant).not.toMatch(/sampler/i);
      expect(text(20), variant).toContain('Sampler');
      cleanup();
    }
    header(list[0]);
    expect(screen.getByTitle('Switch synth type').textContent).toBe('Synth');
    expect(screen.queryByText(/sample playback/i)).toBeNull();
  });

  it('InStereo! 2.0: no synth slot says Sampler', async () => {
    const list = await open('instereo!-2.0/spaceflight.is20');
    expect(labels(list, 'synth')).toEqual(['IS20']);
  });

  it('SunTronic V1.3: synth records say SunTronic and samples say Sampler, also without the sample files', () => {
    const list = parseSunTronicFile(bytes('suntronic/mule.src'), 'mule.src').instruments;
    expect([labels(list, 'synth'), labels(list, 'sample')]).toEqual([['SunTronic'], ['Sampler']]);
    header(list.find((i) => i.synthType === 'SunTronicSynth')!);
    expect(screen.getByTitle('Switch synth type').textContent).toBe('SunTronic');
  });

  const allTypes = () => {
    const source = readFileSync('src/types/instrument/base.ts', 'utf8');
    const union = source.slice(source.indexOf('export type SynthType ='));
    const types = [...union.slice(0, union.indexOf("';")).matchAll(/^\s*\|\s*'([^']+)'/gm)].map((m) => m[1]);
    expect(types.length).toBeGreaterThan(300);
    return types;
  };

  it('no instrument type is shown as "???"', () => {
    expect(allTypes().filter((t) => getInstrumentSynthInfo({ synthType: t } as InstrumentConfig).shortName === '???')).toEqual([]);
  });

  it('no instrument type opens an editor that says "Unknown format"', () => {
    const modes = allTypes().map((t) => [t, getEditorMode({ id: 1, name: '', synthType: t } as InstrumentConfig)] as const);
    expect(modes.filter(([, mode]) => !mode)).toEqual([]);
    const info = modes.filter(([, mode]) => mode === 'wasm-info').map(([t]) => t);
    expect(info).toContain('AProSysSynth');
    expect(info.filter((t) => {
      const { container } = render(<WasmInfoEditor synthType={t as never} />);
      const unknown = /unknown format/i.test(container.textContent ?? '');
      cleanup();
      return unknown;
    })).toEqual([]);
  });

  it('cliffs.aps: the AProSys editor shows the parameters of the instrument record in the file', () => {
    const file = bytes('aprosys/Petter A. Urkedal/cliffs.aps');
    const view = new DataView(file);
    let at = 8; // the instruments are the fifth length-prefixed section
    for (let i = 0; i < 4; i++) at += 4 + view.getUint32(at);
    const record = at + 4 + 26; // instrument 2
    useFormatStore.setState({ uadeEditableFileData: file });
    render(<WasmInfoEditor synthType="AProSysSynth" instrumentId={2} />);
    const value = (name: string) => screen.getByText(name).nextElementSibling!.textContent;
    expect(value('Note record')).toBe(String(view.getUint8(record)));
    expect(value('Note sound')).toMatch(/Generated wave|Moving window/);
    expect(value('Envelope 1 speed')).toBe(String(view.getUint8(record + 0x10)));
    expect(value('Envelope 0 release start')).toBe(String(view.getUint16(record + 8)));
    expect(value('Period offset')).toBe(String(view.getInt8(record + 0x12)));
    useFormatStore.setState({ uadeEditableFileData: null });
  });

  it('the punisher gameover.lme: the editor shows the generated wave of the instrument record in the file', () => {
    const file = bytes('leggless-music-editor/the punisher gameover.lme');
    const view = new DataView(file);
    const record = 0x28 + view.getUint32(0x28) + 0x3a; // instrument 2
    useFormatStore.setState({ uadeEditableFileData: file });
    render(<WasmInfoEditor synthType="LMESynth" instrumentId={2} />);
    const value = (name: string) => screen.getByText(name).nextElementSibling!.textContent;
    expect(value('Pulse width')).toBe(String(view.getInt16(record + 0x28)));
    expect(value('Maximum width')).toBe(String(view.getInt16(record + 0x2c)));
    useFormatStore.setState({ uadeEditableFileData: null });
  });
});
