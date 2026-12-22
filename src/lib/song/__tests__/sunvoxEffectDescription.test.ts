/** Hovering a SunVox effect column named an XM effect: the controller number was read as an XM effect type. */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { sunVoxDescribeCell } from '../sunvoxEffectDescription';

const cell = (ccee: number, xxyy: number, more = {}) => ({ effTyp: ccee >> 8, eff: ccee & 0xff, effTyp2: xxyy >> 8, eff2: xxyy & 0xff, ...more });

describe('SunVox effect column hover text', () => {
  it('names the SunVox command, not an XM effect', () => {
    expect(sunVoxDescribeCell(cell(0x0008, 0x0407))).toMatchObject({ command: '0008 0407', name: 'Arpeggio', value: '+4 and +7 semitones' });
    expect(sunVoxDescribeCell(cell(0x000f, 0x0006))?.value).toBe('6 ticks per line');
    expect(sunVoxDescribeCell(cell(0x000f, 0x0020))?.value).toBe('32 BPM');
    expect(sunVoxDescribeCell(cell(0x0300, 0x4000, { instrument: 5 }))).toMatchObject({ name: 'Controller 3', meaning: 'Sets controller 3 of module 05.' });
    expect(sunVoxDescribeCell(cell(0x0300, 0x4000, { instrument: 5, note: 49 }))?.meaning).toContain('the note on this track');
    expect(sunVoxDescribeCell(cell(0x0302, 0x0010))?.name).toBe('Controller 3 + Pitch Slide Down');
    expect(sunVoxDescribeCell(cell(0, 0))).toBeNull();
  });

  it('does not guess an effect it has no description for', () => {
    expect(sunVoxDescribeCell(cell(0x0099, 1))?.meaning).toContain('no description');
  });

  it('is what the pattern grid asks for on hover while a SunVox song is loaded', () => {
    const source = readFileSync('src/components/tracker/PatternEditorCanvas.tsx', 'utf8');
    expect(source).toContain('sunvoxFileData ? sunVoxDescribeCell');
    expect(source).toMatch(/useEffectCellHover\([^;]*songHoverDescriber/);
  });
});
