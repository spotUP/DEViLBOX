import type { FurnaceModule } from '../import/formats/FurnaceSongParser';
import { convertFurnaceNoteValue } from '../import/formats/furnace/FurnacePatternParser';
import { FurnaceSpeeds } from './furnaceSpeeds';

/** Compatibility flags of a song that change what Furnace plays, with the value a new song has. */
const FLAGS = {
  limitSlides: 0, legacyVolumeSlides: 0, compatibleArpeggio: 0, noteOffResetsSlides: 1, targetResetsSlides: 1, arpNonPorta: 0,
  brokenShortcutSlides: 0, ignoreDuplicateSlides: 0, stopPortaOnNoteOff: 0, continuousVibrato: 0, oneTickCut: 0, newInsTriggersInPorta: 1,
  arp0Reset: 1, noSlidesOnFirstTick: 0, brokenPortaLegato: 0, buggyPortaAfterSlide: 0, brokenSpeedSel: 0, e1e2StopOnSameNote: 0,
  e1e2AlsoTakePriority: 0, rowResetsArpPos: 0, resetArpPhaseOnNewNote: 0, pitchSlideSpeed: 4, delayBehavior: 2, jumpTreatment: 0,
  ignoreJumpAtEnd: 0, loopModality: 2,
} as const satisfies Record<string, number>;
export type CompatFlag = keyof typeof FLAGS;

type Fx = { type: number; value: number };

/** FurnaceSequencer.cpp:416-446: where the 0Bxx / 0Dxx effects of one row lead. order -1 = no jump, -2 = the next order. */
export function rowJump(fx: readonly Fx[], jumpTreatment: number, ignoreNext: boolean): { order: number; row: number } {
  let order = -1, row = 0;
  for (const e of fx) {
    const v = Math.max(0, e.value);
    if (e.type === 0x0b && (order === -1 || jumpTreatment === 0)) { order = v; if (jumpTreatment) row = 0; }
    if (e.type !== 0x0d || ignoreNext || (jumpTreatment === 1 && order >= 0)) continue;
    if (jumpTreatment === 2 || order < 0) order = -2;
    row = v;
  }
  return { order, row };
}

/** ignoreJumpAtEnd: 0Dxx does nothing in the last order (FurnaceSequencer.cpp:428). */
export const ignoresNextOrder = (m: Pick<FurnaceModule, 'compatFlags' | 'subsongs'>, subsong: number, order: number): boolean =>
  !!m.compatFlags?.ignoreJumpAtEnd && order >= m.subsongs[subsong].ordersLen - 1;

/**
 * Loss lines for the flags in `ignored`: only those the song sets to another value than a new song has and that
 * meet a row where the value changes the sound. Follows the sequencer's channel state row by row.
 * shortcut: EDxx rows count at the row start and slides count in linear pitch, so a slide's end can be some ticks off.
 */
