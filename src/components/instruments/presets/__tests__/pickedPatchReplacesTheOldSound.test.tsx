/**
 * Regression, 31 December 2026: a pick in the preset list of a synth with shipped patches made no step of undo, so the
 * sound before it was gone; "Surge Init" (and Helm's, and OB-Xf's) after a shipped patch left that patch in the
 * instrument; and a Helm patch without modulations kept those of the patch before. With the real stores and the shipped
 * archives; the audio engine is a stand-in that records what reaches the synth.
 *
 * The instrument editor hands a pick to updateInstrumentRealtime, which writes the store a frame later and rebuilt no
 * synth for a value that goes away: there undo found nothing, and the modulations of the old patch went on sounding.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { InstrumentConfig, SynthType } from '@typedefs/instrument';

const heard = vi.hoisted(() => ({ rebuilt: 0 }));
const synth = { setParameter: vi.fn(), sendCommand: vi.fn(async () => true) };
vi.mock('@engine/ToneEngine', () => {
  const engine: object = new Proxy({}, {
    get: (_t, name) => name === 'instancesOf' ? () => [synth]
      : name === 'invalidateInstrument' ? () => { heard.rebuilt++; }
      : name === 'instruments' ? new Map()
      : name === 'then' ? undefined
      : () => undefined,
  });
  return { getToneEngine: () => engine, ToneEngine: { getInstance: () => engine } };
});
const errors: string[] = [];
vi.mock('@stores/useNotificationStore', () => ({ notify: { error: (m: string) => { errors.push(m); }, success: () => {}, warning: () => {}, info: () => {} } }));

import { PresetDropdown } from '../PresetDropdown';
import { useHistoryStore } from '@stores/useHistoryStore';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useTrackerStore } from '@stores/useTrackerStore';

const now = () => useInstrumentStore.getState().instruments.find((i) => i.id === 1)!;
const parameters = () => JSON.parse(JSON.stringify(now().parameters ?? {})) as Record<string, unknown>;
const mods = () => Object.keys(parameters()).filter((key) => key.startsWith('mod:'));

beforeEach(() => {
  vi.stubGlobal('fetch', async (url: string) => new Response(new Uint8Array(readFileSync(resolve(process.cwd(), 'public', `.${decodeURIComponent(url)}`)))));
  useHistoryStore.getState().clearHistory();
  heard.rebuilt = 0;
  errors.length = 0;
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

type Path = 'updateInstrument' | 'updateInstrumentRealtime';
const start = (synthType: SynthType, own: Record<string, unknown>, path: Path = 'updateInstrument') => {
  useInstrumentStore.setState({ instruments: [{ id: 1, name: 'Mine', type: 'synth', synthType, volume: -12, pan: 0, effects: [], parameters: own } as unknown as InstrumentConfig] });
  render(<PresetDropdown synthType={synthType} instrumentId={1} currentPresetName="Mine" onChange={(updates) => useInstrumentStore.getState()[path](1, updates)} />);
};
const isOpen = () => screen.queryByText(/Presets \(\d+\)/) !== null;
async function pick(name: string, group?: string) {
  const before = now().name;
  if (!isOpen()) fireEvent.click(screen.getAllByRole('button')[0]);
  if (group) {
    const header = () => screen.getAllByRole('button').find((b) => b.getAttribute('aria-expanded') !== null && b.textContent?.startsWith(group));
    await waitFor(() => expect(header()).toBeTruthy());
    if (header()!.getAttribute('aria-expanded') === 'false') fireEvent.click(header()!);
  }
  fireEvent.click(screen.getByText(name));
  await waitFor(() => expect([now().name === before, errors]).toEqual([false, []]), { timeout: 20000 });
}

describe.each<Path>(['updateInstrument', 'updateInstrumentRealtime'])('through %s', (path) => {
  describe.each<[SynthType, string, Record<string, unknown>, [group: string, name: string], [group: string, name: string]]>([
    ['Surge', 'Surge Init', { knobs: { 5: 0.25 } }, ['Basses', 'Attacky'], ['Winds', 'Clarinet']],
    ['Helm', 'Helm Init', { cutoff: 50 }, ['Arp', 'MT On the Run'], ['Percussion', 'SF Kick 2']],
    ['OBXf', 'OBXf Init', { FilterCutoff: 0.25 }, ['Bells', 'Inharm Bella'], ['Winds', 'Flute']],
  ])('a shipped patch picked for %s', (synthType, init, own, [group, name], [group2, name2]) => {
    it('is stored under its name; undo brings back the sound before it, redo the patch', async () => {
      start(synthType, own, path);
      await pick(name, group);
      expect(now().name).toBe(name);
      const patch = parameters();
      expect(patch).not.toMatchObject(own);
      expect(useHistoryStore.getState().getUndoCount()).toBe(1);

      await pick(name2, group2);
      const second = parameters();
      expect(second).not.toEqual(patch);

      useTrackerStore.getState().undoEdit();
      expect([now().name, parameters()]).toEqual([name, patch]);
      const rebuilt = heard.rebuilt;
      useTrackerStore.getState().undoEdit();
      expect([now().name, parameters()]).toEqual(['Mine', own]);
      expect(heard.rebuilt, 'the running synth goes back too').toBeGreaterThan(rebuilt);
      useTrackerStore.getState().redoEdit();
      useTrackerStore.getState().redoEdit();
      expect([now().name, parameters()]).toEqual([name2, second]);
    }, 60000);

    it(`"${init}" after it leaves nothing of it, and is a step of undo too`, async () => {
      start(synthType, {}, path);
      await pick(name, group);
      const patch = parameters();
      const rebuilt = heard.rebuilt;
      await pick(init);
      expect(heard.rebuilt, 'the running synth forgets the patch').toBeGreaterThan(rebuilt);
      expect(parameters()).toEqual({});
      useTrackerStore.getState().undoEdit();
      expect(parameters()).toEqual(patch);
    }, 60000);
  });
});

it('a Helm patch takes the place of the modulations of the one before', async () => {
  start('Helm', { 'mod:pitch_wheel>arp_gate': 0.5 }, 'updateInstrumentRealtime');
  await pick('MT On the Run', 'Arp');
  expect(heard.rebuilt, 'the running synth drops the old one').toBeGreaterThan(0);
  expect(mods().length).toBeGreaterThan(0);
  expect(mods()).not.toContain('mod:pitch_wheel>arp_gate');
}, 60000);

it('a panel whose edits the store does not hold yet makes no step of undo', async () => {
  useInstrumentStore.setState({ instruments: [{ id: 1, name: 'Mine', type: 'synth', synthType: 'Helm', volume: -12, pan: 0, effects: [], parameters: {} } as unknown as InstrumentConfig] });
  const onChange = vi.fn();
  render(<PresetDropdown synthType="Helm" instrumentId={1} currentPresetName="Mine" onChange={onChange} />);
  fireEvent.click(screen.getAllByRole('button')[0]);
  fireEvent.click(screen.getByText('Helm Init'));
  expect(onChange).toHaveBeenCalledTimes(1);
  expect(useHistoryStore.getState().getUndoCount()).toBe(0);
});
