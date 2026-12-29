/**
 * The effect column written by name (effectNotation 'named', Amiga Hybrid): the words of a cell, the way a typed value
 * finds its byte, and the file: every song of the folder loads and saves to the same bytes.
 */
import { readdirSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { installWasmNodeFetches } from '@lib/import/__tests__/helpers/dwNodeFetch';
import { songBuffer } from '@/engine/__tests__/workletHarness';
import { parseAmigaHybridFile } from '@/lib/import/formats/AmigaHybridParser';
import { exportAmigaHybrid } from '@/lib/export/AmigaHybridExporter';
import {
  hybridCellText, hybridCommandChoices, hybridCommandWords, hybridFieldValue, hybridTypedValue, withHybridFieldValue,
} from '@/engine/amigahybrid/amigaHybridCommands';
import { NAMED_EFFECT_CHARS, effectCellChars, emptyEffectText } from '@/lib/tracker/effectNotation';
import { namedEffectDescription, namedEffectHelp, namedEffectTexts, namedKnobReading } from '@/lib/tracker/namedEffectColumn';
import { hybridIsKnob } from '@/engine/amigahybrid/amigaHybridCommands';
import { useTrackerStore } from '@/stores/useTrackerStore';

const DIR = 'public/data/songs/amiga-hybrid';
const PATCH = { kind: 1 as const, period: 124 };
/** Room of a list row: the words are the hover help and the command list, the grid shows the code (hybridCodeColumn.test.ts). */
const WORDS_CHARS = 28;
const text = (command: number, p1: number, p2: number): string => hybridCellText(hybridCommandWords(command, p1, p2, PATCH), WORDS_CHARS);

describe('words of a named command cell', () => {
  it('names the command and gives its values as numbers', () => {
    expect(text(0x04, 4, 12)).toBe('Vibrato 4 12');
    expect(text(0x01, 0x02, 0x00)).toBe('Slide Up 512'); // p1 and p2 are one number
    expect(text(0x1a, 0, 0)).toBe('Pattern Loop Start');
    expect(text(0x1a, 0, 3)).toBe('Pattern Loop 3 times');
    expect(text(0x12, 0, 3)).toBe('Acid Note Accent and Slide');
    expect(text(0x16, 0, 0x4c)).toBe('ProTracker Vibrato 4 12');
  });

  it('says unknown for what the player does not know, and nothing for an empty cell', () => {
    expect(text(0x0f, 1, 2)).toBe('Unknown Command 0F 01 02');
    expect(text(0x10, 0x7f, 5)).toBe('Unknown Knob 127 5');
    expect(text(0x11, 0x7f, 0xff)).toBe('Slide Unknown Knob 127 -1');
    expect(text(0, 0, 0)).toBe('');
    expect(text(0, 0, 9)).toBe(''); // what a cleared command leaves in the second value
  });

  it('cuts a long name, never the value', () => {
    const cut = hybridCellText({ name: 'A Very Long Name of a Knob That Does Not Fit', value: '1.25 kHz' }, WORDS_CHARS);
    expect(cut.length).toBeLessThanOrEqual(WORDS_CHARS);
    expect(cut.endsWith('.. 1.25 kHz')).toBe(true);
  });

  it('every knob of every instrument kind has a name and takes back the value text it shows', () => {
    for (const kind of [0, 1, 2] as const) {
      const choices = hybridCommandChoices({ kind, period: 124 });
      expect(new Set(choices.map((c) => `${c.group}/${c.name}`)).size).toBe(choices.length); // no two rows of the list read the same
      for (const choice of choices) {
        expect(choice.name).not.toBe('');
        for (const field of choice.fields) {
          const values = field.max - field.min > 255 ? [field.min, field.max] : Array.from({ length: field.max - field.min + 1 }, (_, i) => field.min + i);
          for (const v of values) {
            const typed = hybridTypedValue(field, field.text(v));
            expect(typed, `${choice.name} ${field.label} ${field.text(v)}`).not.toBeNull();
            expect(field.text(typed as number)).toBe(field.text(v));
            const [p1, p2] = withHybridFieldValue(field, v, choice.parameter ?? 0, 0);
            expect(hybridFieldValue(field, p1, p2)).toBe(v);
            if (choice.parameter !== undefined) expect(p1).toBe(choice.parameter); // the value never moves the knob number
          }
        }
      }
    }
  });

  it('a typed value: a plain number is held in the range, a word that is no value is refused', () => {
    const rate = hybridCommandChoices(PATCH).find((c) => c.name === 'Vibrato')!.fields[0];
    expect(hybridTypedValue(rate, '300')).toBe(255);
    expect(hybridTypedValue(rate, 'fast')).toBeNull();
    const acid = hybridCommandChoices(PATCH).find((c) => c.name === 'Acid Note')!.fields[0];
    expect(hybridTypedValue(acid, 'sli')).toBe(2);
    expect(hybridTypedValue(acid, 'accent')).toBe(1);
  });
});

describe('the named notation beside the other two', () => {
  it('is a cell of five characters; the hex notations keep their width', () => {
    expect(effectCellChars('named')).toBe(NAMED_EFFECT_CHARS);
    expect(NAMED_EFFECT_CHARS).toBe(5);
    expect(emptyEffectText('named')).toBe('.....');
    expect(effectCellChars('tracker')).toBe(3);
    expect(effectCellChars('furnace')).toBe(4);
    expect(emptyEffectText('tracker')).toBe('...');
  });
  it('gives no named text for a channel of another notation', () => {
    const rows = [{ note: 0, instrument: 0, volume: 0, effTyp: 4, eff: 0x12, effTyp2: 0, eff2: 0 }];
    expect(namedEffectTexts({ rows } as never)).toBeUndefined();
    expect(namedEffectTexts({ rows, channelMeta: { effectNotation: 'furnace' } } as never)).toBeUndefined();
    expect(namedEffectDescription({ rows } as never, 0)).toBeNull();
  });
});

describe('the songs of the folder', () => {
  let restoreFetch = (): void => {};
  beforeAll(() => { restoreFetch = installWasmNodeFetches([['amiga-hybrid', 'AmigaHybrid']]); });
  afterAll(() => restoreFetch());

  it('awake.hyb: a knob in a pattern without an instrument is named by the instrument the track still has (owner 2026-12-29: "unknown knob")', async () => {
    const song = await parseAmigaHybridFile(songBuffer(`${DIR}/awake.hyb`), 'awake.hyb');
    useTrackerStore.getState().loadPatterns(song.patterns, song.songPositions);
    const { patterns } = useTrackerStore.getState();
    let carried = 0;
    for (const pattern of patterns) for (const channel of pattern.channels) channel.rows.forEach((cell, row) => {
      if (!hybridIsKnob(cell.effTyp ?? 0)) return;
      if (!channel.rows.slice(0, row + 1).some((above) => above.instrument)) carried++;
      expect(namedEffectHelp(channel, row, song.instruments)).not.toMatch(/Unknown Knob/);
    });
    expect(carried).toBeGreaterThan(5000);
  });

  it('awake.hyb: the bar of the vowel knob reads as the command of its row, and as the knob shows a held value', async () => {
    const song = await parseAmigaHybridFile(songBuffer(`${DIR}/awake.hyb`), 'awake.hyb');
    useTrackerStore.getState().loadPatterns(song.patterns, song.songPositions);
    let commands = 0, held = 0;
    for (const pattern of useTrackerStore.getState().patterns) for (const channel of pattern.channels.slice(5, 8)) channel.rows.forEach((cell, row) => {
      const help = hybridIsKnob(cell.effTyp ?? 0) ? namedEffectHelp(channel, row, song.instruments) : '';
      if (/Vowel /.test(help) && !/Vowel (Amount|Envelope|Low)/.test(help)) {
        const reading = namedKnobReading(channel, row, 'vowel', null, song.instruments)!;
        expect(`${reading.name} ${reading.value}`).toBe(help.split(', ')[0]);
        commands++;
      } else if (namedKnobReading(channel, row, 'vowel', null, song.instruments) === null && namedKnobReading(channel, row, 'vowel', 1, song.instruments)) {
        // A row that holds the knob: from the first instrument of these tracks on, every row of awake.hyb has a command
        // (measured 2026-12-29: no empty row with a known instrument), so a held row is one with another command.
        expect(namedKnobReading(channel, row, 'vowel', 1, song.instruments)).toEqual({ name: 'Vowel', value: 'U' });
        expect(namedKnobReading(channel, row, 'vowel', 0, song.instruments)).toEqual({ name: 'Vowel', value: 'A' });
        held++;
      }
    });
    expect(commands).toBeGreaterThan(100);
    expect(held).toBeGreaterThanOrEqual(77); // the 14 + 17 + 46 rows of tracks 6 to 8 with a command that is no knob
  });

  for (const name of readdirSync(DIR).filter((f) => f.endsWith('.hyb'))) {
    it(`${name}: one named column, a text for every command, the same bytes after load and save`, async () => {
      const original = new Uint8Array(songBuffer(`${DIR}/${name}`));
      const song = await parseAmigaHybridFile(songBuffer(`${DIR}/${name}`), name);
      let commands = 0, unknown = 0;
      for (const pattern of song.patterns) {
        for (const channel of pattern.channels) {
          expect(channel.channelMeta?.effectNotation).toBe('named');
          expect(channel.channelMeta?.effectCols).toBe(1);
          const texts = namedEffectTexts(channel)!;
          channel.rows.forEach((cell, row) => {
            // The knob column, then the one effect column: a row shows its command in one of them.
            const shown = texts.map((column) => column[row]);
            expect(shown).toHaveLength(2);
            shown.forEach((text) => expect(text.length).toBeLessThanOrEqual(NAMED_EFFECT_CHARS));
            if (!cell.effTyp) { expect(shown.join('')).toBe(''); return; }
            const knob = hybridIsKnob(cell.effTyp);
            expect(shown.map(Boolean)).toEqual([knob, !knob]);
            commands++;
            const full = namedEffectHelp(channel, row, song.instruments);
            expect(full).not.toBe('');
            expect(full).not.toMatch(/^Unknown Command/); // the songs of the folder hold commands of the player only
            if (/Unknown Knob/.test(full)) unknown++;
            expect(namedEffectDescription(channel, row, 'effTyp', knob ? 0 : 1)?.name).toBeTruthy();
          });
        }
      }
      console.info(`[named column] ${name}: ${commands} commands, ${unknown} knob cells shown as unknown`);
      const saved = (await exportAmigaHybrid(song)).data;
      expect(Buffer.from(saved).equals(Buffer.from(original))).toBe(true);
    });
  }
});
