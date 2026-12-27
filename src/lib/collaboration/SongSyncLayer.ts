/**
 * SongSyncLayer — Zustand subscribe → WebRTC patch broadcast.
 *
 * Uses Immer's reference equality to efficiently detect changes:
 * if patterns[i] reference is the same as before, nothing changed in that pattern.
 *
 * The `applyingRemote` flag prevents circular broadcasts:
 * remote patch → store update → subscribe fires → would re-broadcast → blocked.
 */

import { useTrackerStore, useTransportStore } from '@stores';
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import { useMixerStore } from '@/stores/useMixerStore';
import { useFormatStore } from '@/stores/useFormatStore';
import { useAutomationStore } from '@/stores/useAutomationStore';
import { getAmigaHybridWasm, peekAmigaHybridWasm } from '@/lib/import/formats/amigaHybridWasm';
import { openSavedSong } from '@/lib/song/openSong';
import { reopenSavedSong } from '@/lib/song/savedSong';
import { snapshotSong } from '@/lib/song/snapshotSong';
import { clearExplicitlySaved } from '@/lib/persistence/explicitSave';
import { useHistoryStore } from '@/stores/useHistoryStore';
import { mergePattern, movedRows, patternPlace, sameJson, type RowMove } from '@/lib/tracker/patternMerge';
import { notify } from '@/stores/useNotificationStore';
import type { CollaborationClient } from './CollaborationClient';
import { applySettingsChange, applySettledSettings, readSettings, settingsChanges, settledSettings, touchedSettings, type SongSettings } from './songSettings';
import type { CellOp, DataChannelMsg, SavedProject, SettleMsg } from './types';
import type { Pattern, TrackerCell } from '@typedefs';

let applyingRemote = false;
let unsubscribeTracker: (() => void) | null = null;
let unsubscribeSettings: Array<() => void> = [];
/** The peer of the running session; null outside one. */
let activeClient: CollaborationClient | null = null;
/** What the peer sent while its song is opening, in order; null when no song is opening. */
let held: DataChannelMsg[] | null = null;
/** The two sides hold different songs (a full_sync did not work): no edit goes out or comes in until one has. */
let outOfSync = false;
/** The session has begun but the creator's song has not been sent (creator) or opened (joiner) yet: edits stay here. */
let awaitingSong = false;
/** Tempo, groove, instruments, mixer and automation as both sides hold them; null outside a session. */
let sharedSettings: SongSettings | null = null;
/** Rows this side's splits and joins put in another pattern, oldest first: the peer's cells for the old place may still be on their way. */
let rowMoves: RowMove[] = [];
let settingsTimer: ReturnType<typeof setTimeout> | null = null;
/** A turning knob sends its latest value this often, not every step. */
const SETTINGS_INTERVAL_MS = 100;

/**
 * Edits that cross on the wire: each side has its own first and the other's second, so the two songs can differ. The side
 * that sent the song sees it in the numbers of the messages and, once the wire is quiet, sends how it holds the touched parts.
 */
let decides = false;
/** The number of the last song message sent, and of the last one applied from the peer. */
let sentN = 0;
let seenN = 0;
/** The parts this side's messages touched, with the number of the last message that did; those the peer has seen go. */
const sentParts = new Map<string, number>();
/** The parts to settle. */
const crossedParts = new Set<string>();
let settleTimer: ReturnType<typeof setTimeout> | null = null;

/** The part of the tracker store both sides hold alike. */
type SongPatterns = { patterns: Pattern[]; patternOrder: number[] };

// ─── Edits that cross ─────────────────────────────────────────────────────────

/** The parts of the song a message touches. The pattern list and the order are in every settle. */
function touchedParts(msg: DataChannelMsg): string[] {
  const of = (...ids: Array<string | undefined>) => ids.flatMap((id) => (id === undefined ? [] : [`pattern ${id}`]));
  switch (msg.type) {
    case 'cell': case 'patch_batch': case 'pattern_delete': return of(msg.id);
    case 'full_pattern': case 'pattern_add': return of(msg.pattern.id);
    case 'pattern_list':
      return of(...msg.removed, ...msg.added.map((p) => p.id), ...msg.changed.map((c) => c.from.id), ...msg.moved.flatMap((m) => [m.from, m.to]));
    case 'bpm': case 'speed': case 'groove': case 'automation': case 'mixer': case 'instrument': case 'instrument_delete': case 'hybrid_song':
    case 'klys_song': case 'furnace_orders': case 'track_state':
      return touchedSettings(msg);
    default: return [];
  }
}

