/**
 * Instrument list of a format with separate synth and sample banks (owner
 * 2026-12-19, storm.synmod): tabs All / Synths / Samples with counts, the tab
 * follows the selection, playback never moves it, and a slot without sound
 * stays in its place, dimmed.
 */
import { readFileSync } from 'node:fs';
import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import { render, cleanup, act, fireEvent } from '@testing-library/react';
import { InstrumentList } from '../InstrumentList';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useUIStore } from '@stores/useUIStore';
import { SYSTEM_PRESETS } from '@constants/systemPresets';
import { notifyInstrumentAttack } from '@/engine/instrumentPlaybackTracker';
import { parseSynTrackerFile } from '@lib/import/formats/SynTrackerParser';
import { parseInStereo2File } from '@lib/import/formats/InStereo2Parser';
import { parseSunTronicFile } from '@lib/import/formats/SunTronicParser';
import { soundlessSlotIds } from '@/lib/instruments/soundlessSlots';
import { parseMarkIIFile } from '@lib/import/formats/MarkIIParser';
import { useTrackerStore } from '@stores/useTrackerStore';
import type { InstrumentConfig } from '@typedefs/instrument';

const bytes = (path: string) => new Uint8Array(readFileSync(`public/data/songs/${path}`));
const storm = () => parseSynTrackerFile(bytes('syntracker/storm.synmod').buffer as ArrayBuffer, 'storm.synmod').instruments;

const load = (instruments: InstrumentConfig[], currentInstrumentId = 1) =>
  act(() => useInstrumentStore.setState({ instruments, currentInstrumentId }));
const select = (id: number) => act(() => useInstrumentStore.setState({ currentInstrumentId: id }));
const tabs = (c: HTMLElement) => Array.from(c.querySelectorAll<HTMLElement>('[role="tab"]'));
const activeTab = (c: HTMLElement) => tabs(c).find((t) => t.getAttribute('aria-selected') === 'true')?.textContent;
const ids = (c: HTMLElement) => Array.from(c.querySelectorAll<HTMLElement>('[data-instrument-id]')).map((r) => Number(r.dataset.instrumentId));
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

beforeEach(() => useUIStore.setState({ activeSystemPreset: null }));
afterEach(() => { cleanup(); useUIStore.setState({ activeSystemPreset: null }); });

describe.each(['ft2', 'default'] as const)('instrument bank tabs (%s)', (variant) => {
  it('opens on All and splits storm.synmod at slot 16, with counts and the original numbers', () => {
    load(storm());
    const { container } = render(<InstrumentList variant={variant} />);
    expect(tabs(container).map((t) => t.textContent)).toEqual(['All 26', 'Synths 16', 'Samples 10']);
    expect(activeTab(container)).toBe('All 26');
    expect(ids(container)).toEqual(range(1, 26));
    fireEvent.click(tabs(container)[1]);
    expect(ids(container)).toEqual(range(1, 16));
    fireEvent.click(tabs(container)[2]);
    expect(ids(container)).toEqual(range(17, 26));
  });

  it('brings the tab of a newly selected instrument forward, and leaves All alone', () => {
    load(storm());
    const { container } = render(<InstrumentList variant={variant} />);
    select(20);
    expect(activeTab(container)).toBe('All 26');
    fireEvent.click(tabs(container)[2]);
    select(2);
    expect(activeTab(container)).toBe('Synths 16');
    expect(ids(container)).toContain(2);
    select(25);
    expect(activeTab(container)).toBe('Samples 10');
  });

  it('keeps the tab while the song plays instruments of the other bank', () => {
    load(storm());
    const { container } = render(<InstrumentList variant={variant} />);
    fireEvent.click(tabs(container)[1]);
    Element.prototype.animate ??= (() => ({ cancel() {} })) as never;
    act(() => { for (const id of [18, 20, 23]) notifyInstrumentAttack(id, 0); });
    expect(activeTab(container)).toBe('Synths 16');
  });

  it('counts only what the system filter leaves', () => {
    const preset = SYSTEM_PRESETS.find((p) => p.compatibleSynthTypes?.join() === 'Sampler')!;
    const slot = (id: number, synthType: string, bank: string) => ({ id, name: 'x', synthType, metadata: { bank } }) as unknown as InstrumentConfig;
    load([slot(1, 'TB303', 'synth'), slot(2, 'Sampler', 'synth'), slot(17, 'Sampler', 'sample')]);
    useUIStore.setState({ activeSystemPreset: preset.id });
    const { container } = render(<InstrumentList variant={variant} />);
    expect(tabs(container).map((t) => t.textContent)).toEqual(['All 2', 'Synths 1', 'Samples 1']);
    expect(ids(container)).toEqual([2, 17]);
  });

  it('shows no tabs for a format without banks, whatever mix of types it holds', () => {
    load(storm().map(({ metadata, ...i }) => ({ ...i, metadata: { ...metadata, bank: undefined } })));
    const { container } = render(<InstrumentList variant={variant} />);
    expect(tabs(container)).toHaveLength(0);
    expect(ids(container)).toHaveLength(26);
  });

  it('dims the slots without sound in their place, still selectable', () => {
    load(storm(), 20);
    const { container } = render(<InstrumentList variant={variant} />);
    const dimmed = () => Array.from(container.querySelectorAll<HTMLElement>('[data-empty-slot].opacity-50')).map((r) => Number(r.dataset.instrumentId));
    expect(dimmed()).toEqual(range(4, 15));
    fireEvent.click(container.querySelector('[data-instrument-id="5"]')!);
    expect(useInstrumentStore.getState().currentInstrumentId).toBe(5);
    expect(dimmed()).not.toContain(5);
  });
});

