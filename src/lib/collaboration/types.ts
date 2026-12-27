/**
 * Collaboration types — signaling and data channel message definitions
 */

import type { Pattern, TrackerCell } from '@typedefs';
import type { RowMove } from '@/lib/tracker/patternMerge';
import type { MixerChannelState, SendBusState } from '@/stores/useMixerStore';
import type { AutomationCurve } from '@typedefs/automation';
import type { MixerGroupState } from '@/lib/mixer/mixerRouting';
import type { HybridSongState, KlysOrderFields } from '@/stores/useHistoryStore';
import type { FurnaceSubsong, KlysNativeData } from '@/types/tracker';
import type { SongSettings } from './songSettings';

/** The order matrix of one Furnace subsong. */
export type FurnaceOrders = Pick<FurnaceSubsong, 'orders' | 'ordersLen'>;
type KlysPattern = KlysNativeData['patterns'][number];

// ─── Signaling messages (WebSocket ↔ server) ──────────────────────────────────

export type SignalingClientMsg =
  | { type: 'create_room' }
  | { type: 'join_room'; roomCode: string }
  | { type: 'offer'; sdp: RTCSessionDescriptionInit }
  | { type: 'answer'; sdp: RTCSessionDescriptionInit }
  | { type: 'ice_candidate'; candidate: RTCIceCandidateInit };

export type SignalingServerMsg =
  | { type: 'room_created'; roomCode: string }
  | { type: 'peer_joined' }
  | { type: 'peer_left' }
  | { type: 'offer'; sdp: RTCSessionDescriptionInit }
  | { type: 'answer'; sdp: RTCSessionDescriptionInit }
  | { type: 'ice_candidate'; candidate: RTCIceCandidateInit }
  | { type: 'error'; message: string };

// ─── Data channel messages (peer ↔ peer) ─────────────────────────────────────

/**
 * A whole song sent to a peer: the same snapshot every save uses
 * (snapshotSong). It carried only patterns, instruments, BPM, master chain,
 * metadata and order, so a peer never got a native-engine song's data, speed
 * or mixer (2026-09-29 audit).
 */
export type SavedProject = import('@/lib/song/savedSong').SavedSongFields;

export interface CellOp {
  pi: number;
  ci: number;
  ri: number;
  /** The fields that changed; the others may have changed at the peer at the same moment. */
  cell: Partial<TrackerCell>;
  /** Fields the cell no longer has (a pan taken away by undo). A peer on an older version keeps them. */
  gone?: string[];
}

/** What changed in the mixer: the changed fields of each channel; send buses and groups as whole lists. */
export interface MixerMsg {
  type: 'mixer';
  channels: Array<{ ch: number; changes: Partial<MixerChannelState> }>;
  sendBuses?: SendBusState[];
  groups?: MixerGroupState[];
  delayCompensation?: boolean;
}

/**
 * `n`: the number of this message among the song messages of its sender; `seen`: the number of the last one it had applied
 * from the other side. A message with an older `seen` than what went out has crossed. A peer on an older version ignores both
 * and sends neither, and then gets no `settle`.
 */
export interface MsgNumbers { n?: number; seen?: number }

/**
 * After edits that crossed: how the side that sent the song holds the parts they touched. The other side takes it over,
 * unless it has sent something since that was not in it; that message has crossed too, and a new settle follows.
 */
export interface SettleMsg {
  type: 'settle';
  /** Every pattern id and the order list by id: always whole. */
  ids: string[];
  order: string[];
  /** The touched patterns; all of them, in sequence, when ids repeat. */
  patterns: Pattern[];
  /** Tempo, groove, curves, mixer and the blocks of an Amiga Hybrid song, as far as touched. */
  settings: Partial<Omit<SongSettings, 'instruments'>>;
  /** Every instrument id, and the touched fields as saved. */
  instruments?: { ids: number[]; changed: Array<{ id: number; changes: Record<string, unknown>; removed: string[] }> };
}

/**
 * `id`: the pattern the message is about. The receiver goes by it, because `pi` is a place in the sender's list and the
 * two lists differ while a delete is on its way. A peer on an older version ignores it, or does not send it.
 */
export type DataChannelMsg = MsgNumbers & (
  | { type: 'full_sync'; project: SavedProject }
  | ({ type: 'cell'; id?: string } & CellOp)
  | { type: 'patch_batch'; id?: string; ops: CellOp[] }
  /**
   * A new name, length or channel. With `from`, the pattern before the edit, only the difference goes in. Without `id` the
   * pattern goes to that place, whatever stands there. A peer on an older version ignores `from`.
   */
  | { type: 'full_pattern'; id?: string; pi: number; pattern: Pattern; from?: Pattern }
  /**
   * The pattern list after an edit that put patterns in, moved, split or joined them, by id: the peer keeps its own copy of
   * every pattern it has. `order` (by id) only when it changed. A peer on an older version ignores it.
   */
  | { type: 'pattern_list'; ids: string[]; added: Pattern[]; removed: string[]; changed: Array<{ from: Pattern; to: Pattern }>; moved: RowMove[]; order?: string[] }
  | { type: 'pattern_add'; pattern: Pattern }
  | { type: 'pattern_delete'; id?: string; pi: number }
  /** The whole order list; `ids`: the same by pattern id, for a peer whose list stands in another sequence. A peer on an older version ignores it. */
  | { type: 'pattern_order'; order: number[]; ids?: string[] }
  /** The last full_sync did not open here: send the song again. A peer on an older version ignores it. */
  | { type: 'sync_request' }
  | { type: 'bpm'; value: number }
  /** Ticks per row. A peer on an older version ignores this message and the five below. */
  | { type: 'speed'; value: number }
  /** The changed fields of one instrument (every field when `added`), buffers tagged by toTypedJson; `removed`: fields it no longer has. */
  | { type: 'instrument'; id: number; changes: Record<string, unknown>; removed: string[]; added: boolean; from?: Record<string, unknown> }
  | { type: 'instrument_delete'; id: number }
  | MixerMsg
  /** The groove template of the song. */
  | { type: 'groove'; value: string }
  /** The automation curves that are new or changed, whole, and the ids of the deleted ones. */
  | { type: 'automation'; curves: AutomationCurve[]; removed: string[]; from?: AutomationCurve[] }
  /** The effects and settings of an Amiga Hybrid song before and after a change: only the controls that differ go in. A peer on an older version ignores it. */
  | { type: 'hybrid_song'; from: HybridSongState; to: HybridSongState }
  /** The sequences of a klystrack song and its changed patterns before and after an edit: only the entries that differ go in. A peer on an older version ignores it and the two below. */
  | { type: 'klys_song'; from: KlysOrderFields; to: KlysOrderFields; patterns: Array<{ index: number; from: KlysPattern; to: KlysPattern }> }
  /** The order matrix of one Furnace subsong before and after an edit. */
  | { type: 'furnace_orders'; subsong: number; from: FurnaceOrders; to: FurnaceOrders }
  /** The ProTrekkr tracks switched on or off at a song position. */
  | { type: 'track_state'; cells: Array<{ track: number; position: number; on: boolean }> }
  | { type: 'peer_view'; patternIndex: number }
  | { type: 'peer_cursor'; patternIndex: number; channelIndex: number; rowIndex: number }
  | { type: 'peer_mouse'; nx: number; ny: number }
  | { type: 'peer_selection'; patternIndex: number; startChannel: number; endChannel: number; startRow: number; endRow: number }
  | { type: 'peer_selection_clear' }
  | SettleMsg
);
