import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Fader } from '@components/controls/Fader';

/**
 * DUB-FADER-CHANNEL-COLORS (owner 2026-12-18): a dub deck channel fader fills
 * in its channel's colour, from the one lookup the pattern header and scopes
 * use; a channel with no colour keeps the theme token. Both deck shapes draw
 * their channel faders through renderChannelCard.
 */
afterEach(cleanup);

const fillOf = (el: HTMLElement) =>
  el.querySelector('.cursor-ns-resize')!.firstElementChild as HTMLElement;

describe('dub channel fader colour', () => {
  it('a coloured channel fills in its channel colour', () => {
    const { container } = render(<Fader value={0.5} onChange={() => {}} color="accent-primary" fillColor="#ff8800" />);
    const fill = fillOf(container);
    expect(fill.style.backgroundColor).toBe('#ff8800');
    expect(fill.className).not.toContain('bg-accent-primary');
  });

  it('an uncoloured channel keeps the token', () => {
    const { container } = render(<Fader value={0.5} onChange={() => {}} color="accent-primary" fillColor={undefined} />);
    const fill = fillOf(container);
    expect(fill.style.backgroundColor).toBe('');
    expect(fill.className).toContain('bg-accent-primary');
  });

  it('the channel card passes the channel colour lookup to its fader', () => {
    const deck = readFileSync(join(process.cwd(), 'src/components/dub/DubDeckStrip.tsx'), 'utf-8');
    const card = deck.slice(deck.indexOf('const renderChannelCard'), deck.indexOf('paramKey={`dub.channelSend.ch${i}`}'));
    expect(card).toContain('fillColor={channelColorOf(i, pattern?.channels[i]?.color)}');
  });
});