/** Every message about the song goes out here, with its number. */
function send(client: CollaborationClient, msg: DataChannelMsg, parts = touchedParts(msg)): void {
  sentN++;
  if (decides) for (const part of parts) sentParts.set(part, sentN);
  client.send({ ...msg, n: sentN, seen: seenN });
}

/** The peer sent `msg` without having seen all that went out: what either side touched is settled once the wire is quiet. */
function noteCrossing(msg: DataChannelMsg): void {
  if (!decides || msg.seen === undefined) return;
  for (const [part, n] of sentParts) if (n <= msg.seen) sentParts.delete(part);
  if (msg.seen >= sentN) return;
  for (const part of [...sentParts.keys(), ...touchedParts(msg)]) crossedParts.add(part);
  cancelSettle();
  settleTimer = setTimeout(sendSettle, SETTINGS_INTERVAL_MS);
}

function cancelSettle(): void {
  if (settleTimer) clearTimeout(settleTimer);
  settleTimer = null;
}

function sendSettle(): void {
  settleTimer = null;
  if (!activeClient || outOfSync || awaitingSong) return;
  flushSettings(); // what is read below must not hold a change the peer gets later
  const { patterns, patternOrder } = useTrackerStore.getState();
  const ids = patterns.map((p) => p.id);
  const parts = [...crossedParts];
  crossedParts.clear();
  send(activeClient, {
    type: 'settle',
    ids,
    order: idsOf(patternOrder, patterns),
    // shortcut: whole patterns, also for one cell; send rows when long patterns make this slow.
    patterns: new Set(ids).size === ids.length ? patterns.filter((p) => parts.includes(`pattern ${p.id}`)) : patterns,
    ...settledSettings(new Set(parts)),
  }, parts);
}

/** Take over how the deciding side holds the touched parts. */
function applySettle(state: TrackerState, msg: SettleMsg): void {
  const { patterns, patternOrder } = state;
  const own = new Map(patterns.map((p) => [p.id, p]));
  const theirs = new Map(msg.patterns.map((p) => [p.id, p]));
  const all = msg.patterns.length === msg.ids.length;
  const list = msg.ids.flatMap((id, i) => {
    const mine = own.get(id);
    const settled = all ? msg.patterns[i] : theirs.get(id);
    return (settled && !sameJson(settled, mine) ? settled : mine) ?? [];
  });
  if (list.length !== msg.ids.length) { // a pattern neither side touched is missing here: only the whole song helps
    activeClient?.send({ type: 'sync_request' });
    return;
  }
  if (list.some((p, i) => p !== patterns[i]) || list.length !== patterns.length || msg.order.join() !== idsOf(patternOrder, patterns).join()) {
    putPatterns(state, list, placesOf(msg.order, list));
  }
  applySettledSettings(msg);
}

// ─── Snapshot helpers ─────────────────────────────────────────────────────────

/** The current song, as every save reads it. */
export function snapshotProject(): SavedProject {
  return structuredClone(snapshotSong());
}

/** Send the peer the whole song: at the start of a session, and when the peer could not open the last one. */
export function sendFullSync(client: CollaborationClient): void {
  try {
    const project = snapshotProject();
    decides = true;
    send(client, { type: 'full_sync', project });
    outOfSync = false;
    awaitingSong = false;
    settingsAreShared();
  } catch (err) {
    console.error('[SongSync] could not send the song:', err);
    if (!outOfSync) notify.error('The song could not be sent to the other person. Changes are not shared. Leave the session and start it again.');
    outOfSync = true;
  }
}

// ─── Apply remote patches ─────────────────────────────────────────────────────

