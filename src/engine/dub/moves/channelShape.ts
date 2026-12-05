/**
 * channelShape — hold a channel's sound-shaping slot at an effect.
 *
 * The per-channel colours of the slot (lib/dub/channelShape.ts) as a
 * performance gesture: a High Pass thinning the skank for a bar, a Low Pass
 * dropping the bass at the phrase seam, Ring Mod on the drums, Lo-fi on the
 * chords, Wobble on a lead, Saturation pushing the bass. What each persona
 * reaches for, on which channel role, is in AutoDub's RULES.
 *
 * Params (numbers, like every move's): `effect` = index into
 * CHANNEL_SHAPE_KINDS (1 High Pass, 2 Low Pass, 3 Ring Mod, 4 Lo-fi,
 * 5 Wobble, 6 Saturation); `amount` 0..1 across that effect's parameter range.
 *
 * The move turns the strip's own slot through the store action the strip
 * control uses (setChannelDubShape), so the audio and the control move
 * together — the owner never saw a persona's filter because the move used to
 * borrow the slot behind the store and the control said Off throughout
 * (2026-12-05). Writes are transient (no lane recording). The slot the user
 * had before the first hold comes back when the last hold on the channel
 * lets go; nested holds release in any order. If the user turns the slot
 * while a move holds it, the user's choice stays.
 */
import type { DubMove } from './_types';
import { useMixerStore } from '@/stores/useMixerStore';
import { channelShapeMoveTarget, describeChannelShape, type ChannelShapeKind } from '@/lib/dub/channelShape';

interface Slot { kind: ChannelShapeKind; value: number }
interface ChannelHolds { base: Slot; written: Slot; stack: Array<{ token: number } & Slot> }

const holds = new Map<number, ChannelHolds>();
let seq = 0;

function storeSlot(ch: number): Slot | null {
  const c = useMixerStore.getState().channels[ch];
  return c ? { kind: c.dubShape ?? 'off', value: c.dubShapeValue ?? 0 } : null;
}

function write(ch: number, h: ChannelHolds, slot: Slot): void {
  useMixerStore.getState().setChannelDubShape(ch, slot.kind, slot.value, { transient: true });
  h.written = storeSlot(ch) ?? slot;
}

/** True when the slot still shows what the moves last wrote (the user has not taken it). */
function untouched(ch: number, h: ChannelHolds): boolean {
  const now = storeSlot(ch);
  return !!now && now.kind === h.written.kind && now.value === h.written.value;
}

export const channelShape: DubMove = {
  id: 'channelShape',
  kind: 'hold',
  defaults: { effect: 1, amount: 0.5 },

  execute({ channelId, params }) {
    if (channelId === undefined) return null;
    const target = channelShapeMoveTarget(params);
    if (!target) return null;
    const base = storeSlot(channelId);
    if (!base) return null;
    const ch = channelId;
    console.log(`[DubBus] channelShape ▶ ch${ch} ${describeChannelShape(target.kind, target.value)}`);
    let h = holds.get(ch);
    if (!h || !untouched(ch, h)) { h = { base, written: base, stack: [] }; holds.set(ch, h); }
    const entry = { token: ++seq, kind: target.kind, value: target.value };
    h.stack.push(entry);
    write(ch, h, entry);
    let released = false;
    return {
      update(next) {
        const t = channelShapeMoveTarget({ ...params, ...next });
        const cur = holds.get(ch);
        if (released || !t || t.kind !== entry.kind || !cur) return;
        entry.value = t.value;
        if (cur.stack[cur.stack.length - 1] === entry && untouched(ch, cur)) write(ch, cur, entry);
      },
      dispose() {
        if (released) return;
        released = true;
        const cur = holds.get(ch);
        if (!cur) return;
        const i = cur.stack.indexOf(entry);
        if (i >= 0) cur.stack.splice(i, 1);
        const mine = untouched(ch, cur);
        if (cur.stack.length === 0) holds.delete(ch);
        if (!mine) { holds.delete(ch); return; }
        write(ch, cur, cur.stack[cur.stack.length - 1] ?? cur.base);
      },
    };
  },
};
