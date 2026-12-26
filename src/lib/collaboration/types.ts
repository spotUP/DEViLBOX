/**
 * Collaboration types — signaling and data channel message definitions
 */

import type { Pattern, TrackerCell } from '@typedefs';
import type { MixerChannelState, SendBusState } from '@/stores/useMixerStore';
import type { AutomationCurve } from '@typedefs/automation';
import type { MixerGroupState } from '@/lib/mixer/mixerRouting';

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
  cell: TrackerCell;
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
 * `id`: the pattern the message is about. The receiver goes by it, because `pi` is a place in the sender's list and the
 * two lists differ while a delete is on its way. A peer on an older version ignores it, or does not send it.
 */
export type DataChannelMsg =
  | { type: 'full_sync'; project: SavedProject }
  | { type: 'cell'; id?: string; pi: number; ci: number; ri: number; cell: TrackerCell }
  | { type: 'patch_batch'; id?: string; ops: CellOp[] }
  /** Without `id` the pattern goes to that place, whatever stands there (an insert or a move shifts the rest). */
  | { type: 'full_pattern'; id?: string; pi: number; pattern: Pattern }
  | { type: 'pattern_add'; pattern: Pattern }
  | { type: 'pattern_delete'; id?: string; pi: number }
  /** The whole order list. A peer on an older version ignores it. */
  | { type: 'pattern_order'; order: number[] }
  /** The last full_sync did not open here: send the song again. A peer on an older version ignores it. */
  | { type: 'sync_request' }
  | { type: 'bpm'; value: number }
  /** Ticks per row. A peer on an older version ignores this message and the five below. */
  | { type: 'speed'; value: number }
  /** The changed fields of one instrument (every field when `added`), buffers tagged by toTypedJson; `removed`: fields it no longer has. */
  | { type: 'instrument'; id: number; changes: Record<string, unknown>; removed: string[]; added: boolean }
  | { type: 'instrument_delete'; id: number }
  | MixerMsg
  /** The groove template of the song. */
  | { type: 'groove'; value: string }
  /** The automation curves that are new or changed, whole, and the ids of the deleted ones. */
  | { type: 'automation'; curves: AutomationCurve[]; removed: string[] }
  | { type: 'peer_view'; patternIndex: number }
  | { type: 'peer_cursor'; patternIndex: number; channelIndex: number; rowIndex: number }
  | { type: 'peer_mouse'; nx: number; ny: number }
  | { type: 'peer_selection'; patternIndex: number; startChannel: number; endChannel: number; startRow: number; endRow: number }
  | { type: 'peer_selection_clear' };