describe.each(['ft2', 'default'] as const)('the empty sound of a format (%s)', (variant) => {
  it('astarrsonix.mk2: slot 1 reads Empty although the song plays it, slot 2 stays a sample', () => {
    const song = parseMarkIIFile(bytes('mark-ii/astarrsonix.mk2').buffer as ArrayBuffer, 'astarrsonix.mk2');
    const before = useTrackerStore.getState();
    act(() => useTrackerStore.setState({ patterns: song.patterns, patternOrder: song.songPositions }));
    load(song.instruments, 2);
    const { container } = render(<InstrumentList variant={variant} />);
    const row = (id: number) => container.querySelector<HTMLElement>(`[data-instrument-id="${id}"]`)!;
    expect(row(1).hasAttribute('data-empty-slot')).toBe(true);
    expect(row(1).textContent).toContain('Empty');
    expect(row(1).textContent).not.toContain('Sample');
    expect(row(1).querySelector('.instrument-badge--role')).toBeNull();
    expect(row(2).hasAttribute('data-empty-slot')).toBe(false);
    expect(row(2).textContent).not.toContain('Empty');
    act(() => useTrackerStore.setState({ patterns: before.patterns, patternOrder: before.patternOrder }));
  });
});

describe('bank of each slot comes from the file', () => {
  const banks = (list: InstrumentConfig[]) => list.map((i) => i.metadata?.bank);
  it('InStereo! 2.0: sample table first, then the synth table', () => {
    const list = parseInStereo2File(bytes('instereo!-2.0/spaceflight.is20'), 'spaceflight.is20')!.instruments;
    const synths = list.filter((i) => i.synthType === 'InStereo2Synth').length;
    expect(synths).toBeGreaterThan(0);
    expect(banks(list)).toEqual([...Array(list.length - synths).fill('sample'), ...Array(synths).fill('synth')]);
  });
  it('SunTronic V1.3: a module with synth records only names no sample bank', () => {
    expect(banks(parseSunTronicFile(bytes('suntronic/kompo.pc').buffer as ArrayBuffer, 'kompo.pc').instruments)).toEqual(['synth', 'synth', 'synth']);
  });
  it('SunTronic V1.3: sampled instruments come first', () => {
    const got = banks(parseSunTronicFile(bytes('suntronic/mule.src').buffer as ArrayBuffer, 'mule.src').instruments);
    expect(new Set(got)).toEqual(new Set(['sample', 'synth']));
    expect(got).toEqual([...got].sort());
  });
});

describe('slots without sound', () => {
  const inst = (id: number, extra: object) => ({ id, name: 'a message', synthType: 'Sampler', volume: 0, ...extra }) as unknown as InstrumentConfig;
  const wav = (value: number) => ({ sample: { url: 'blob:x', audioBuffer: new Uint8Array(60).fill(value).buffer } });
  it('finds missing data, a muted placeholder and an all-zero sample, not a failed load', () => {
    const list = [inst(1, wav(3)), inst(2, {}), inst(3, { synthType: 'Synth' }), inst(4, wav(0)), inst(5, { synthType: 'Synth', loadError: 'x' }), inst(6, { synthType: 'TB303' })];
    expect([...soundlessSlotIds(list)]).toEqual([2, 3, 4]);
  });
  it('says nothing about a song without any real sample: its engine plays the slots', () => {
    expect(soundlessSlotIds([inst(1, {}), inst(2, { synthType: 'Synth' })]).size).toBe(0);
  });
});
