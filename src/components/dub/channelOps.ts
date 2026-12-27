/**
 * The per-channel dub ops: the deck's op panel and the X-Touch Layer B button
 * row both play these, so the table lives here once.
 */
import { MOVE_COLOR, type MoveColor } from './moveButtonStyle';

// ─── Per-channel ops ────────────────────────────────────────────────────────
// Strip space is scarce, so a control earns its place only if it is worth
// PLAYING — something you fire in time with the music. `echoBuildUp` is not:
// it runs a ~6 s timeline (ramp the send over 2 bars, mute the dry at the
// peak, restore) that you fire and then wait out, and its visible effect is
// the send fader moving on its own, which the fader already does under your
// hand. It stays in the registry — it is Scientist's signature move, AutoDub
// weights it, and keyboard / MIDI / MCP all still reach it — it just does not
// need a button here.
//
// Each channel strip shows these buttons alongside the hold-toggle + send
// knob. Label/title/moveId tuple keeps the rendering loop tight.
export const CHANNEL_OPS: Array<{ label: string; title: string; moveId: string; color: MoveColor; kind: 'trigger' | 'hold' }> = [
  { label: 'Mute',  title: 'Mute — silence this channel while held',          moveId: 'channelMute',     color: MOVE_COLOR.error,      kind: 'hold' },
  { label: 'Throw', title: 'Throw — long echoThrow (4 beats + heavy tail)',   moveId: 'channelThrow',    color: MOVE_COLOR.primary, kind: 'trigger' },
  { label: 'Echo',  title: 'Echo Throw — open tap + feedback spike',          moveId: 'echoThrow',       color: MOVE_COLOR.primary,    kind: 'trigger' },
  { label: 'Skank', title: 'Skank Echo — catch ONE offbeat stab and throw it into a dotted-eighth echo (0.75 × beat), so the repeats land in the gaps before the next stab. The defining offbeat dub gesture.', moveId: 'skankEchoThrow', color: MOVE_COLOR.highlight, kind: 'trigger' },
  { label: 'Float', title: 'Skank Float — same capture at a dotted quarter (1.5 × beat). The repeats drift 3:2 against the pulse so the echo floats at two-thirds tempo.', moveId: 'skankFloatThrow', color: MOVE_COLOR.highlight, kind: 'trigger' },
  { label: '✦',    title: 'Dub Stab — short-sharp echo kiss',                 moveId: 'dubStab',         color: MOVE_COLOR.highlight,  kind: 'trigger' },
  { label: 'Build', title: 'Echo Build Up — open this channel\'s dub send over two bars so the echoes pile up, then mute the dry source and let the delays carry alone.', moveId: 'echoBuildUp', color: MOVE_COLOR.primary, kind: 'trigger' },
  { label: 'Boost', title: 'Bass Emphasis — make the bass line already playing hit harder, rather than adding a new one.', moveId: 'bassEmphasis', color: MOVE_COLOR.primary, kind: 'hold' },
];

/** Move ids of the per-channel ops, for surfaces that only need to know "is this one". */
/** A move's full name: the part of its title before the dash. Hover hint and accessible name; the button shows the short label. */
export const moveFullName = (title: string): string => title.split(' — ')[0];

export const CHANNEL_OP_MOVE_IDS: ReadonlySet<string> = new Set(CHANNEL_OPS.map(op => op.moveId));