export function compatFlagLosses(m: FurnaceModule, subsong: number, channels: number, ignored: readonly CompatFlag[]): string[] {
  const s = m.subsongs[subsong];
  const num = (k: CompatFlag): number => Number(m.compatFlags?.[k] ?? FLAGS[k]);
  const open = new Set(ignored.filter((k) => num(k) !== FLAGS[k])), hits = new Set<CompatFlag>();
  if (!open.size) return [];
  const hit = (k: CompatFlag): void => { if (open.has(k)) hits.add(k); };
  const cellAt = (ch: number, o: number, r: number) => m.patterns.get(`${subsong}_${ch}_${s.orders[ch]?.[o]}`)?.rows[r];
  const chans = Array.from({ length: channels }, () => ({ note: 0, old: 0, ins: -1, on: false, sounding: false, pitch: 0, target: 0, speed: 0,
    porta: false, arrived: false, short: false, lastPorta: 0, vib: 0, lastVib: 0, arp: 0, vol: Infinity, volSpeed: 0, legato: false, fine: 0x80 }));
  const speeds = new FurnaceSpeeds(s, m.grooves ?? []);
  const unit = num('pitchSlideSpeed') || 4, seen = new Set<string>();
  let o = 0, r = 0;
  for (;;) {
    if (seen.has(`${o}:${r}`)) {
      for (const [ch, c] of chans.entries()) {
        const first = cellAt(ch, o, r), v = first ? convertFurnaceNoteValue(first) : -1;
        if ((c.sounding && v < 0) || c.arp || c.vib || c.volSpeed || c.speed || c.legato || c.fine !== 0x80) hit('loopModality');
      }
      break;
    }
    seen.add(`${o}:${r}`);
    const all = s.orders.flatMap((_, ch) => cellAt(ch, o, r)?.effects ?? []);
    for (const e of all) speeds.effect(e.type, e.value);
    const jt = num('jumpTreatment'), skip = ignoresNextOrder(m, subsong, o);
    const to = (treatment: number, ignore: boolean): { o: number; r: number } => {
      const j = rowJump(all, treatment, ignore);
      const at = j.order === -1 ? (r + 1 < s.patLen ? { o, r: r + 1 } : { o: o + 1, r: 0 }) : { o: j.order === -2 ? o + 1 : j.order, r: j.row };
      return { o: at.o < s.ordersLen ? at.o : 0, r: at.r < s.patLen ? at.r : 0 };
    };
    const next = to(jt, skip), differs = (a: { o: number; r: number }): boolean => a.o !== next.o || a.r !== next.r;
    if (differs(to(FLAGS.jumpTreatment, skip))) hit('jumpTreatment');
    if (differs(to(jt, false))) hit('ignoreJumpAtEnd');
    const [first, second] = speeds.pair(), ticks = speeds.next();
    // FurnaceSequencer.cpp:1405-1415, read after the position has moved on to the next row.
    const odd = (next.r & 1) !== 0, swap = (s.patLen & 1) !== 0 && (next.o & 1) !== 0;
    if (ticks !== Math.max(1, odd !== swap ? first : second)) hit('brokenSpeedSel');
    for (const [ch, c] of chans.entries()) {
      const cell = cellAt(ch, o, r), nv = cell ? convertFurnaceNoteValue(cell) : -1, isNote = nv >= 0 && nv < 253;
      const fx = (cell?.effects ?? []).filter((e) => e.type >= 0).map((e) => ({ type: e.type, v: Math.max(0, e.value) }));
      const arpMacro = (i: number): boolean => !!m.instruments[i]?.macros.some((x) => x.code === 1 && x.length > 0);
      const newIns = !!cell && cell.instrument >= 0 && cell.instrument !== c.ins;
      if (cell && cell.instrument >= 0) c.ins = cell.instrument;
      const wasOn = c.on;
      if (nv === 253 || nv === 254) {
        if (c.porta && c.sounding) { hit('noteOffResetsSlides'); if (c.speed) hit('stopPortaOnNoteOff'); }
        c.on = c.sounding = false;
      } else if (isNote) {
        c.old = c.note; c.note = nv;
        if (c.arp) { hit('compatibleArpeggio'); hit('resetArpPhaseOnNewNote'); }
      }
      if (cell && cell.volume >= 0) c.vol = cell.volume * 256;
      let called = false, shortNow = false, last = 0;
      const stop = (): void => { c.speed = 0; c.porta = false; };
      const start = (target: number, speed: number, porta: boolean): void => { c.target = target * 128; c.speed = speed; c.porta = porta; c.arrived = false; };
      for (const { type: t, v } of fx) {
        if (t === 0x01 || t === 0x02) {
          if (last === t || last === 0x03) hit('ignoreDuplicateSlides');
          if (last === 0xe1 && num('ignoreDuplicateSlides')) hit('e1e2AlsoTakePriority');
          last = t;
          if (arpMacro(c.ins)) hit('arpNonPorta');
          if (v) { start(t === 0x01 ? 119 : -60, v, false); c.short = false; } else stop();
        } else if (t === 0x03 || t === 0x06) {
          if (t === 0x03 && v) c.lastPorta = v;
          if (!v || !c.lastPorta) stop();
          else {
            called = true; last = 0x03;
            if (c.note === c.old && !c.porta && c.pitch !== c.note * 128 && c.sounding) hit('buggyPortaAfterSlide');
            start(c.note, c.lastPorta, true); c.short = false;
          }
        } else if (t === 0xe1 || t === 0xe2) {
          if (arpMacro(c.ins)) hit('brokenShortcutSlides');
          if (v & 15) { start(c.note + (t === 0xe1 ? v & 15 : -(v & 15)), (v >> 4) * 4, true); c.short = shortNow = true; last = 0xe1; } else stop();
        } else if (t === 0x04) { if (v) c.lastVib = v; c.vib = v & 15; }
        else if (t === 0x00) { if (!v && c.arp) hit('arp0Reset'); c.arp = v; }
        else if (t === 0xea) c.legato = v > 0;
        else if (t === 0xe5) c.fine = v;
        else if (t === 0xf3 || t === 0xf4) c.volSpeed = t === 0xf3 ? v : -v;
        else if ((t === 0xec || t === 0xed || t === 0xfc || t === 0xe7) && v) {
          const fires = (mode: number): boolean => mode === 2 || v < ticks || (mode === 1 && t === 0xed && v === ticks);
          if (fires(num('delayBehavior')) !== fires(FLAGS.delayBehavior)) hit('delayBehavior');
          if (t === 0xec && v < ticks) c.sounding = false;
        }
        if (t === 0x05) c.vib = v ? c.lastVib & 15 : 0;
        if (t === 0x0a || t === 0xfa || t === 0x05 || t === 0x06) c.volSpeed = (v & 15 ? -(v & 15) : v >> 4) * (t === 0xfa ? 256 : 64);
        if (v && m.compatFlags?.linearPitch && [0x01, 0x02, 0x03, 0x06, 0xe1, 0xe2, 0xf1, 0xf2].includes(t)) hit('pitchSlideSpeed');
      }
      if (newIns && wasOn && (c.porta || called)) hit('newInsTriggersInPorta');
      if (isNote && !(called && wasOn)) {
        if (c.vib) hit('continuousVibrato');
        if (c.legato && c.porta) hit('brokenPortaLegato');
        if (c.porta && wasOn && !shortNow && !c.legato) {
          if (c.arrived) hit('targetResetsSlides');
          if (c.short) hit('e1e2StopOnSameNote');
          c.target = nv * 128;
        } else {
          if (c.sounding && wasOn && !c.legato && !called) hit('oneTickCut');
          if (!wasOn && !called && !shortNow) stop();
          c.pitch = nv * 128;
        }
        c.on = true;
      }
      if (isNote && !fx.some((e) => e.type === 0xec && e.v && e.v < ticks)) c.sounding = true;
      if (c.speed || c.volSpeed) hit('noSlidesOnFirstTick');
      if (c.arp) hit('rowResetsArpPos');
      if (c.speed) {
        const left = c.target - c.pitch, move = c.speed * unit * ticks;
        if (Math.abs(left) > move) c.pitch += Math.sign(left) * move;
        else {
          c.pitch = c.target;
          if (num('targetResetsSlides')) { if (c.porta) { c.old = c.note; c.note = c.target / 128; } stop(); } else c.arrived = true;
        }
        // 01xx / 02xx stop at 156 (FurnaceSequencer.cpp:695) and at the chip's lowest note, both counted from C-5 = 60 here.
        if (!c.porta && (c.pitch > 96 * 128 || c.pitch < -59 * 128)) hit('limitSlides');
      }
      c.vol += c.volSpeed * ticks;
      if (c.vol < 0) { hit('legacyVolumeSlides'); c.vol = c.volSpeed = 0; }
    }
    if (all.some((e) => e.type === 0xff)) break;
    ({ o, r } = next);
  }
  return [...hits].map((k) => `compatibility flag ${k} is not followed`);
}
