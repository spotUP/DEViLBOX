/**
 * Length of a Furnace song that ends instead of looping, measured from its pattern data.
 *
 * Walks the order list row by row the way Furnace playback.cpp does (speeds alternate per row,
 * 09/0F change them, 0D breaks to the next order) and returns the time the last row ends plus the start of the row with the first note.
 * Returns undefined when the song loops (any 0B jump) or uses something this walker does not model.
 */
import type { FurnaceModule } from '../FurnaceSongParser';

export function furnaceSongEndSeconds(m: FurnaceModule, subsong = 0): { end: number; firstNote: number } | undefined {
  const s = m.subsongs[subsong];
  if (!s || s.hz <= 0) return undefined;
  // shortcut: grooves, virtual tempo and F0 (tempo-as-Hz) are not modelled; add them when a one-shot song needs them
  if (m.grooves.length > 0 || s.virtualTempo !== s.virtualTempoD) return undefined;
  const speeds = [...(s.speedPattern?.length ? s.speedPattern : [s.speed1, s.speed2])];
  let curSpeed = 0, ticks = 0, startRow = 0, firstNote = -1;
  for (let ord = 0; ord < s.ordersLen; ord++) {
    let next = -1;
    for (let row = startRow; row < s.patLen && next < 0; row++) {
      for (let ch = 0; ch < s.orders.length; ch++) {
        const cell = m.patterns.get(`${subsong}_${ch}_${s.orders[ch]?.[ord] ?? 0}`)?.rows[row];
        if (firstNote < 0 && cell && cell.note >= 0 && cell.note < 180) firstNote = ticks;
        for (const { type, value } of cell?.effects ?? []) {
          if (type === 0x0b || type === 0xf0 || type === 0xff) return undefined;
          if (type === 0x09 && value > 0) speeds[0] = value;
          if (type === 0x0f && value > 0) speeds[speeds.length === 2 ? 1 : 0] = value;
          if (type === 0x0d && next < 0) next = value;
        }
      }
      ticks += speeds[curSpeed] ?? 1;
      curSpeed = (curSpeed + 1) % speeds.length;
    }
    startRow = next < 0 ? 0 : next;
  }
  return { end: ticks / s.hz, firstNote: Math.max(0, firstNote) / s.hz };
}
