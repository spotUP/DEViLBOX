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
import { useAutomationStore } from '@/stores/useAutomationStore';
import { openSavedSong } from '@/lib/song/openSong';
import { reopenSavedSong } from '@/lib/song/savedSong';
import { snapshotSong } from '@/lib/song/snapshotSong';
import { clearExplicitlySaved } from '@/lib/persistence/explicitSave';
import { useHistoryStore } from '@/stores/useHistoryStore';
import { patternPlace, sameJson } from '@/lib/tracker/patternMerge';
import { notify } from '@/stores/useNotificationStore';
import type { CollaborationClient } from './CollaborationClient';
import { applySettingsChange, readSettings, settingsChanges, type SongSettings } from './songSettings';
import type { DataChannelMsg, SavedProject } from './types';
import type { Pattern } from '@typedefs';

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
let settingsTimer: ReturnType<typeof setTimeout> | null = null;
/** A turning knob sends its latest value this often, not every step. */
const SETTINGS_INTERVAL_MS = 100;

/** The part of the tracker store both sides hold alike. */
type SongPatterns = { patterns: Pattern[]; patternOrder: number[] };

// ─── Snapshot helpers ─────────────────────────────────────────────────────────

/** The current song, as every save reads it. */
export function snapshotProject(): SavedProject {
  return structuredClone(snapshotSong());
}