/** Open the peer's song, then send it the cells edited here between the song's landing and the end of the open. */
async function openSyncedSong(project: SavedProject): Promise<void> {
  const client = activeClient;
  let landed: SongPatterns | null = null;
  let stopWatching = (): void => {};
  const song = async () => {
    const decoded = await reopenSavedSong(project);
    // The store keeps the row arrays it is given: they tell the landing from an edit of the outgoing song.
    stopWatching = useTrackerStore.subscribe(({ patterns, patternOrder }) => {
      const rows = patterns[0]?.channels[0]?.rows;
      if (rows && rows === decoded.patterns[0]?.channels[0]?.rows) {
        landed = { patterns, patternOrder };
        stopWatching();
      }
    });
    return decoded;
  };
  try {
    await openSavedSong({ name: project.metadata?.name || 'shared song', source: 'sync', song });
    // loadPatterns names the channels in a timer; without this turn the naming goes to the peer as a whole pattern.
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    await loadHybridReader();
  } finally {
    stopWatching();
  }
  // Not to another peer: the session may have ended during the open.
  if (!landed || !client || client !== activeClient) return;
  const before: SongPatterns = landed;
  // shortcut: names changed in this window are not sent, because the load names the channels itself; send them when a peer needs them.
  const { patterns, patternOrder } = useTrackerStore.getState();
  const now = patterns.map((pat, pi) => {
    const was = before.patterns[pi];
    return was && pat.length === was.length && pat.channels.length === was.channels.length
      && pat.channels.every((ch, ci) => ch.rows === was.channels[ci].rows) ? was : pat;
  });
  sendPatternChanges(client, { patterns: now, patternOrder }, before);
}

/** The open ended: apply what waited for it, in order. A full_sync among them holds the rest again. */
function releaseHeld(opened: boolean, client: CollaborationClient | null): void {
  const waiting = held ?? [];
  held = null;
  applyingRemote = false;
  let skip = 0;
  if (opened) {
    if (client === activeClient) {
      outOfSync = false;
      awaitingSong = false;
      // shortcut: settings changed here while the song was opening are not sent, the load writes them too; tell them apart when a peer needs them.
      if (client) settingsAreShared();
    }
  } else {
    // The edits belong to the song that did not open; on the song here they would hit unrelated cells.
    const next = waiting.findIndex((m) => m.type === 'full_sync');
    skip = next < 0 ? waiting.length : next;
    const lost = skip > 0 ? ` Changes from the other person that were not applied: ${skip}.` : '';
    if (client !== activeClient) {
      notify.error(`The shared song could not be opened.${lost}`);
    } else if (next < 0 && !outOfSync) {
      // One notice and one request per failure in a row: a song that never opens must not be sent for ever.
      outOfSync = true;
      notify.error(`The shared song could not be opened.${lost} It was asked for again, and changes are not shared until it opens.`
        + ' If it does not open, leave the session and join it again.');
      client?.send({ type: 'sync_request' });
    }
  }
  for (const msg of waiting.slice(skip)) {
    try {
      applyRemotePatch(msg);
    } catch (err) {
      console.error('[SongSync] could not apply a held change:', msg.type, err);
    }
  }
}

type TrackerState = ReturnType<typeof useTrackerStore.getState>;

/** Where the peer's cell stands here: in the pattern `id`, or where this side's split or join has put that row since. */
function cellPlace(patterns: Pattern[], { pi, ri }: CellOp, id: string | undefined): { pi: number; ri: number } | null {
  let place = { pi: patternPlace(patterns, pi, id), ri };
  let name = id;
  for (const move of rowMoves) {
    if (ri >= 0 && place.ri < (patterns[place.pi]?.length ?? 0)) break;
    if (move.from !== name || place.ri < move.row || place.ri >= move.row + move.count) continue;
    name = move.to;
    place = { pi: patternPlace(patterns, -1, name), ri: place.ri - move.row + move.at };
  }
  return patterns[place.pi]?.length > place.ri && place.ri >= 0 ? place : null;
}

function applyCells({ patterns, replacePattern }: TrackerState, ops: CellOp[], id: string | undefined): void {
  const byPattern = new Map<number, CellOp[]>();
  for (const op of ops) {
    const place = cellPlace(patterns, op, id);
    if (place) byPattern.set(place.pi, [...(byPattern.get(place.pi) ?? []), { ...op, ...place }]);
  }
  for (const [pi, cells] of byPattern) {
    const channels = patterns[pi].channels.map((c, ci) => {
      const mine = cells.filter((op) => op.ci === ci && c.rows[op.ri]);
      if (mine.length === 0) return c;
      const rows = [...c.rows];
      for (const { ri, cell, gone = [] } of mine) {
        rows[ri] = Object.fromEntries(Object.entries({ ...rows[ri], ...cell }).filter(([k]) => !gone.includes(k))) as unknown as TrackerCell;
      }
      return { ...c, rows };
    });
    replacePattern(pi, { ...patterns[pi], channels });
  }
}

