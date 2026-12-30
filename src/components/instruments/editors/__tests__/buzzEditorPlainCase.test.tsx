/**
 * The generic Buzz machine editor wrote its section title in bold capitals with the machine's name in it
 * ("JESKOLA TRILOK PARAMETERS", under an instrument row that names the machine already), its switch labels
 * and "TIP:" in capitals too, and V2's header button read "SPEECH". Panel type is plain case, at most medium.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SectionHeader } from '../../shared/SectionHeader';

const read = (name: string) => readFileSync(join(process.cwd(), 'src/components/instruments/editors', name), 'utf-8');

afterEach(cleanup);

describe('plain case in the Buzz machine editor and V2\'s header', () => {
  it('a section title asked for in plain case is not in capitals, bold or spaced', () => {
    render(<SectionHeader title="Parameters" plainCase />);
    const title = screen.getByText('Parameters');
    expect(title.className).not.toMatch(/uppercase|tracking-|font-bold|font-black/);
    expect(title.className).toContain('text-[11px]');
    expect(title.className).toContain('font-medium');
  });

  it('the Buzz machine editor titles its section "Parameters", without the machine\'s name', () => {
    const editor = read('BuzzmachineEditor.tsx');
    expect(editor).toContain('<SectionHeader tone="secondary" title="Parameters" plainCase />');
    expect(editor).not.toMatch(/uppercase|tracking-|font-bold|font-black|TIP:/);
  });

  it('V2\'s Speech button is not in capitals', () => {
    const line = read('InstrumentPresetManager.tsx').split('\n').find((text) => text.includes('>Speech</span>')) ?? '';
    expect(line).not.toBe('');
    expect(line).not.toMatch(/uppercase|font-bold/);
  });
});
