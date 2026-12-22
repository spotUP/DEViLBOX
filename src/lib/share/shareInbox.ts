/**
 * The author's inbox: replies waiting on shares this browser owns, and the three-way review that
 * merges one into the open song. Logic only; the toolbar button and ShareReview are glue.
 */
import { create } from 'zustand';
import { notify, useNotificationStore } from '@stores/useNotificationStore';
import { useTrackerStore } from '@stores/useTrackerStore';
import type { InstrumentChange } from '@stores/useHistoryStore';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { unpackShare, type ShareSong } from './shareContainer';
import { downloadShare, downloadReply, dismissReply, listReplies } from './shareApi';
import { currentSong, openSharedSong, ownerKeys } from './shareService';
import { useSharePromptStore } from './sharePromptStore';
import { isSameSong, mergeSongs, same, type MergeConflict, type MergeSong, type Side } from './shareMerge';

export interface WaitingReply { shareId: string; replyId: string; ownerKey: string; createdAt: number;
  /** Merged or opened here already: still on the server, no longer announced. */
  handled: boolean }

interface Review {
  reply: WaitingReply;
  /** The reply as sent, for opening it whole. */
  song: ShareSong;
  /** Null when the open song is not the shared one: then the reply can only be opened, not merged. */
  merge: { base: MergeSong; theirs: MergeSong } | null;
  conflicts: MergeConflict[];
  picks: Map<string, Side>;
  appliedFromTheirs: number;
}

interface InboxState {
  waiting: WaitingReply[];
  review: Review | null;
  busy: boolean;
}

export const useShareInboxStore = create<InboxState>(() => ({ waiting: [], review: null, busy: false }));

/**
 * The open song as the merge sees it: exported and parsed through the same path as base and theirs,
 * so load-time transforms show up on all three sides alike and never as false changes.
 */
async function mineNow(): Promise<MergeSong> {
  return parseShared((await currentSong()).song);
}

/** Parse a shared song without opening it: no store changes. */
async function parseShared(song: ShareSong): Promise<MergeSong> {
  if (song.name.toLowerCase().endsWith('.dbx')) {
    const { decompressProject } = await import('@/lib/projectCompression');
    const { savedSongToApply } = await import('@/lib/song/savedSong');
    const copy = song.bytes.slice().buffer as ArrayBuffer;
    const applied = savedSongToApply(JSON.parse(decompressProject(copy)));
    return { patterns: applied.patterns, order: applied.order, instruments: applied.instruments };
  }
  // The deck target parses on the deck's own UADE engine and applies nothing to the editor.
  const { openDeckTrack } = await import('@/lib/song/openSong');
  const companions = new Map(song.companions.map((c) => [c.name, c.bytes.slice().buffer as ArrayBuffer]));
  const { song: parsed } = await openDeckTrack({ kind: 'bytes', name: song.name, bytes: song.bytes.slice().buffer as ArrayBuffer, companions });
  return { patterns: parsed.patterns, order: parsed.songPositions, instruments: parsed.instruments };
}

const HANDLED = 'devilbox.shareRepliesHandled';
const handledIds = (): string[] => {
  try { return JSON.parse(localStorage.getItem(HANDLED) || '[]') as string[]; } catch { return []; }
};

function markHandled(replyId: string): void {
  try { localStorage.setItem(HANDLED, JSON.stringify([...handledIds().filter((id) => id !== replyId), replyId].slice(-200))); } catch { /* storage blocked: announced again at the next start */ }
  useShareInboxStore.setState((s) => ({ waiting: s.waiting.map((r) => (r.replyId === replyId ? { ...r, handled: true } : r)) }));
}

/** Shares the server no longer knows, and replies already announced: both for this page load only. */
const goneShares = new Set<string>();
const announced = new Set<string>();
let toastId: string | null = null;

function clearToast(): void {
  if (toastId) useNotificationStore.getState().removeNotification(toastId);
  toastId = null;
}

function announce(waiting: WaitingReply[]): void {
  const open = waiting.filter((r) => !r.handled);
  if (!open.some((r) => !announced.has(r.replyId))) return;
  open.forEach((r) => announced.add(r.replyId));
  clearToast();
  toastId = useNotificationStore.getState().addNotification({
    type: 'info',
    message: open.length === 1 ? 'Someone sent changes back to a song you shared.' : `${open.length} sets of changes were sent back to songs you shared.`,
    duration: 0, // stays until answered
    action: { label: 'Review Changes', run: () => void reviewNextReply() },
  });
}

let refreshing: Promise<void> | null = null;

/** Ask the server which owned shares have replies waiting, and announce new ones. Quiet when offline: what was known stays. */
export function refreshShareInbox(): Promise<void> {
  refreshing ??= (async () => {
    const found: WaitingReply[] = [];
    for (const [shareId, ownerKey] of Object.entries(ownerKeys())) {
      if (goneShares.has(shareId)) continue;
      try {
        const replies = await listReplies(shareId, ownerKey);
        if (!replies) { goneShares.add(shareId); continue; }
        for (const r of replies) found.push({ shareId, replyId: r.id, ownerKey, createdAt: r.createdAt, handled: false });
      } catch (e) {
        console.warn('[Share] inbox check failed:', e);
        found.push(...useShareInboxStore.getState().waiting.filter((r) => r.shareId === shareId));
      }
    }
    const handled = new Set(handledIds());
    const waiting = found.map((r) => ({ ...r, handled: handled.has(r.replyId) }));
    useShareInboxStore.setState({ waiting });
    announce(waiting);
  })().finally(() => { refreshing = null; });
  return refreshing;
}