/** The places of the patterns `ids` in this song; one it does not have is left out. */
const placesOf = (ids: string[], patterns: Pattern[]): number[] =>
  ids.map((id) => patterns.findIndex((p) => p.id === id)).filter((p) => p >= 0);

/** The peer's list with this side's own copy of each pattern, so a note typed here while the message was on its way stays. */
function applyPatternList(state: TrackerState, msg: Extract<DataChannelMsg, { type: 'pattern_list' }>): void {
  const { patterns, patternOrder } = state;
  const own = new Map(patterns.map((p) => [p.id, p]));
  const next = new Map(own);
  for (const p of msg.added) if (!own.has(p.id)) next.set(p.id, p);
  for (const { from, to } of msg.changed) {
    const mine = own.get(from.id);
    if (mine) next.set(from.id, mergePattern(mine, from, to));
  }
  for (const { from, row, count, to, at } of msg.moved) {
    const [source, target] = [own.get(from), next.get(to)];
    if (!source || !target) continue;
    next.set(to, { ...target, channels: target.channels.map((ch, c) => ({
      ...ch, rows: ch.rows.map((r, i) => (i >= at && i < at + count ? source.channels[c]?.rows[row + i - at] ?? r : r)),
    })) });
  }
  // A pattern this side put in meanwhile is not in the peer's list: it stays, at the end.
  const extra = patterns.map((p) => p.id).filter((id) => !msg.ids.includes(id) && !msg.removed.includes(id));
  const list = [...msg.ids, ...extra].flatMap((id) => next.get(id) ?? []);
  if (list.length === 0) return;
  putPatterns(state, list, placesOf(msg.order ?? patternOrder.map((p) => patterns[p]?.id), list));
}

/** Another pattern list and order; the shown pattern stays shown. */
function putPatterns({ patterns, currentPatternIndex }: TrackerState, list: Pattern[], order: number[]): void {
  const shown = list.findIndex((p) => p.id === patterns[currentPatternIndex]?.id);
  useTrackerStore.setState((s) => {
    s.patterns = list;
    s.patternOrder = order.length > 0 ? order : [0];
    s.currentPositionIndex = Math.min(s.currentPositionIndex, s.patternOrder.length - 1);
    s.currentPatternIndex = shown >= 0 ? shown : Math.min(currentPatternIndex, list.length - 1);
  });
}

