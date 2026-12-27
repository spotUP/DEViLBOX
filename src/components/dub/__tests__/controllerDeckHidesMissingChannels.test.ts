import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getControllerLayout } from '@/midi/controllerLayouts';
import { getPresetById } from '@/midi/djControllerPresets';
import { MOVE_COLOR } from '../moveButtonStyle';
import {
  buildDeckBindings,
  buildDeckMoveIndex,
  deckControls,
  type DeckControlPlacement,
  type DeckTarget,
} from '../deckShape';

/**
 * Owner 2026-12-27, InStereo song with 4 channels, X-Touch Compact shape:
 * "it also shows knobs etc for channels that dont exist that is a big issue".
 * The strips already followed the song; the row of Mute 5 to Mute 8 under
 * them did not, because the placement step never asked for the channel count.
 */
const MOVES = buildDeckMoveIndex(
  [],
  [{ label: 'Mute', title: 'Channel mute', moveId: 'channelMute', color: MOVE_COLOR.primary, kind: 'hold' }],
);
const layout = getControllerLayout('behringer-xtouch-compact')!;
const bindings = buildDeckBindings({
  layout, layer: 'A', preset: getPresetById('behringer-xtouch-compact'), overrides: {}, moves: MOVES,
});

const channelOf = (t: DeckTarget | undefined): number | undefined =>
  (t && (t.kind === 'move' || t.kind === 'channelSend') ? t.channelId : undefined);
const channelsDrawn = (placed: DeckControlPlacement[]): number[] => [...new Set(
  placed.flatMap((p) => [channelOf(p.binding.turn), channelOf(p.binding.press)])
    .filter((c): c is number => c !== undefined),
)].sort((a, b) => a - b);
const songWide = (placed: DeckControlPlacement[]): string[] => placed
  .filter((p) => channelOf(p.binding.turn) === undefined && channelOf(p.binding.press) === undefined)
  .map((p) => p.control.id);

describe('the controller deck draws no control for a channel the song does not have', () => {
  it('a 4-channel song gets the faders and mutes of channels 1 to 4 only', () => {
    const placed = deckControls(layout, 'A', bindings, 4);
    expect(channelsDrawn(placed)).toEqual([0, 1, 2, 3]);
  });

  it('an 8-channel song gets all eight', () => {
    expect(channelsDrawn(deckControls(layout, 'A', bindings, 8))).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });

  it('keeps the master fader and every song-wide control in both', () => {
    const four = deckControls(layout, 'A', bindings, 4);
    const eight = deckControls(layout, 'A', bindings, 8);
    expect(songWide(four)).toEqual(songWide(eight));
    expect(four.some((p) => p.control.type === 'fader' && p.binding.turn?.kind !== 'channelSend')).toBe(true);
  });

  it('is fed the live channel count by the deck', () => {
    const deck = readFileSync(join(process.cwd(), 'src/components/dub/DubDeckStrip.tsx'), 'utf-8');
    const shaped = readFileSync(join(process.cwd(), 'src/components/dub/ControllerShapedDeck.tsx'), 'utf-8');
    expect(deck).toContain('channelCount={visibleChannelCount}');
    expect(shaped).toContain('deckControls(layout, layer, bindings, channelCount)');
    // The style preset counted 8 channels before a song was loaded, the rest of the deck 4.
    expect(deck).not.toContain('pattern?.channels.length ?? 8');
  });
});

describe('the controller deck keeps every part inside its own column', () => {
  const shaped = readFileSync(join(process.cwd(), 'src/components/dub/ControllerShapedDeck.tsx'), 'utf-8');
  const deck = readFileSync(join(process.cwd(), 'src/components/dub/DubDeckStrip.tsx'), 'utf-8');

  it('an encoder label wraps inside its column instead of running over the next knob', () => {
    expect(shaped).toContain('[&_.knob-container]:!w-full [&_.knob-label]:whitespace-normal');
  });

  it('a move caption stays inside its button and is never cut with dots', () => {
    expect(shaped).toContain('w-full h-full min-w-0 overflow-hidden !px-1');
    expect(shaped).not.toContain('text-ellipsis');
  });

  it('the master strip ends at the fader row, above the ninth select button', () => {
    expect(shaped).not.toContain("gridRow: '1 / -1'");
  });

  it('a channel strip gives its selects and Aim the whole width, and stacks reverb over sweep', () => {
    expect(deck).toContain('flex flex-col items-stretch gap-1.5 px-1.5 py-1.5 rounded border ${widthClass} transition-colors');
    const card = deck.slice(deck.indexOf('const renderChannelCard'), deck.indexOf('const renderMasterStrip'));
    expect(card).not.toContain('<div className="flex gap-1 w-full">');
    expect(card.indexOf('paramKey={`dub.channelSend.ch${i}`}')).toBeLessThan(card.lastIndexOf('<Button'));
  });
});
