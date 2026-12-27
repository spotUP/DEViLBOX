/**
 * The song data of a format that the tracker store does not hold, as songSettings shares it: the patterns and sequences
 * of a klystrack song, the order matrix of a Furnace song and the TRACK STATE table of a ProTrekkr song. Each is null when
 * no such song is loaded. A message holds the state before and after an edit, and only the difference goes in.
 */
import { useFormatStore } from '@/stores/useFormatStore';
import { mergeValue, sameJson } from '@/lib/tracker/patternMerge';
import { mergeKlysOrder } from '@/engine/klystrack/klysOrder';
import { writeKlysSong } from '@/components/klystrack/klysEdit';
import { setProTrekkrTrackState } from '@/engine/protrekkr/protrekkrLiveEdits';
import type { DataChannelMsg, FurnaceOrders } from './types';

type FormatOrderMsg = Extract<DataChannelMsg, { type: 'klys_song' | 'furnace_orders' | 'track_state' }>;

export function readFormatOrders() {
  const { klysNative, furnaceNative, protrekkrFileData, positionTable } = useFormatStore.getState();
  return {
    // Until the engine has read the file the parser's placeholders stand there: the song coming in is no edit.
    klysSong: klysNative && klysNative.instrumentsFrom !== 'stub'
      ? { patterns: klysNative.patterns, sequences: klysNative.sequences, songLength: klysNative.songLength, loopPoint: klysNative.loopPoint } : null,
    furnaceOrders: furnaceNative?.subsongs.map(({ orders, ordersLen }): FurnaceOrders => ({ orders, ordersLen })) ?? null,
    /** `On` or `Off` by track and position. The table belongs to other formats too, which have no edits in it. */
    trackState: protrekkrFileData && positionTable ? positionTable.voices.map((v) => v.rows.map((r) => r[0])) : null,
  };
}
export type FormatOrders = ReturnType<typeof readFormatOrders>;

/** The messages that bring a peer from `was` to `now`. */
export function formatOrderChanges(now: FormatOrders, was: FormatOrders): FormatOrderMsg[] {
  const out: FormatOrderMsg[] = [];
  if (now.klysSong && was.klysSong) {
    const { patterns: before, ...from } = was.klysSong;
    const { patterns: after, ...to } = now.klysSong;
    const patterns = after.flatMap((p, index) => (before[index] && p !== before[index] && !sameJson(p, before[index]) ? [{ index, from: before[index], to: p }] : []));
    const order = from.sequences !== to.sequences || from.songLength !== to.songLength || from.loopPoint !== to.loopPoint;
    if (patterns.length > 0 || (order && !sameJson(from, to))) out.push({ type: 'klys_song', from, to, patterns });
  }
  now.furnaceOrders?.forEach((to, subsong) => {
    const from = was.furnaceOrders?.[subsong];
    if (from && (from.ordersLen !== to.ordersLen || (from.orders !== to.orders && !sameJson(from.orders, to.orders)))) out.push({ type: 'furnace_orders', subsong, from, to });
  });
  const cells = now.trackState?.flatMap((rows, track) => rows.flatMap((state, position) => {
    const before = was.trackState?.[track]?.[position];
    return before !== undefined && before !== state ? [{ track, position, on: state === 'On' }] : [];
  })) ?? [];
  if (cells.length > 0) out.push({ type: 'track_state', cells });
  return out;
}

export function applyFormatOrderChange(msg: FormatOrderMsg): void {
  if (msg.type === 'klys_song') applyKlysSong(msg);
  else if (msg.type === 'furnace_orders') applyFurnaceOrders(msg);
  else for (const { position, track, on } of msg.cells) setProTrekkrTrackState(position, track, on);
}

function applyKlysSong({ from, to, patterns }: Extract<FormatOrderMsg, { type: 'klys_song' }>): void {
  const now = readFormatOrders().klysSong;
  if (!now) return;
  const { patterns: own, ...order } = now;
  // Rows put in or taken out here at the same moment go into the peer's song instead. Neither fits: the message goes in
  // whole, as an order list does, and the settle makes both sides alike.
  const crossed = () => (to.songLength === from.songLength ? mergeKlysOrder(to, from, order) : null);
  const next = sameJson(from, to) ? order : mergeKlysOrder(order, from, to, true) ?? crossed() ?? to;
  const changed = new Map(patterns.map((p) => [p.index, p]));
  writeKlysSong({ ...next, patterns: own.map((p, i) => {
    const c = changed.get(i);
    return c ? mergeValue(p, c.from, c.to) : p;
  }) });
}

/** `now` with the edit `from` -> `to` applied: entries one by one, or a row put in or taken out with the other rows as they are here. */
function mergeFurnaceOrders(now: FurnaceOrders, from: FurnaceOrders, to: FurnaceOrders): FurnaceOrders {
  if (sameJson(now, to)) return now;
  // A row put in or taken out here at the same moment goes into the peer's matrix instead.
  if (now.ordersLen !== from.ordersLen) return to.ordersLen === from.ordersLen ? mergeFurnaceOrders(to, from, now) : to;
  if (from.ordersLen === to.ordersLen) return { ordersLen: now.ordersLen, orders: mergeValue(now.orders, from.orders, to.orders) };
  const same = (a: number, b: number) => from.orders.every((o, ch) => o[a] === to.orders[ch]?.[b]);
  const shorter = Math.min(from.ordersLen, to.ordersLen);
  let head = 0;
  while (head < shorter && same(head, head)) head++;
  let tail = 0;
  while (tail < shorter - head && same(from.ordersLen - 1 - tail, to.ordersLen - 1 - tail)) tail++;
  return {
    ordersLen: to.ordersLen,
    orders: now.orders.map((o, ch) => [...o.slice(0, head), ...(to.orders[ch] ?? []).slice(head, to.ordersLen - tail), ...o.slice(from.ordersLen - tail)]),
  };
}

function applyFurnaceOrders({ subsong, from, to }: Extract<FormatOrderMsg, { type: 'furnace_orders' }>): void {
  const native = useFormatStore.getState().furnaceNative;
  const now = native?.subsongs[subsong];
  if (!native || !now) return;
  const next = mergeFurnaceOrders({ orders: now.orders, ordersLen: now.ordersLen }, from, to);
  if (next.ordersLen === now.ordersLen && subsong === native.activeSubsong) {
    // Entry by entry through the matrix's own setter, which also tells the running sequencer.
    next.orders.forEach((order, ch) => order.forEach((pattern, position) => {
      if (pattern !== now.orders[ch][position]) useFormatStore.getState().setFurnaceOrderEntry(ch, position, pattern);
    }));
    return;
  }
  useFormatStore.setState((s) => { if (s.furnaceNative) Object.assign(s.furnaceNative.subsongs[subsong], structuredClone(next)); });
}