/** Send the peer the whole song: at the start of a session, and when the peer could not open the last one. */
export function sendFullSync(client: CollaborationClient): void {
  try {
    client.send({ type: 'full_sync', project: snapshotProject() });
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

export function applyRemotePatch(msg: DataChannelMsg): void {
  if (held) {
    held.push(msg);
    return;
  }
  if (msg.type === 'full_sync') {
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
    || msg.type === 'groove' || msg.type === 'automation';
  if (isSetting) flushSettings(); // a change made here that still waits goes out before the peer's value replaces it
  applyingRemote = true;
  const store = useTrackerStore.getState();
  try {

    if (msg.type === 'cell') {
      // Apply single-cell patch: clone the target pattern, update the cell, replace
      const { patterns, replacePattern } = store;
      const pi = patternPlace(patterns, msg.pi, msg.id);
      const pat = patterns[pi];
      if (!pat) return;
      const ch = pat.channels[msg.ci];
      if (!ch) return;
      if (msg.ri < 0 || msg.ri >= ch.rows.length) return;

      const updated: Pattern = {
        ...pat,
        channels: pat.channels.map((c, ci) => {
          if (ci !== msg.ci) return c;
          const rows = [...c.rows];
          rows[msg.ri] = { ...rows[msg.ri], ...msg.cell };
          return { ...c, rows };
        }),
      };
      replacePattern(pi, updated);

    } else if (msg.type === 'patch_batch') {
      // Group ops by pattern for efficiency
      const { patterns, replacePattern } = store;
      const byPattern = new Map<number, typeof msg.ops>();
      for (const op of msg.ops) {
        if (!byPattern.has(op.pi)) byPattern.set(op.pi, []);
        byPattern.get(op.pi)!.push(op);
      }
      for (const [sentPi, ops] of byPattern) {
        const pi = patternPlace(patterns, sentPi, msg.id);
        const pat = patterns[pi];
        if (!pat) continue;
        const channels = pat.channels.map((c, ci) => {
          const cellOps = ops.filter((o) => o.ci === ci);
          if (cellOps.length === 0) return c;
          const rows = [...c.rows];
          for (const op of cellOps) {
            if (op.ri >= 0 && op.ri < rows.length) {
              rows[op.ri] = { ...rows[op.ri], ...op.cell };
            }
          }
          return { ...c, rows };
        });
        replacePattern(pi, { ...pat, channels });
      }

    } else if (msg.type === 'full_pattern') {
      store.replacePattern(patternPlace(store.patterns, msg.pi, msg.id), msg.pattern);

    } else if (msg.type === 'pattern_add') {
      store.importPattern(msg.pattern);

    } else if (msg.type === 'pattern_delete') {
      store.deletePattern(patternPlace(store.patterns, msg.pi, msg.id));

    } else if (msg.type === 'pattern_order') {
      const { order } = msg;
      if (order.length === 0 || order.some((p) => !store.patterns[p])) return;
      // Not setPatternOrder: that is an undo step of this user and moves the position to the start.
      // shortcut: the position is only kept inside the list; shift it with the entries if peers with own views need it.
      useTrackerStore.setState((s) => {
        s.patternOrder = order;
        s.currentPositionIndex = Math.min(s.currentPositionIndex, order.length - 1);
      });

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
    if (patterns !== store.patterns || listChanged) useHistoryStore.getState().markPeerEdit(listChanged);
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

/** Send the peer what differs between two states of the patterns and the order list (Immer ref equality). */
function sendPatternChanges(client: CollaborationClient, now: SongPatterns, prev: SongPatterns): void {
  const { patterns } = now;
  const prevPatterns = prev.patterns;
  const deleted = patterns === prevPatterns ? [] : deletedPatterns(patterns, prevPatterns);
  if (deleted.length > 0) {
    let order = prev.patternOrder;
    for (const { pi, id } of deleted) {
      client.send({ type: 'pattern_delete', pi, id });
      order = order.filter((p) => p !== pi).map((p) => (p > pi ? p - 1 : p)); // as deletePattern does at the peer
      if (order.length === 0) order = [0];
    }
    if (now.patternOrder.join() !== order.join()) client.send({ type: 'pattern_order', order: now.patternOrder });
    return;
  }
  for (let pi = 0; pi < patterns.length; pi++) {
    if (patterns[pi] === prevPatterns[pi]) continue;

    console.log('[SongSync] Pattern change detected at pi:', pi);
    const pat = patterns[pi];
    const prevPat = prevPatterns[pi];

    if (!prevPat) {
      // New pattern added
      client.send({ type: 'pattern_add', pattern: pat });
      continue;
    }

    // Another pattern in this place (delete, insert, move) or another shape: cells alone would leave the old name and length.
    if (pat.id !== prevPat.id || pat.name !== prevPat.name || pat.length !== prevPat.length || pat.channels.length !== prevPat.channels.length
      || pat.channels.some((ch, ci) => ch.rows.length !== prevPat.channels[ci].rows.length)) {
      client.send({ type: 'full_pattern', ...(pat.id === prevPat.id ? { id: pat.id } : {}), pi, pattern: pat });
      continue;
    }

    // Detect cell-level changes (Immer gives us row reference equality)
    const ops: Array<{ pi: number; ci: number; ri: number; cell: typeof pat.channels[0]['rows'][0] }> = [];
    for (let ci = 0; ci < pat.channels.length; ci++) {
      if (pat.channels[ci] === prevPat.channels[ci]) continue;
      const ch = pat.channels[ci];
      const prevCh = prevPat.channels[ci];
      for (let ri = 0; ri < ch.rows.length; ri++) {
        // An undo writes the whole pattern: an unchanged cell would overwrite what the peer types there meanwhile.
        if (!sameJson(ch.rows[ri], prevCh?.rows[ri])) {
          ops.push({ pi, ci, ri, cell: ch.rows[ri] });
        }
      }
    }

    if (ops.length === 0) {
      // Non-cell change (a channel's name or colour) — send full pattern
      if (!sameJson(pat, prevPat)) client.send({ type: 'full_pattern', id: pat.id, pi, pattern: pat });
    } else if (ops.length === 1) {
      const { pi: p, ci, ri, cell } = ops[0];
      client.send({ type: 'cell', id: pat.id, pi: p, ci, ri, cell });
    } else {
      client.send({ type: 'patch_batch', id: pat.id, ops });
    }
  }

  // After the added patterns, which it may name, and before the deletes: the peer's delete then finds no entry to take out.
  if (now.patternOrder !== prev.patternOrder && now.patternOrder.join() !== prev.patternOrder.join()) {
    client.send({ type: 'pattern_order', order: now.patternOrder });
  }

  // Deleted patterns: the ones behind moved up above, so the places at the end go, the last one first.
  if (patterns.length < prevPatterns.length) {
    for (let pi = prevPatterns.length - 1; pi >= patterns.length; pi--) {
      client.send({ type: 'pattern_delete', pi });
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

/** Send the settings changed here since the last time, if any wait. */
function flushSettings(): void {
  if (!settingsTimer || !activeClient || !sharedSettings) return;
  const was = sharedSettings;
  settingsAreShared();
  for (const msg of settingsChanges(sharedSettings, was)) activeClient.send(msg);
}

function onSettingsChange(): void {
  if (applyingRemote || outOfSync || awaitingSong || settingsTimer) return;
  settingsTimer = setTimeout(flushSettings, SETTINGS_INTERVAL_MS);
}

/** `awaitSong`: nothing goes out or comes in until the creator's song has been sent or opened. */
export function startSongSync(client: CollaborationClient, awaitSong = false): void {
  activeClient = client;
  awaitingSong = awaitSong;
  settingsAreShared();
  // Subscribe to tracker store — detect pattern changes via Immer ref equality
  unsubscribeTracker = useTrackerStore.subscribe((state, prev) => {
    if (applyingRemote || outOfSync || awaitingSong) return;
    sendPatternChanges(client, state, prev);
  });

  // The other stores change with every row played; only the shared parts of them count.
  unsubscribeSettings = [
    useTransportStore.subscribe((s, prev) => { if (s.bpm !== prev.bpm || s.speed !== prev.speed || s.grooveTemplateId !== prev.grooveTemplateId) onSettingsChange(); }),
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
  sharedSettings = null;
  activeClient = null;
  outOfSync = false;
  awaitingSong = false;
}
