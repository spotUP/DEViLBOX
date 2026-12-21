/**
 * Column tracks of the instrument list. The list is one grid and every row is
 * a subgrid of it, so slot, icon, name, badges, status and actions line up row
 * to row. Badge, status and action tracks are max-content: as wide as the
 * widest cell in the list and no wider (owner 2026-10-07: "very wide with lots
 * of space between the columns"). Type and channel may shrink below that in a
 * narrow panel; their chips then end in an ellipsis.
 */

import type { InstrumentConfig } from '@typedefs/instrument';
import { getInstrumentSynthInfo } from '@constants/synthCategories';
import { getSynthBadge } from '@constants/channelTypeCompat';
import { instrumentDisplayName } from '@/lib/instruments/instrumentDisplayName';
import { sortEntries, type SortState } from '@/lib/file/sortEntries';

export interface InstrumentColumnsInput {
  /** Names drawn as ASCII art: the name track is as wide as the widest name. */
  artMode: boolean;
  /** Longest visible name in characters; sizes the name track in art mode. */
  longestNameLength: number;
  /** Synth-type icon column is shown (default look only). */
  showIcon: boolean;
  /** Type and channel badges are shown. */
  showBadges: boolean;
  /** The song analyzer's role chip is shown. */
  hasRole: boolean;
  /** At least one row has a channel badge (not every instrument is a sample player). Default true. */
  hasChannel?: boolean;
  /** At least one row shows a loop marker (the plain renderer). */
  hasLoop?: boolean;
  /** At least one row has a name. Default true. */
  hasName?: boolean;
  /** At least one row has a load failure to report. */
  hasStatus: boolean;
  /** Most action buttons any row shows; 0 when actions are off. */
  actionSlots: number;
}

export const INSTRUMENT_COLUMN_ORDER = ['slot', 'icon', 'name', 'type', 'channel', 'role', 'status', 'loop', 'actions'] as const;
export type InstrumentColumn = (typeof INSTRUMENT_COLUMN_ORDER)[number];

/** Which columns exist for this list, in order. */
export function instrumentColumns(i: InstrumentColumnsInput): InstrumentColumn[] {
  return INSTRUMENT_COLUMN_ORDER.filter((c) => {
    if (c === 'icon') return i.showIcon;
    if (c === 'type') return i.showBadges;
    if (c === 'channel') return i.showBadges && i.hasChannel !== false;
    if (c === 'role') return i.showBadges && i.hasRole;
    if (c === 'status') return i.hasStatus;
    if (c === 'loop') return !!i.hasLoop;
    if (c === 'name') return i.hasName !== false;
    if (c === 'actions') return i.actionSlots > 0;
    return true;
  });
}

export function instrumentGridTemplate(i: InstrumentColumnsInput): string {
  return instrumentColumns(i).map((c): string => {
    switch (c) {
      // With an icon column the word "Number" spans slot and icon; alone, the track must fit it.
      case 'slot': return i.showIcon ? '1.75rem' : 'minmax(1.75rem, max-content)';
      case 'icon': return '1rem';
      case 'name': return i.artMode ? `${Math.max(8, i.longestNameLength)}ch` : 'minmax(4rem, 1fr)';
      case 'type': return 'minmax(0, max-content)';
      case 'channel': return 'minmax(0, max-content)';
      case 'role': return 'max-content';
      case 'status': return 'max-content';
      case 'loop': return 'max-content';
      case 'actions': return 'max-content';
    }
  }).join(' ');
}

/** Columns the instrument list header can sort by; `slot` ascending is the default (slot order). */
export type InstrumentSortColumn = 'slot' | 'name' | 'type' | 'channel';

export const INSTRUMENT_SORT_LABELS: Record<InstrumentSortColumn, string> = {
  slot: 'Number',
  name: 'Name',
  type: 'Type',
  channel: 'Channel',
};

export const DEFAULT_INSTRUMENT_SORT: SortState<InstrumentSortColumn> = { key: 'slot', dir: 'asc' };

/** A sample player's channel type is PCM by definition: the type badge already says it, so no channel badge. */
export const isSamplePlayer = (synthType: string): boolean => synthType === 'Sampler' || synthType === 'Player';

/** Text of the type badge, shared by the row and the sort. */
export function instrumentTypeLabel(ins: InstrumentConfig): string {
  return ins.metadata?.displayType || getInstrumentSynthInfo(ins)?.shortName || ins.synthType;
}

/**
 * The list's display order. View only: returns a sorted copy and never touches
 * slot ids, so pattern data and selection (by id) are unaffected.
 */
export function sortInstrumentsForView(
  instruments: readonly InstrumentConfig[],
  sort: SortState<InstrumentSortColumn>,
): InstrumentConfig[] {
  return sortEntries(instruments, sort, {
    slot: (i) => i.id,
    name: (i) => instrumentDisplayName(i),
    type: (i) => instrumentTypeLabel(i),
    channel: (i) => (isSamplePlayer(i.synthType) ? undefined : getSynthBadge(i.synthType).label),
  }, { tieBreak: 'slot' });
}
