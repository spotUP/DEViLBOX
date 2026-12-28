/**
 * The Amiga Hybrid effect column as ProTracker writes one: a code and hex digits, typed by the usual keys, with accent and
 * slide of the acid note (command 0x12) as the marks of the flag columns. For every cell of every song of the folder the
 * shown code typed back gives the stored command and bytes, and the grid cell saves to the bytes of the file.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { installWasmNodeFetches } from '@lib/import/__tests__/helpers/dwNodeFetch';
import { songBuffer } from '@/engine/__tests__/workletHarness';
import { parseAmigaHybridFile } from '@/lib/import/formats/AmigaHybridParser';
import { HYBRID_CODE_ROWS, hybridAcidOfBytes, hybridAcidOfCell, hybridCommandsOfCell, hybridAcidWords, hybridClearedColumn, hybridCodeText, hybridIsKnob, hybridTypedCode, hybridTypedGrid } from '@/engine/amigahybrid/amigaHybridCommands';
import { hasTd3FlagColumns, td3StepFlags } from '@/engine/td3Step';
import { namedEffectDescription, namedEffectHelp, namedEffectText, namedEffectTexts } from '@/lib/tracker/namedEffectColumn';
import { resolveCellColumn } from '@/lib/tracker/cellHitTest';
import { computeCaretRect } from '@/lib/tracker/caretGeometry';

const DIR = 'public/data/songs/amiga-hybrid';
type Triple = { effTyp: number; eff: number; eff2: number };

/** Types `text` into an empty cell the way a person does: the code, then each digit where the grid shows it. */
function typeText(text: string): Triple | null {
  let cell: Triple | null = hybridTypedCode({}, 'effTyp', 0, text[0]);
  [...text.slice(1)].forEach((digit, i) => {
    cell = cell && hybridTypedCode(cell, i < 2 ? 'effParam' : 'effParam2', i % 2, digit);
  });
  return cell;
}

/** Types `text` in grid column `column` of `cell` through the function the pattern editor calls for each key. */
function typeInGrid(cell: Parameters<typeof hybridTypedGrid>[0], column: number, text: string): Parameters<typeof hybridTypedGrid>[0] {
  return [...text].reduce((now, key, i) => {
    const typed = i === 0 ? hybridTypedGrid(now, column, 'effTyp', 0, key) : hybridTypedGrid(now, column, i < 3 ? 'effParam' : 'effParam2', (i - 1) % 2, key);
    if (!typed || typeof typed === 'string') throw new Error(`${text}: key ${key} refused in grid column ${column}: ${typed}`);
    return { ...now, ...typed.patch };
  }, cell);
}

describe('the code of a command', () => {
  it('writes a ProTracker effect where the command is one, with two digits', () => {
    expect(hybridCodeText(0x17, 0, 0x0f)).toBe('A0F');
    expect(hybridCodeText(0x13, 0, 0x04)).toBe('104');
    expect(hybridCodeText(0x16, 0, 0x4c)).toBe('44C');
    expect(hybridCodeText(0x0c, 0, 0x10)).toBe('D10');
    expect(hybridCodeText(0x0d, 0, 6)).toBe('F06');
    expect(hybridCodeText(0x1a, 0, 3)).toBe('E63');
  });
  it('writes both bytes of a command that uses both, and of what the player would refuse', () => {
    expect(hybridCodeText(0x01, 0x02, 0x00)).toBe('U0200');
    expect(hybridCodeText(0x10, 0x0f, 0x40)).toBe('S0F40');
    expect(hybridCodeText(0x05, 4, 7)).toBe('00407');
    expect(hybridCodeText(0x17, 1, 0x0f)).toBe('A010F'); // a byte the player wants empty is shown, never dropped
    expect(hybridCodeText(0x1a, 0, 0x63)).toBe('E0063'); // not the E63 of three rounds
    expect(hybridCodeText(0x0f, 1, 2)).toBe('?0102');
    expect(hybridCodeText(0, 0, 9)).toBe('');
  });
  it('has one code per command, and every one is a key of the keyboard', () => {
    expect(new Set(HYBRID_CODE_ROWS.map((r) => r.code)).size).toBe(HYBRID_CODE_ROWS.length);
    expect(new Set(HYBRID_CODE_ROWS.map((r) => r.command)).size).toBe(HYBRID_CODE_ROWS.length);
    for (const row of HYBRID_CODE_ROWS) expect(row.code).toMatch(/^[0-9A-Z]$/);
  });
  it('gives the ProTracker commands of the player the ProTracker codes', () => {
    const code = (command: number): string => HYBRID_CODE_ROWS.find((r) => r.command === command)!.code;
    expect([0x05, 0x13, 0x14, 0x15, 0x16, 0x18, 0x19, 0x07, 0x0a, 0x17, 0x0b, 0x0c, 0x1a, 0x0d].map(code).join('')).toBe('012345689ABDEF');
  });
  it('is listed with its name in the format document the MCP help serves', () => {
    const doc = readFileSync('docs/formats/amiga-hybrid-effects.md', 'utf8');
    for (const row of HYBRID_CODE_ROWS) expect(doc).toContain(`\`${row.code}\` ${row.name} (0x${row.command.toString(16).toUpperCase().padStart(2, '0')})`);
  });
});

