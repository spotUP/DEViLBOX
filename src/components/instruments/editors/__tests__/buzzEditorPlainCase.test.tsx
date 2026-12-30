/**
 * The generic Buzz machine editor wrote its section title in bold capitals with the machine's name in it
 * ("JESKOLA TRILOK PARAMETERS", under an instrument row that names the machine already), its switch labels
 * and "TIP:" in capitals too, and V2's header button read "SPEECH". Panel type is plain case, at most medium.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { join } from 'node:path';
import { SectionHeader } from '../../shared/SectionHeader';

const read = (name: string) => readFileSync(join(process.cwd(), 'src/components/instruments/editors', name), 'utf-8');

afterEach(cleanup);

describe('plain case in the Buzz machine editor and V2\'s header', () => {
  // The shared section title was bold capitals with letter spacing in both sizes, in every editor that uses it
  it.each(['sm', 'lg'] as const)('a section title (%s) is written as typed: no capitals, bold or letter spacing', (size) => {
    render(<SectionHeader title="Amp Envelope" size={size} />);
    const title = screen.getByText('Amp Envelope');
    expect(title.className).not.toMatch(/uppercase|tracking-|font-bold|font-black/);
    expect(title.className).toContain('text-[11px]');
    expect(title.className).toContain('font-medium');
  });

  it('no editor types a section title in capitals or makes capitals of it', () => {
    const files = execSync("grep -rl '<SectionHeader' src --include=*.tsx", { encoding: 'utf-8' }).trim().split('\n')
      .filter((file) => !file.includes('__tests__'));
    expect(files.length).toBeGreaterThan(20);
    const shouting: string[] = [];
    for (const file of files) {
      const text = readFileSync(join(process.cwd(), file), 'utf-8');
      for (const tag of text.match(/<SectionHeader[^>]*>/g) ?? []) {
        if (/(?<!charAt\(0\))\.toUpperCase\(\)/.test(tag)) shouting.push(`${file}: ${tag}`);
        // A typed title of four letters or more all in capitals is a word, not an abbreviation (LFO, FM, EQ, PWM)
        const typed = /title="([^"]*)"/.exec(tag)?.[1] ?? '';
        if (typed.split(/[^A-Za-z]+/).some((word) => word.length >= 4 && word === word.toUpperCase())) shouting.push(`${file}: ${typed}`);
      }
    }
    expect(shouting).toEqual([]);
  });

  it('the Buzz machine editor titles its section "Parameters", without the machine\'s name', () => {
    const editor = read('BuzzmachineEditor.tsx');
    expect(editor).toContain('<SectionHeader tone="secondary" title="Parameters" />');
    expect(editor).not.toMatch(/uppercase|tracking-|font-bold|font-black|TIP:/);
  });

  it('V2\'s Speech button is not in capitals', () => {
    const line = read('InstrumentPresetManager.tsx').split('\n').find((text) => text.includes('>Speech</span>')) ?? '';
    expect(line).not.toBe('');
    expect(line).not.toMatch(/uppercase|font-bold/);
  });
});
