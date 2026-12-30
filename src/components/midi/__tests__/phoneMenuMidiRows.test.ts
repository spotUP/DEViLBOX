/**
 * Phone, 30 December 2026: in Menu > MIDI the rows "MIDI Controller Setup..." and "Controller Mapper..." were 20 px
 * high, the device selects 38 px, Prev / Next of the knob pages 20 px. The panel is the desktop dropdown shown in
 * place (`inline`); in that form every button and select in it is at least 44 px high.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('the MIDI panel inside the phone menu', () => {
  const source = readFileSync(join(__dirname, '..', 'MIDIToolbarDropdown.tsx'), 'utf8');
  const panel = source.slice(source.indexOf('const dropdownPanel'), source.indexOf('{/* Header (only in dropdown mode) */}'));
  const [inline, dropdown] = (/className=\{inline([\s\S]*?)\n\s*:\s*("[^"]*")/.exec(panel) ?? []).slice(1);

  it('gives every button and select finger height', () => {
    expect(inline).toContain('[&_button]:min-h-[44px]');
  });

  it('leaves the desktop dropdown as it was', () => {
    expect(dropdown).not.toContain('min-h-[44px]');
  });

  it('is what the phone menu shows', () => {
    expect(readFileSync(join(__dirname, '..', '..', 'layout', 'MobileMenu.tsx'), 'utf8')).toMatch(/<MIDIToolbarDropdown inline=\{true\}/);
  });
});