export function applyRemotePatch(msg: DataChannelMsg): void {
  if (held) {
    held.push(msg);
    return;
  }
  if (msg.type === 'full_sync') {
    decides = false; // the side that sent the song does
    seenN = msg.n ?? seenN;
    // Receiving remote song — prevent auto-save from overwriting user's saved project
    clearExplicitlySaved();
    // The song goes in like every load. The apply is async: until it has landed, hold the
    // no-rebroadcast guard (its store writes echo back) and the peer's further changes (they are for this song).
    applyingRemote = true;
    held = [];
    cancelSettingsTimer(); // changes that wait there belong to the outgoing song
    const client = activeClient;
    void openSyncedSong(msg.project).then(() => releaseHeld(true, client), (err) => {
      console.error('[SongSync] could not apply the remote song:', err);
      releaseHeld(false, client);
    });
    return;
  }
  if (msg.type === 'sync_request') {
    if (activeClient) sendFullSync(activeClient);
    return;
  }
  if (outOfSync || awaitingSong) return;
  const isSetting = msg.type === 'bpm' || msg.type === 'speed' || msg.type === 'instrument' || msg.type === 'instrument_delete' || msg.type === 'mixer'
    || msg.type === 'groove' || msg.type === 'automation' || msg.type === 'hybrid_song'
    || msg.type === 'klys_song' || msg.type === 'furnace_orders' || msg.type === 'track_state';
  if (isSetting || msg.type === 'settle') flushSettings(); // a change made here that still waits goes out before the peer's value replaces it
  noteCrossing(msg);
  seenN = msg.n ?? seenN;
  if (msg.type === 'settle' && msg.seen !== sentN) return; // older than what went out from here: another one follows
  applyingRemote = true;
  const store = useTrackerStore.getState();
  try {

    if (msg.type === 'cell' || msg.type === 'patch_batch') {
      applyCells(store, msg.type === 'cell' ? [msg] : msg.ops, msg.id);

    } else if (msg.type === 'full_pattern') {
      const pi = patternPlace(store.patterns, msg.pi, msg.id);
      const own = store.patterns[pi];
      if (own) store.replacePattern(pi, msg.from ? mergePattern(own, msg.from, msg.pattern) : msg.pattern);

    } else if (msg.type === 'pattern_list') {
      applyPatternList(store, msg);

    } else if (msg.type === 'pattern_add') {
      store.importPattern(msg.pattern);

    } else if (msg.type === 'pattern_delete') {
      store.deletePattern(patternPlace(store.patterns, msg.pi, msg.id));

    } else if (msg.type === 'pattern_order') {
      const order = msg.ids ? placesOf(msg.ids, store.patterns) : msg.order;
      if (order.length === 0 || order.some((p) => !store.patterns[p])) return;
      // Not setPatternOrder: that is an undo step of this user and moves the position to the start.
      // shortcut: the position is only kept inside the list; shift it with the entries if peers with own views need it.
      useTrackerStore.setState((s) => {
        s.patternOrder = order;
        s.currentPositionIndex = Math.min(s.currentPositionIndex, order.length - 1);
      });

    } else if (msg.type === 'settle') {
      applySettle(store, msg);
      if (activeClient) settingsAreShared();

    } else if (isSetting) {
      applySettingsChange(msg);
      if (activeClient) settingsAreShared();
    }
    // peer_view and peer_cursor are handled by useCollaborationStore directly
  } finally {
    applyingRemote = false;
    const { patterns, patternOrder } = useTrackerStore.getState();
    const listChanged = patterns.length !== store.patterns.length || patterns.some((p, i) => p.id !== store.patterns[i].id)
      || patternOrder.join() !== store.patternOrder.join();
    const { markPeerEdit } = useHistoryStore.getState();
    if (patterns !== store.patterns || listChanged) markPeerEdit(listChanged);
    if (msg.type === 'settle') markPeerEdit(false);
    else if (msg.type === 'automation') markPeerEdit(false, (step) => step.curves !== undefined);
    else if (msg.type === 'hybrid_song') markPeerEdit(false, (step) => step.hybridSong !== undefined);
    else if (msg.type === 'klys_song' || msg.type === 'furnace_orders') markPeerEdit(false, (step) => step.nativeOrder !== undefined);
    else if (msg.type === 'instrument' || msg.type === 'instrument_delete') {
      markPeerEdit(false, (step) => step.modulators?.instrumentId === msg.id || !!step.instruments?.some((i) => i.id === msg.id));
    }
  }
}

// ─── Subscribe to local changes and broadcast ─────────────────────────────────

/**
 * The patterns that went when nothing else changed in the list, the last one first; else none. Sent as deletes alone:
 * as patterns moved up one place, they would overwrite what the peer typed in them at the same moment.
 */
function deletedPatterns(patterns: Pattern[], prevPatterns: Pattern[]): Array<{ pi: number; id: string }> {
  const kept = prevPatterns.filter((p) => patterns.includes(p));
  if (kept.length === prevPatterns.length || kept.length !== patterns.length || kept.some((p, i) => p !== patterns[i])) return [];
  return prevPatterns.map((p, pi) => ({ pi, id: p.id })).filter(({ pi }) => !patterns.includes(prevPatterns[pi])).reverse();
}

const idsOf = (order: number[], patterns: Pattern[]): string[] => order.flatMap((p) => patterns[p]?.id ?? []);

/** An edit that put patterns in, moved, split or joined them, as one message; false when the list is the same one, or ids repeat. */
function sendPatternList(client: CollaborationClient, now: SongPatterns, prev: SongPatterns): boolean {
  const ids = now.patterns.map((p) => p.id);
  const before = new Map(prev.patterns.map((p) => [p.id, p]));
  if (ids.join() === [...before.keys()].join() || new Set(ids).size !== ids.length || before.size !== prev.patterns.length) return false;
  const moved = movedRows(now.patterns, prev.patterns);
  rowMoves.push(...moved);
  const order = idsOf(now.patternOrder, now.patterns);
  send(client, {
    type: 'pattern_list',
    ids,
    added: now.patterns.filter((p) => !before.has(p.id)),
    removed: [...before.keys()].filter((id) => !ids.includes(id)),
    changed: now.patterns.flatMap((to) => {
      const from = before.get(to.id);
      return from && !sameJson(from, to) ? [{ from, to }] : [];
    }),
    moved,
    ...(order.join() === idsOf(prev.patternOrder, prev.patterns).join() ? {} : { order }),
  });
  return true;
}