export const SHARE_INBOX_POLL_MS = 60_000;

/** Check now, every minute while the page is visible, and when it becomes visible again. Returns the stop function. */
export function watchShareInbox(): () => void {
  const check = () => { if (!document.hidden) void refreshShareInbox(); };
  void refreshShareInbox();
  const timer = setInterval(check, SHARE_INBOX_POLL_MS);
  document.addEventListener('visibilitychange', check);
  return () => { clearInterval(timer); document.removeEventListener('visibilitychange', check); };
}

/** Review the oldest reply not handled yet, else one kept after handling. */
export async function reviewNextReply(): Promise<void> {
  const { waiting } = useShareInboxStore.getState();
  const next = waiting.find((r) => !r.handled) ?? waiting[0];
  if (next) await startReview(next);
}

/** Download the base and one reply, merge against the open song when it is the shared one, and open the review. */
export async function startReview(reply: WaitingReply): Promise<void> {
  clearToast();
  useShareInboxStore.setState({ busy: true });
  try {
    const song = unpackShare(await downloadReply(reply.shareId, reply.replyId, reply.ownerKey));
    let merge: Review['merge'] = null;
    let conflicts: MergeConflict[] = [];
    let appliedFromTheirs = 0;
    try {
      const base = await parseShared(unpackShare(await downloadShare(reply.shareId)));
      const mine = await mineNow();
      if (isSameSong(base, mine)) {
        const theirs = await parseShared(song);
        ({ conflicts, appliedFromTheirs } = mergeSongs(base, mine, theirs));
        merge = { base, theirs };
      }
    } catch (e) {
      // Not mergeable is no reason to withhold the reply: it can still be opened whole.
      console.warn('[Share] reply cannot be merged into the open song:', e);
    }
    useShareInboxStore.setState({ review: { reply, song, merge, conflicts, picks: new Map(), appliedFromTheirs } });
  } catch (e) {
    notify.error(e instanceof Error ? e.message : 'Could not open the reply.');
  } finally {
    useShareInboxStore.setState({ busy: false });
  }
}

/** Open the reply whole, in place of the open song (openSong saves that one as a revision first). */
export async function openTheirVersion(): Promise<void> {
  const review = useShareInboxStore.getState().review;
  if (!review) return;
  closeReview();
  try {
    await openSharedSong(review.song);
    useSharePromptStore.getState().show(review.song.name);
    markHandled(review.reply.replyId);
  } catch (e) {
    notify.error(e instanceof Error ? e.message : 'Could not open the reply.');
  }
}

/** Delete the reply from the server. Only ever on the author's own click. */
export async function deleteReply(): Promise<void> {
  const review = useShareInboxStore.getState().review;
  if (!review) return;
  const { shareId, replyId, ownerKey } = review.reply;
  try {
    await dismissReply(shareId, replyId, ownerKey);
    markHandled(replyId); // a check already under way must not announce it again
    useShareInboxStore.setState((s) => ({ review: null, waiting: s.waiting.filter((r) => r.replyId !== replyId) }));
  } catch (e) {
    notify.error(e instanceof Error ? e.message : 'Could not delete the changes.');
  }
}

export function pickSide(key: string, side: Side): void {
  const review = useShareInboxStore.getState().review;
  if (!review) return;
  const picks = new Map(review.picks).set(key, side);
  useShareInboxStore.setState({ review: { ...review, picks } });
}

export function pickAll(side: Side): void {
  const review = useShareInboxStore.getState().review;
  if (!review) return;
  useShareInboxStore.setState({ review: { ...review, picks: new Map(review.conflicts.map((c) => [c.key, side])) } });
}

export const closeReview = (): void => useShareInboxStore.setState({ review: null });

/** Write the merge into the stores as one undo step (patterns, order and instruments). The reply stays on the server: the merge covers no tempo, added channels or dub settings. */
export async function applyReview(): Promise<void> {
  const review = useShareInboxStore.getState().review;
  if (!review?.merge) return;
  const { base, theirs } = review.merge;
  const mine = await mineNow();
  const { merged } = mergeSongs(base, mine, theirs, review.picks);
  const instruments: InstrumentChange[] = [];
  for (const i of merged.instruments) {
    const m = mine.instruments.find((x) => x.id === i.id);
    if (m && same(m, i)) continue;
    const current = useInstrumentStore.getState().instruments.find((x) => x.id === i.id);
    instruments.push({ id: i.id, before: current ? structuredClone(current) : null, after: i });
  }
  // Write only what the merge changed against the parsed open song; everything else in the stores stays as loaded.
  useTrackerStore.getState().multiPatternEdit('Merge changes from a share reply', (song) => {
    merged.patterns.forEach((p, pi) => {
      const mp = mine.patterns[pi];
      const sp = song.patterns[pi];
      if (!mp || !sp) { song.patterns[pi] = p; return; }
      if (p === mp) return;
      sp.length = p.length;
      p.channels.forEach((c, ci) => {
        const sc = sp.channels[ci];
        if (!sc || c === mp.channels[ci]) return;
        c.rows.forEach((cell, r) => { if (!same(cell, mp.channels[ci]?.rows[r])) sc.rows[r] = cell; });
        sc.rows.length = c.rows.length;
      });
    });
    if (!same(merged.order, mine.order)) song.patternOrder.splice(0, song.patternOrder.length, ...merged.order);
  }, instruments);
  markHandled(review.reply.replyId);
  notify.success('Changes merged. Undo reverts the patterns, order and instruments.');
  closeReview();
}
