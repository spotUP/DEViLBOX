/**
 * The New Song templates are real songs with their notes cleared. They must carry no source song's title,
 * message or author names, and a note typed into the Klystrack template must sound.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { loadKlysNodeHost } from '@/engine/__tests__/helpers/klysNodeHost';

const text = (path: string): string => Buffer.from(readFileSync(path)).toString('latin1');

describe('New Song templates', () => {
  it('Klystrack: no borrowed title or message, and a typed note on each channel sounds', async () => {
    const kt = readFileSync('public/templates/klystrack.kt');
    expect(text('public/templates/klystrack.kt')).not.toMatch(/Ocean Loader|Peter Clarke|llyode/);
    const host = await loadKlysNodeHost();
    host.load(new Uint8Array(kt));
    expect(host.renderPeak(44100)).toBe(0);
    for (const pat of [0, 1, 86]) { // the patterns channels 1-3 play at row 0
      host.load(new Uint8Array(kt));
      host.setStep(pat, 0, 48, 0, 0, 0xff, 0);
      expect(host.renderPeak(44100)).toBeGreaterThan(0.01);
    }
  });

  it('Klystrack: every channel has its own pattern at row 0, so a note typed on any channel has a step (KLYS-NEWSONG-SILENT-PATTERN)', async () => {
    const host = await loadKlysNodeHost();
    host.load(new Uint8Array(readFileSync('public/templates/klystrack.kt')));
    const first = Array.from({ length: host.numChannels() }, (_, ch) => host.sequence(ch)[0]);
    expect(first.every((e) => e?.position === 0)).toBe(true);
    expect(new Set(first.map((e) => e.pattern)).size).toBe(first.length); // a step typed on one channel is no other's
    host.setStep(first[3].pattern, 0, 48, 0, 0, 0xff, 0);
    expect(host.renderPeak(44100)).toBeGreaterThan(0.01);
  });

  it('HivelyTracker: no borrowed song or author names', () => {
    expect(text('public/templates/hively.hvl')).not.toMatch(/varthall|up rough|Waiting for a message|22\.10\.12/i);
  });
});