/** The fields of a cell that changed, and the ones it lost. */
function cellChange(now: TrackerCell, was: TrackerCell | undefined): Pick<CellOp, 'cell' | 'gone'> {
  const old = (was ?? {}) as unknown as Record<string, unknown>;
  const set = Object.entries(now).filter(([k, v]) => v !== undefined && !sameJson(v, old[k]));
  const gone = Object.keys(old).filter((k) => old[k] !== undefined && now[k as keyof TrackerCell] === undefined);
  return { cell: Object.fromEntries(set), ...(gone.length > 0 ? { gone } : {}) };
}

/** Send the peer what differs between two states of the patterns and the order list (Immer ref equality). */
function sendPatternChanges(client: CollaborationClient, now: SongPatterns, prev: SongPatterns): void {
  const { patterns } = now;
  const prevPatterns = prev.patterns;
  const deleted = patterns === prevPatterns ? [] : deletedPatterns(patterns, prevPatterns);
  if (deleted.length > 0) {
    let order = prev.patternOrder;
    for (const { pi, id } of deleted) {
      send(client, { type: 'pattern_delete', pi, id });
      order = order.filter((p) => p !== pi).map((p) => (p > pi ? p - 1 : p)); // as deletePattern does at the peer
      if (order.length === 0) order = [0];
    }
    if (now.patternOrder.join() !== order.join()) send(client, { type: 'pattern_order', order: now.patternOrder, ids: idsOf(now.patternOrder, patterns) });
    return;
  }
  if (patterns !== prevPatterns && sendPatternList(client, now, prev)) return;
  for (let pi = 0; pi < patterns.length; pi++) {
    if (patterns[pi] === prevPatterns[pi]) continue;

    console.log('[SongSync] Pattern change detected at pi:', pi);
    const pat = patterns[pi];
    const prevPat = prevPatterns[pi];

    if (!prevPat) {
      // New pattern added
      send(client, { type: 'pattern_add', pattern: pat });
      continue;
    }

    // Another pattern in this place (delete, insert, move) or another shape: cells alone would leave the old name and length.
    if (pat.id !== prevPat.id || pat.name !== prevPat.name || pat.length !== prevPat.length || pat.channels.length !== prevPat.channels.length
      || pat.channels.some((ch, ci) => ch.rows.length !== prevPat.channels[ci].rows.length)) {
      rowMoves = rowMoves.filter((m) => m.from !== pat.id); // rows cut from here on are gone, not where an earlier split put theirs
      send(client, { type: 'full_pattern', ...(pat.id === prevPat.id ? { id: pat.id, from: prevPat } : {}), pi, pattern: pat });
      continue;
    }

    // Detect cell-level changes (Immer gives us row reference equality)
    const ops: CellOp[] = [];
    for (let ci = 0; ci < pat.channels.length; ci++) {
      if (pat.channels[ci] === prevPat.channels[ci]) continue;
      const ch = pat.channels[ci];
      const prevCh = prevPat.channels[ci];
      for (let ri = 0; ri < ch.rows.length; ri++) {
        // An undo writes the whole pattern: an unchanged cell would overwrite what the peer types there meanwhile.
        if (!sameJson(ch.rows[ri], prevCh?.rows[ri])) {
          ops.push({ pi, ci, ri, ...cellChange(ch.rows[ri], prevCh?.rows[ri]) });
        }
      }
    }

    if (ops.length === 0) {
      // Non-cell change (a channel's name or colour) — send full pattern
      if (!sameJson(pat, prevPat)) send(client, { type: 'full_pattern', id: pat.id, pi, pattern: pat, from: prevPat });
    } else if (ops.length === 1) {
      send(client, { type: 'cell', id: pat.id, ...ops[0] });
    } else {
      send(client, { type: 'patch_batch', id: pat.id, ops });
    }
  }

  // After the added patterns, which it may name, and before the deletes: the peer's delete then finds no entry to take out.
  if (now.patternOrder !== prev.patternOrder && now.patternOrder.join() !== prev.patternOrder.join()) {
    send(client, { type: 'pattern_order', order: now.patternOrder, ids: idsOf(now.patternOrder, patterns) });
  }

  // Deleted patterns: the ones behind moved up above, so the places at the end go, the last one first.
  if (patterns.length < prevPatterns.length) {
    for (let pi = prevPatterns.length - 1; pi >= patterns.length; pi--) {
      send(client, { type: 'pattern_delete', pi });
    }
  }
}