describe('typing in the column', () => {
  it('a code sets the command and keeps the digits; a digit needs a command', () => {
    expect(hybridTypedCode({ effTyp: 0x17, eff: 0, eff2: 0x0f }, 'effTyp', 0, 'k')).toEqual({ effTyp: 0x08, eff: 0, eff2: 0x0f });
    expect(hybridTypedCode({ effTyp: 0x01, eff: 2, eff2: 1 }, 'effTyp', 0, 'A')).toEqual({ effTyp: 0x17, eff: 0, eff2: 1 }); // two digits: the first byte is the player's empty one
    expect(hybridTypedCode({}, 'effParam', 0, '4')).toBeNull();
    expect(hybridTypedCode({ effTyp: 0x17 }, 'effTyp', 0, 'C')).toBeNull(); // no command has the code C
    expect(hybridTypedCode({ effTyp: 0x17 }, 'effParam2', 0, '4')).toBeNull(); // nothing is shown there
    expect(hybridTypedCode({ eff2: 9 }, 'effTyp', 0, 'A')).toEqual({ effTyp: 0x17, eff: 0, eff2: 0 }); // what a cleared command left does not come back
  });
  it('two digits go to the second byte, four to both', () => {
    expect(hybridTypedCode({ effTyp: 0x17 }, 'effParam', 0, 'f')).toEqual({ effTyp: 0x17, eff: 0, eff2: 0xf0 });
    expect(hybridTypedCode({ effTyp: 0x10, eff: 0, eff2: 0 }, 'effParam', 1, 'F')).toEqual({ effTyp: 0x10, eff: 0x0f, eff2: 0 });
    expect(hybridTypedCode({ effTyp: 0x10, eff: 0x0f, eff2: 0 }, 'effParam2', 0, '4')).toEqual({ effTyp: 0x10, eff: 0x0f, eff2: 0x40 });
    expect(hybridTypedCode({ effTyp: 0x1a, eff: 0, eff2: 2 }, 'effParam', 0, '9')).toEqual({ effTyp: 0x1a, eff: 0, eff2: 2 }); // the 6 of E6x is the code
    expect(hybridTypedCode({ effTyp: 0x1a, eff: 0, eff2: 2 }, 'effParam', 1, '5')).toEqual({ effTyp: 0x1a, eff: 0, eff2: 5 });
  });
  it('every command comes back from its own text, with every byte the player takes', () => {
    for (const { command, wide } of HYBRID_CODE_ROWS) {
      // a two-digit command has an empty first byte in every song the player loads (hy_validate.c); pattern loop counts to 15
      const bytes = wide ? [[0, 0], [0, 7], [0, 0xff], [0x12, 0x34], [0xff, 0]] : command === 0x1a ? [[0, 0], [0, 7], [0, 15]] : [[0, 0], [0, 7], [0, 0xff]];
      for (const [p1, p2] of bytes) expect(typeText(hybridCodeText(command, p1, p2)), `${command} ${p1} ${p2}`).toEqual({ effTyp: command, eff: p1, eff2: p2 });
    }
  });
});

describe('the cursor and the pointer on a cell', () => {
  const at = { charWidth: 10, totalNoteCols: 1, effectCols: 1, effectNotation: 'named' as const, hasAcid: true, hasProb: false, hasOrn: false };
  const effects = 10 * 3 + 4 + 4 + 10 * 2 + 4 + 10 * 2 + 4; // note, instrument, volume
  it('the code, the first two digits, the last two, then the marks', () => {
    const hit = (x: number): string => { const h = resolveCellColumn({ ...at, localX: effects + x } as never); return `${h.columnType}${h.digitIndex}`; };
    expect([5, 15, 25, 35, 45, 56, 70].map(hit)).toEqual(['effTyp0', 'effParam0', 'effParam1', 'effParam20', 'effParam21', 'flag10', 'flag20']);
  });
  it('the caret stands on the digit the pointer finds', () => {
    const caret = (columnType: string, digitIndex: number): number => computeCaretRect({ ...at, noteCols: 1, noteColumnIndex: 0, columnType, digitIndex } as never).offX - effects;
    expect([caret('effTyp', 0), caret('effParam', 0), caret('effParam', 1), caret('effParam2', 0), caret('effParam2', 1), caret('flag1', 0), caret('flag2', 0)])
      .toEqual([0, 10, 20, 30, 40, 54, 68]);
  });
});

