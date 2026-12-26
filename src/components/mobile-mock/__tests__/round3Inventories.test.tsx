/**
 * The round 3 mock screens against the real views: every listed control is a real one (its anchor text stands in
 * the real file), every listed control with a place is drawn, and the lists that have a source of truth in the
 * real code (dub moves, channel moves, Auto Dub moves, song fields, context menus, help tabs) equal it both ways.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import React from 'react';
import { describe, expect, it } from 'vitest';
import { clientMarkup } from './clientMarkup';
import { SONG_INFO_FIELDS } from '@/lib/song/songInfo';
import { ControlPage } from '../ControlPages';
import { ArrangementMock, DubDeckMock, HelpMock, PianoRollMock, SaveMock, SongInformationMock } from '../Round3Mocks';
import {
  ARRANGEMENT_CONTROLS, ARRANGEMENT_PAGES, AUTO_DUB_MOVES, DUB_CHANNEL_OPS, DUB_DECK_CONTROLS, DUB_MOVES, DUB_PAGES, HELP_CONTROLS, HELP_PAGES,
  MATRIX_MENU, ORDER_MENU, PIANO_ROLL_CONTROLS, REAL_CONTROL_TAGS, SAVE_CONTROLS, SONG_FIELDS, SONG_INFORMATION_CONTROLS, placedCount,
  type MockPage, type ViewControl,
} from '../round3Inventories';

const SRC = resolve(__dirname, '../../..');
const real = (file: string): string => readFileSync(resolve(SRC, 'components', file), 'utf8');
const all = (source: string, pattern: RegExp): string[] => Array.from(source.matchAll(pattern), (m) => m[1]);
const sorted = (list: readonly string[]): string[] => [...list].sort();
const MAIN: readonly MockPage[] = [{ id: 'main', label: 'Main' }];

const SCREENS: ReadonlyArray<{ name: string; controls: readonly ViewControl[]; pages: readonly MockPage[]; Mock: React.FC; placed: number; total: number }> = [
  { name: 'dub deck', controls: DUB_DECK_CONTROLS, pages: DUB_PAGES, Mock: DubDeckMock, placed: 148, total: 155 },
  { name: 'piano roll', controls: PIANO_ROLL_CONTROLS, pages: MAIN, Mock: PianoRollMock, placed: 8, total: 8 },
  { name: 'arrangement', controls: ARRANGEMENT_CONTROLS, pages: ARRANGEMENT_PAGES, Mock: ArrangementMock, placed: 34, total: 34 },
  { name: 'song information', controls: SONG_INFORMATION_CONTROLS, pages: MAIN, Mock: SongInformationMock, placed: 30, total: 30 },
  { name: 'help', controls: HELP_CONTROLS, pages: HELP_PAGES, Mock: HelpMock, placed: 14, total: 15 },
  { name: 'save', controls: SAVE_CONTROLS, pages: MAIN, Mock: SaveMock, placed: 22, total: 25 },
];

describe.each(SCREENS)('round 3 mock: $name', ({ controls, pages, Mock, placed, total }) => {
  it('lists each control once, with a real anchor', () => {
    expect(new Set(controls.map((c) => c.id)).size).toBe(controls.length);
    const missing = controls.filter((c) => !real(c.file).includes(c.anchor)).map((c) => `${c.id}: "${c.anchor}" not in ${c.file}`);
    expect(missing).toEqual([]);
  });

  it('draws every control that has a place, and no other', () => {
    const pageIds = [...pages.map((p) => p.id), 'pinned'];
    const drawn = pageIds.flatMap((page) => all(clientMarkup(<ControlPage controls={controls} page={page} />), /data-control="([^"]+)"/g));
    const tabs = controls.filter((c) => c.kind === 'tab');
    expect(tabs.filter((c) => !pages.some((p) => p.id === c.page)).map((c) => c.id)).toEqual([]);
    expect(sorted(drawn)).toEqual(sorted(controls.filter((c) => !c.notApplicable && c.kind !== 'tab').map((c) => c.id)));
    expect(controls.filter((c) => c.notApplicable !== undefined && c.notApplicable.length < 20).map((c) => c.id)).toEqual([]);
    expect(placedCount(controls)).toEqual({ placed, total });
  });

  it('renders as a screen', () => {
    expect(clientMarkup(<Mock />)).toContain('data-control=');
  });
});

describe('round 3 lists against their source in the real code', () => {
  const deck = real('dub/DubDeckStrip.tsx');

  it('has every move pad of the dub deck', () => {
    const table = deck.slice(deck.indexOf('const GLOBAL_MOVES'));
    const realMoves = all(table.slice(0, table.indexOf('\n];')), /moveId: '([^']+)'/g);
    expect(realMoves.length).toBeGreaterThan(30);
    expect(sorted(DUB_MOVES.map((m) => m.id))).toEqual(sorted(realMoves));
  });

  it('has every channel move', () => {
    expect(sorted(DUB_CHANNEL_OPS.map((o) => o.id))).toEqual(sorted(all(real('dub/channelOps.ts'), /moveId: '([^']+)'/g)));
  });

  it('has every move Auto Dub may fire', () => {
    const engine = readFileSync(resolve(SRC, 'engine/dub/AutoDub.ts'), 'utf8');
    const rules = engine.slice(0, engine.indexOf('export const AUTO_DUB_RULE_MOVES'));
    expect(sorted(AUTO_DUB_MOVES)).toEqual(sorted(Array.from(new Set(all(rules, /moveId: '([^']+)'/g)))));
  });

  it('has the four tabs of the deck', () => {
    expect(deck).toContain("(['perform', 'eq', 'bus', 'school'] as const)");
  });

  it('has every song information field', () => {
    expect(SONG_FIELDS.map((f) => `${f.key}|${f.label}|${Boolean(f.multiline)}`)).toEqual(SONG_INFO_FIELDS.map((f) => `${String(f.key)}|${f.label}|${Boolean(f.multiline)}`));
  });

  it('has every entry of the two arrangement menus', () => {
    expect(sorted(ORDER_MENU.map((m) => m.id))).toEqual(sorted(all(real('arrangement/PatternOrderSidebar.tsx'), /\bid: '([^']+)'/g)));
    expect(sorted(MATRIX_MENU.map((m) => m.id))).toEqual(sorted(all(real('arrangement/PatternMatrix.tsx'), /\bid: '([^']+)'/g)));
  });

  it('has every help tab', () => {
    expect(sorted(HELP_PAGES.map((p) => p.id))).toEqual(sorted(Array.from(new Set(all(real('help/HelpModal.tsx'), /setActiveTab\('([^']+)'\)/g)))));
  });

  it('notices when a real view gains or loses a control', () => {
    const files = Array.from(new Set(SCREENS.flatMap((s) => s.controls.map((c) => c.file)))).filter((f) => f.endsWith('.tsx') && f !== 'layout/MainMenu.tsx');
    expect(sorted(files)).toEqual(sorted(Object.keys(REAL_CONTROL_TAGS)));
    const counts = Object.fromEntries(files.map((f) => [f, all(real(f), /<(Button|Fader|CustomSelect|Knob|Toggle|input|button|select|textarea|canvas)\b/g).length]));
    expect(counts).toEqual(REAL_CONTROL_TAGS);
  });
});
