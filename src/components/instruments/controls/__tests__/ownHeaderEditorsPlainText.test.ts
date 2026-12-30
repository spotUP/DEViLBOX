/**
 * Owner 2026-12-30, of the layout chosen for the phone: the card titles and labels inside the editors that had a
 * header of their own are plain too ("Text", "Phonetic", "Sing", "Convert"), as CLAUDE.md asks of every panel:
 * no capitals, no letter spacing, nothing over medium weight, nothing under 9 px, and no synth name repeated in a
 * title. They read "SAM TEXT", "PHONETIC", "CONVERT", "DECTALK TEXT-TO-SPEECH", "SPEAK".
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const FILES = [
  'DECtalkControls', 'DubSirenControls', 'MelodicaControls', 'MusicLineControls', 'Odin2Controls', 'PinkTromboneControls',
  'SAMControls', 'SpaceLaserControls', 'SynareControls', 'TonewheelOrganControls', 'V2Controls', 'V2SpeechControls',
  'DX7Controls', 'VitalControls', 'SurgeControls', 'VSTBridgePanel',
];
const read = (name: string) => readFileSync(join(process.cwd(), 'src/components/instruments/controls', `${name}.tsx`), 'utf-8');

describe.each(FILES)('%s', (name) => {
  const text = read(name);
  it('has no class for capitals, letter spacing or a weight over medium, and no text under 9 px', () => {
    expect(text.match(/(?<![\w:-])(?:uppercase|tracking-[\w.[\]-]+|font-(?:bold|black|semibold|extrabold)|text-\[[1-8]px\])(?![\w-])/g) ?? []).toEqual([]);
  });
  it('writes no title or label in capitals', () => {
    // The device's own printed name in a drawn title block is its name, not a label.
    const shouted = [...text.matchAll(/>([A-Z][A-Z &/-]{3,})</g)].map((m) => m[1]).filter((t) => t !== 'SYNARE 3');
    expect(shouted).toEqual([]);
  });
});

it('SAM and DECtalk do not repeat their names in a card title, and the Speak button is the primary button', () => {
  expect(read('SAMControls')).toMatch(/<h3 [^>]*>Text<\/h3>/);
  expect(read('SAMControls')).not.toMatch(/SAM TEXT/i);
  const dectalk = read('DECtalkControls');
  expect(dectalk).toContain('Text to speech');
  expect(dectalk).not.toMatch(/DECtalk Text-to-Speech/i);
  // It was the compact (dark) button with the inverse (dark) text colour: dark on dark
  const speak = /<Button variant="(\w+)" data-dectalk-speak=""[\s\S]*?>/.exec(dectalk);
  expect(speak?.[1]).toBe('primary');
  expect(speak?.[0]).not.toContain('text-text-inverse');
});
