/**
 * Plays the pad lanes: once per row the lanes become the same down, move and up a hand gives the X/Y pad's store.
 * The hand wins, and whenever no lane says "on" (stop, another pattern, a removed or disabled lane) the pad is up.
 *
 * shortcut: there is one pad, so one target sounds at a time; with lanes on for several, the one already playing
 * keeps it. Upgrade when the pad session can run an engine per target.
 */
import { useAutomationStore } from '@/stores/useAutomationStore';
import { useXyPadStore } from '@/stores/useXyPadStore';
import {
  PAD_ON_LANE, PAD_X_LANE, PAD_Y_LANE, hasPadLanes, isPadLane, padLaneTarget, type PadSetup,
} from '@/lib/automation/padLanes';
import { SONG_LANE_PATTERN_ID, interpolateAutomationValue } from '@typedefs/automation';

type PadState = ReturnType<typeof useXyPadStore.getState>;
interface Place { target: string; x: number; y: number }

/** The touch the lanes wrote. Any other touch in the store is the user's hand (pointer, key, MIDI or Hold). */
let laneTouch: PadState['touch'] = null;
/** Set from the first pad lane row until stop: what the user had, and what the lanes put there. */
let lent: { own: PadSetup & { target: string }; given: PadSetup; foreign: boolean; target: string; partialize: Partialize } | null = null;
type Partialize = ReturnType<typeof useXyPadStore.persist.getOptions>['partialize'];
/** Raised on stop: rows still waiting for their time are dropped. */
let run = 0;
/** An export holds the pad it loaded: a stop of the song lifts the pad but does not give it back. */
let held = false;

export const padHandDown = (pad: PadState): boolean => pad.touch !== null && pad.touch !== laneTouch;

function lift(): void {
  if (laneTouch && useXyPadStore.getState().touch === laneTouch) useXyPadStore.setState({ touch: null });
  laneTouch = null;
}

/** Open the pad with the song's effects. The user's own slots and target stay the saved ones and come back on stop. */
function borrowPad(target: string): void {
  const { slots, space, target: ownTarget, open } = useXyPadStore.getState();
  const own = { slots, space, target: ownTarget };
  const song = useAutomationStore.getState().padSetup;
  const foreign = !!song && JSON.stringify([song.slots, song.space]) !== JSON.stringify([slots, space]);
  const given = foreign ? song : { slots, space };
  const { partialize } = useXyPadStore.persist.getOptions();
  lent = { own, given, foreign, target, partialize };
  useXyPadStore.persist.setOptions({
    partialize: (s) => ({ ...partialize!(s), ...(foreign ? own : { target: ownTarget }) }) as ReturnType<NonNullable<Partialize>>,
  });
  if (foreign) useXyPadStore.setState({ slots: given.slots, space: given.space });
  if (target !== ownTarget) useXyPadStore.getState().setTarget(target);
  if (!open) useXyPadStore.getState().setOpen(true);
}

function drive(places: Place[], firstTarget: string): void {
  if (padHandDown(useXyPadStore.getState())) return;
  if (!lent) borrowPad(places[0]?.target ?? firstTarget);
  const pad = useXyPadStore.getState();
  // Closed, or aimed elsewhere, by the user: it stays that way until the next start.
  if (!pad.open || pad.target !== lent!.target) { lift(); return; }
  const place = places.find((p) => p.target === pad.target) ?? places[0];
  if (!place) { lift(); return; }
  if (place.target !== pad.target) {
    lent!.target = place.target;
    pad.setTarget(place.target);
  }
  // Written on every row, moved or not: a pad whose engine was still loading goes down on the next row.
  laneTouch = { x: place.x, y: place.y };
  useXyPadStore.setState({ touch: laneTouch });
}

function playRow(patternId: string, row: number, songRow: number | undefined): void {
  const lanes = useAutomationStore.getState().curves.filter((c) => c.enabled && c.points.length > 0 && isPadLane(c.parameter));
  if (lanes.length === 0) { lift(); return; }
  const at = (channelIndex: number, parameter: string): number | null => {
    for (const [id, r] of [[patternId, row], [SONG_LANE_PATTERN_ID, songRow]] as const) {
      const c = r === undefined ? undefined
        : lanes.find((l) => l.patternId === id && l.channelIndex === channelIndex && l.parameter === parameter);
      if (c) return interpolateAutomationValue(c.points, r!, c.interpolation, c.mode);
    }
    return null;
  };
  drive([...new Set(lanes.map((c) => c.channelIndex))]
    .filter((channel) => (at(channel, PAD_ON_LANE) ?? 0) >= 0.5)
    .map((channel) => ({ target: padLaneTarget(channel), x: at(channel, PAD_X_LANE) ?? 0.5, y: at(channel, PAD_Y_LANE) ?? 0.5 })),
  padLaneTarget(lanes[0].channelIndex));
}

/**
 * One row of the playing song; `ahead` is how many seconds from now it is heard. The lanes are read then, not now:
 * while recording, a hand that lifts in between has written its "off" by that time.
 */
export function playPadLanes(patternId: string, row: number, songRow: number | undefined, ahead: number): void {
  if (!laneTouch && !hasPadLanes(useAutomationStore.getState().curves)) return;
  const mine = run;
  const play = (): void => { if (mine === run) playRow(patternId, row, songRow); };
  if (ahead > 0.005) setTimeout(play, ahead * 1000);
  else play();
}

/**
 * Before a recording of the song: the pad its lanes play is opened and loaded now, so the first effect is not
 * dry while the pad's effects load. Call the result when the recording is over.
 */
export async function loadPadForLanes(): Promise<() => void> {
  const lanes = useAutomationStore.getState().curves.filter((c) => c.enabled && c.points.length > 0 && isPadLane(c.parameter));
  if (lanes.length === 0 || padHandDown(useXyPadStore.getState())) return () => {};
  if (!lent) borrowPad(padLaneTarget(lanes[0].channelIndex));
  held = true;
  await (await import('@/engine/xypad/padSession')).padLoaded();
  return () => { held = false; releasePadLanes(); };
}

/** Playback stopped or another song comes: the pad is up, and the user's own slots and target are back. */
export function releasePadLanes(): void {
  run++;
  lift();
  if (!lent || held) return;
  const { own, given, foreign, target, partialize } = lent;
  lent = null;
  const now = useXyPadStore.getState();
  // Slots changed while the lanes played: that was an edit of the song's pad.
  if (now.slots !== given.slots || now.space !== given.space) {
    useAutomationStore.getState().setPadSetup({ slots: now.slots, space: now.space });
  }
  useXyPadStore.persist.setOptions({ partialize });
  if (foreign) useXyPadStore.setState({ slots: own.slots, space: own.space });
  if (now.target === target && target !== own.target) now.setTarget(own.target);
}
