/**
 * Furnace's per-row speed state (playback.cpp): 09 sets speed 1, or with grooves selects groove N and restarts it; 0F sets
 * speed 2 only when the list has two entries and the song has no grooves, else speed 1; each row takes the next entry.
 * Old files with no speed list play as two speeds (song.cpp), so the start list is [speed1, speed2] there.
 * shortcut: brokenSpeedSel (row/order parity picks the speed) is a loss line (furnaceCompatLosses.ts); model it here when a song needs it.
 */
export class FurnaceSpeeds {
  private list: number[];
  private cur = 0;
  private readonly grooves: ReadonlyArray<{ len: number; val: number[] }>;
  constructor(s: { speed1: number; speed2: number; speedPattern?: number[] }, grooves: ReadonlyArray<{ len: number; val: number[] }> = []) {
    this.grooves = grooves;
    this.list = s.speedPattern?.length ? [...s.speedPattern] : [s.speed1, s.speed2];
  }
  /** One effect of the row; an empty value (-1) counts as 0, as in Furnace. */
  effect(type: number, value: number): void {
    const v = value < 0 ? 0 : value & 255;
    if (type === 0x09) {
      if (!this.grooves.length) { if (v > 0) this.list[0] = v; }
      else if (v < this.grooves.length) { const g = this.grooves[v]; this.list = g.val.slice(0, Math.max(1, g.len)); this.cur = 0; }
    } else if (type === 0x0f && v > 0) this.list[this.list.length === 2 && !this.grooves.length ? 1 : 0] = v;
  }
  /** The two speeds brokenSpeedSel chooses from. */
  pair(): [number, number] { return [this.list[0], this.list[1] ?? this.list[0]]; }
  /** Ticks of the row whose effects were just applied. */
  next(): number {
    if (this.cur >= this.list.length) this.cur = 0;
    return Math.max(1, this.list[this.cur++]);
  }
}