function cancelSettingsTimer(): void {
  if (settingsTimer) clearTimeout(settingsTimer);
  settingsTimer = null;
}

/** Both sides hold the settings of this moment. */
function settingsAreShared(): void {
  cancelSettingsTimer();
  sharedSettings = readSettings();
}

/** The effects of an Amiga Hybrid song are read with its module, which a song from a saved project has not loaded yet. */
async function loadHybridReader(): Promise<void> {
  if (!useFormatStore.getState().amigaHybridFileData || peekAmigaHybridWasm()) return;
  try {
    await getAmigaHybridWasm();
  } catch (err) {
    console.error('[SongSync] the effects of the Amiga Hybrid song are not shared:', err);
    return;
  }
  if (!activeClient || applyingRemote || outOfSync || awaitingSong) return;
  if (settingsTimer) flushSettings();
  else settingsAreShared();
}

/** Send the settings changed here since the last time, if any wait. */
function flushSettings(): void {
  if (!settingsTimer || !activeClient || !sharedSettings) return;
  const was = sharedSettings;
  settingsAreShared();
  for (const msg of settingsChanges(sharedSettings, was)) send(activeClient, msg);
}

function onSettingsChange(): void {
  if (applyingRemote || outOfSync || awaitingSong || settingsTimer) return;
  settingsTimer = setTimeout(flushSettings, SETTINGS_INTERVAL_MS);
}

function forgetCrossings(): void {
  cancelSettle();
  decides = false;
  sentN = 0;
  seenN = 0;
  sentParts.clear();
  crossedParts.clear();
}

/** `awaitSong`: nothing goes out or comes in until the creator's song has been sent or opened. */
export function startSongSync(client: CollaborationClient, awaitSong = false): void {
  forgetCrossings();
  activeClient = client;
  rowMoves = [];
  awaitingSong = awaitSong;
  settingsAreShared();
  void loadHybridReader();
  // Subscribe to tracker store — detect pattern changes via Immer ref equality
  unsubscribeTracker = useTrackerStore.subscribe((state, prev) => {
    if (applyingRemote || outOfSync || awaitingSong) return;
    sendPatternChanges(client, state, prev);
  });

  // The other stores change with every row played; only the shared parts of them count.
  unsubscribeSettings = [
    useTransportStore.subscribe((s, prev) => { if (s.bpm !== prev.bpm || s.speed !== prev.speed || s.grooveTemplateId !== prev.grooveTemplateId) onSettingsChange(); }),
    useFormatStore.subscribe((s, prev) => {
      if (s.klysNative !== prev.klysNative || s.furnaceNative !== prev.furnaceNative || s.positionTable !== prev.positionTable) onSettingsChange();
      if (s.amigaHybridFileData === prev.amigaHybridFileData) return;
      void loadHybridReader();
      onSettingsChange();
    }),
    useAutomationStore.subscribe((s, prev) => { if (s.curves !== prev.curves) onSettingsChange(); }),
    useInstrumentStore.subscribe((s, prev) => { if (s.instruments !== prev.instruments) onSettingsChange(); }),
    useMixerStore.subscribe((s, prev) => {
      if (s.channels !== prev.channels || s.sendBuses !== prev.sendBuses || s.groups !== prev.groups || s.delayCompensation !== prev.delayCompensation) onSettingsChange();
    }),
  ];
}

export function stopSongSync(): void {
  unsubscribeTracker?.();
  for (const stop of unsubscribeSettings) stop();
  unsubscribeTracker = null;
  unsubscribeSettings = [];
  cancelSettingsTimer();
  forgetCrossings();
  sharedSettings = null;
  activeClient = null;
  outOfSync = false;
  awaitingSong = false;
}
