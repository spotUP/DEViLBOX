import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Owner 2026-12-18: "the dub deck shows 8 channels and the song is 4". The
 * controller-shaped deck drew a channel strip in every hardware fader column
 * (8 on an X-Touch) whatever the song's channel count. The strips now follow
 * the song: a column past the pattern's channels stays empty.
 */
const DECK = readFileSync(join(process.cwd(), 'src/components/dub/DubDeckStrip.tsx'), 'utf-8');

describe('the controller deck draws one strip per song channel', () => {
  it('gates renderChannelStrip on the song channel count', () => {
    expect(DECK).toContain('renderChannelStrip={(id, widthClass) => (id < visibleChannelCount ? renderChannelCard(id, widthClass) : null)}');
    expect(DECK).not.toContain('renderChannelStrip={renderChannelCard}');
  });
});