describe('accent and slide marks', () => {
  it('are command 0x12 of the file, and only that', () => {
    expect([1, 2, 3].map((v) => hybridAcidOfBytes(0x12, 0, v))).toEqual([1, 2, 3]);
    expect(hybridAcidOfBytes(0x12, 0, 0)).toBe(0); // an acid note without a mark stays the command Q00
    expect(hybridAcidOfBytes(0x17, 0, 1)).toBe(0);
    expect(hybridAcidOfCell({ flag1: 1, flag2: 2 })).toBe(3);
    expect(hybridAcidOfCell({ flag2: 1 })).toBe(1); // any column takes any mark, as on a DB303 track
    expect(hybridAcidOfCell({ flag1: 0, flag2: 0 })).toBe(0);
    expect(hybridAcidOfCell({ flag1: 1, effTyp: 0x17 })).toBe(1); // the marks go to an extra command
    expect(hybridCommandsOfCell({ flag1: 1, effTyp: 0x17, eff2: 4 }, 0)).toBeNull();
    expect(hybridCommandsOfCell({ flag1: 1, effTyp: 0x17, eff2: 4 }, 1)).toEqual([0x17, 0, 4, 0x12, 0, 0, 1]);
    const full = { effTyp: 0x17, eff2: 4, effTyp3: 0x10, eff3: 1, eff4: 2, effTyp5: 0x10, eff5: 2, eff6: 2, effTyp7: 0x10, eff7: 3, eff8: 2 };
    expect(hybridCommandsOfCell(full, 3)).toHaveLength(15);
    expect(hybridAcidOfCell({ ...full, flag1: 1 })).toBeNull(); // four commands: not saved, never dropped from the grid
    expect(hybridAcidOfCell({ flag3: 3 })).toBeNull(); // the player has no mute
    expect(hybridAcidWords({ flag1: 1, flag2: 2 })).toBe('Accent and Slide');
  });
});

describe('the songs of the folder', () => {
  let restoreFetch = (): void => {};
  let marks = 0;
  beforeAll(() => { restoreFetch = installWasmNodeFetches([['amiga-hybrid', 'AmigaHybrid']]); });
  afterAll(() => restoreFetch());

  for (const name of readdirSync(DIR).filter((f) => f.endsWith('.hyb'))) {
    it(`${name}: every cell types back to its command and saves to its bytes`, async () => {
      const song = await parseAmigaHybridFile(songBuffer(`${DIR}/${name}`), name);
      const file = new Uint8Array(song.uadeEditableFileData!);
      const layout = song.uadePatternLayout!;
      const used = new Set<string>();
      song.patterns.forEach((pattern, p) => pattern.channels.forEach((channel, c) => {
        expect(hasTd3FlagColumns(channel.rows[0])).toBe(true); // the marks are drawn on every track
        const texts = namedEffectTexts(channel)!;
        channel.rows.forEach((cell, r) => {
          const at = layout.getCellFileOffset!(p, r, c);
          const stored = file.slice(at, at + layout.bytesPerCell);
          // the grid cell is the cell of the file: nothing of the stored command is lost on the way in and out
          expect([...layout.encodeCell(cell, new Uint8Array(layout.bytesPerCell))], `${name} ${p}:${r}:${c}`).toEqual([...stored]);
          const flags = td3StepFlags(cell.flag1, cell.flag2);
          if (flags.accent || flags.slide) {
            marks++;
            expect(cell.effTyp).toBe(0); // shown as marks, not also as a command
            expect(namedEffectText(channel, r)).toBe('');
            expect(namedEffectHelp(channel, r, song.instruments)).toBe(flags.accent && flags.slide ? 'Accent and Slide' : flags.accent ? 'Accent' : 'Slide');
            expect(namedEffectDescription(channel, r, 'flag1')?.name).toBe(namedEffectHelp(channel, r, song.instruments));
            // marks beside a command: this file has no room for extra commands, so the stored cell stays and the grid keeps both
            expect([...layout.encodeCell({ ...cell, effTyp: 0x17, eff2: 4 }, stored)]).toEqual([...stored]);
          }
          if (!cell.effTyp && !cell.eff) return;
          const text = namedEffectText(channel, r);
          used.add(text[0]);
          expect(text).toMatch(/^[0-9A-Z][0-9A-F]{2}([0-9A-F]{2})?$/); // a command of the table, never "?"
          expect(typeText(text), `${name} ${p}:${r}:${c} ${text}`).toEqual({ effTyp: cell.effTyp, eff: cell.eff, eff2: cell.eff2 });
          // Column 0 of the grid is the knob column, column 1 the effect column: the code stands in one of them, and there the
          // hover names it and the keys of the editor give the cell of the song back, volume and marks included.
          const column = hybridIsKnob(cell.effTyp) ? 0 : 1;
          expect(texts.map((t) => t[r])).toEqual(column === 0 ? [text, ''] : ['', text]);
          expect(namedEffectDescription(channel, r, 'effTyp', column)?.command).toBe(text);
          expect(typeInGrid({ ...cell, ...hybridClearedColumn(0) }, column, text), `${name} ${p}:${r}:${c} ${text} in the grid`).toEqual(cell);
        });
      }));
      console.info(`[hybrid codes] ${name}: codes used ${[...used].sort().join(' ') || 'none'}`);
    });
  }

  it('hold acid notes, so the marks above were tested', () => { expect(marks).toBeGreaterThan(0); });
});
