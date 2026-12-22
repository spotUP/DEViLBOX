/**
 * Mix columns: pan and two send levels per pattern row, on the mixer's own strips and send buses.
 *
 * They are fields of their own (`mixPan`, `sendA`, `sendB`), 0..255, absent = no change. `cell.pan` is not used:
 * several importers keep raw format bytes in it for their exporters.
 * The block stands last in a channel, after the ornament digit, in every renderer and hit test.
 */
import type { Pattern, TrackerCell } from '@typedefs';

export const MIX_COLUMNS = ['mixPan', 'sendA', 'sendB'] as const;
export type MixColumn = (typeof MIX_COLUMNS)[number];
type MixVisibility = Partial<Record<MixColumn, boolean>>;
type MixCell = Pick<TrackerCell, MixColumn>;

/** The send bus each send column drives. */
export const MIX_SEND_BUS = { sendA: 0, sendB: 1 } as const;
export const MIX_SEND_COLUMNS = ['sendA', 'sendB'] as const;

export function isMixColumn(column: string): column is MixColumn {
  return (MIX_COLUMNS as readonly string[]).includes(column);
}

export function shownMixColumns(vis: MixVisibility | undefined): MixColumn[] {
  return vis ? MIX_COLUMNS.filter((c) => vis[c]) : [];
}

/** Width of one mix column: two hex digits and the gap behind them. */
export const mixColumnWidth = (charWidth: number): number => charWidth * 2 + 4;

export function mixBlockWidth(charWidth: number, vis: MixVisibility | undefined): number {
  return shownMixColumns(vis).length * mixColumnWidth(charWidth);
}

export function cellHasMix(cell: MixCell): boolean {
  return cell.mixPan !== undefined || cell.sendA !== undefined || cell.sendB !== undefined;
}

/** A cell edit that writes mix columns and nothing else. */
export function isMixPatch(patch: object): boolean {
  const keys = Object.keys(patch);
  return keys.length > 0 && keys.every(isMixColumn);
}

/** Column value to mixer pan: 00 left, 80 centre, FF right. */
export const mixPanToPan = (v: number): number => (v - 128) / (v < 128 ? 128 : 127);
export const mixSendToLevel = (v: number): number => v / 255;

/** Which mix columns have a value somewhere in a channel. */
export type MixUse = Partial<Record<MixColumn, true>>;
const NO_USE: MixUse = {};
const useByRows = new WeakMap<object, MixUse>();
let lastPatterns: readonly Pattern[] | null = null;
let lastChannels: ReadonlyMap<number, MixUse> = new Map();

/** The channels that carry mix values in any of the patterns. Cached: the player asks on every row. */
export function patternMixChannels(patterns: readonly Pattern[]): ReadonlyMap<number, MixUse> {
  if (patterns === lastPatterns) return lastChannels;
  const channels = new Map<number, MixUse>();
  for (const pattern of patterns) {
    pattern?.channels.forEach((channel, ch) => {
      let use = useByRows.get(channel.rows);
      if (!use) {
        const found: MixUse = {};
        for (const cell of channel.rows) for (const c of MIX_COLUMNS) if (cell?.[c] !== undefined) found[c] = true;
        use = Object.keys(found).length > 0 ? found : NO_USE;
        useByRows.set(channel.rows, use);
      }
      if (use !== NO_USE) channels.set(ch, { ...channels.get(ch), ...use });
    });
  }
  lastPatterns = patterns;
  lastChannels = channels;
  return channels;
}

/** Editors whose grid is a view of another song model, where a cell field has nowhere to live. */
const PROJECTED_GRIDS: Record<string, string> = {
  goattracker: 'GoatTracker', sidfactory2: 'SID Factory II', cheesecutter: 'CheeseCutter', klystrack: 'Klystrack',
};

/** Why a song of this editor mode cannot store pan and send values, or null when it can. */
export function mixColumnsRefusal(editorMode: string): string | null {
  const name = PROJECTED_GRIDS[editorMode];
  return name ? `${name} songs have no place for pan and send columns.` : null;
}
