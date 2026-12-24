/**
 * NSF / NSFe -> NES cartridge (.nes, mapper 5): the file's own 6502 driver and song data, unchanged at their own addresses,
 * under the DEViLBOX player screen (public/nes/nsf/player.s, built by tools/build-nes-nsf-player.sh). Every subsong is on it.
 *
 * The driver is run on Cpu6502 first, for three reasons:
 *  - what the cartridge cannot carry is refused with its reason (bank switching during playback, foreign hardware, a PLAY
 *    that waits for its notes to end, music computed from memory the file does not fill);
 *  - its volume register stores ($4000/$4004/$4008/$400C) become a JSR to a stub that repeats the store into a shadow the
 *    level bars read (the registers are write-only). Stores the trace cannot attribute stay as they are, without a bar;
 *  - stores to registers an NSF player does not have (PPU, joypad, sprite DMA) become NOPs: on a cartridge they would hit
 *    the player screen.
 * The patched image is run again and must give the same APU writes.
 */
import { Cpu6502 } from '@lib/import/cpu/Cpu6502';
import { nesScreenText, nesScrollText, nesTitle } from './nesCartridge';

export interface NsfPlayer {
  bytes: Uint8Array;
  imageOffset: number; hostOffset: number;
  initAddr: number; playAddr: number; firstAddr: number;
  titleAddr: number; authorAddr: number; textLen: number;
  chipAddr: number; chipLen: number; scrollAddr: number; scrollLen: number; nsubAddr: number;
  stubAddr: number; stubLoadAddr: number; stubCount: number; shadowAddr: number; shadow5Addr: number;
  nmiAddr: number; resetAddr: number; irqAddr: number;
}

export interface NsfFile {
  init: number; play: number; songs: number; start: number;
  title: string; artist: string; copyright: string;
  pal: boolean; chips: number;
  /** CPU $8000-$FFFF as the player maps it before INIT. */
  image: Uint8Array;
  /** 1 for each byte of `image` that the file does not fill. */
  gaps: Uint8Array;
  /** The static 4 KB pages, when the file uses the bank registers. */
  banks: number[] | null;
}

const MMC5 = 8;
const CHIP_NAMES: ReadonlyArray<[number, string]> = [[1, 'VRC6'], [2, 'VRC7'], [4, 'FDS'], [16, 'Namco 163'], [32, 'Sunsoft 5B']];
const refuse = (reason: string): Error => new Error(`This NSF cannot be put on a cartridge: ${reason}.`);
const latin = (b: Uint8Array): string => {
  const end = b.indexOf(0), s = String.fromCharCode(...b.subarray(0, end < 0 ? b.length : end)).trim();
  return s === '<?>' || /[\x00-\x1f\x80-\x9f]/.test(s) ? '' : s; // control codes: Shift-JIS, which the screen font cannot show
};

/** Reads the header and maps the image. Throws with the reason when the file is outside what the cartridge plays. */
export function parseNsf(file: Uint8Array): NsfFile {
  const u16 = (b: Uint8Array, o: number): number => b[o] | (b[o + 1] << 8);
  const magic = String.fromCharCode(...file.subarray(0, 4));
  let load: number, init: number, play: number, region: number, chips: number, songs: number, start: number;
  let ntscUs = 0, palUs = 0, bank: Uint8Array = new Uint8Array(8), data: Uint8Array;
  let title = '', artist = '', copyright = '';
  if (magic === 'NESM' && file[4] === 0x1a && file.length > 0x80) {
    [load, init, play] = [8, 10, 12].map((o) => u16(file, o));
    songs = file[6]; start = file[7] - 1;
    [title, artist, copyright] = [0x0e, 0x2e, 0x4e].map((o) => latin(file.subarray(o, o + 32)));
    ntscUs = u16(file, 0x6e); palUs = u16(file, 0x78);
    bank = file.subarray(0x70, 0x78); region = file[0x7a]; chips = file[0x7b];
    if (file[5] >= 2 && file[0x7c] & 0x70) throw refuse('it uses NSF2 interrupts or an INIT that never returns');
    const size = file[0x7d] | (file[0x7e] << 8) | (file[0x7f] << 16);
    data = file.subarray(0x80, size ? 0x80 + size : undefined);
  } else if (magic === 'NSFE') {
    const chunks = new Map<string, Uint8Array>();
    for (let p = 4; p + 8 <= file.length;) {
      const len = u16(file, p) | (u16(file, p + 2) << 16), id = String.fromCharCode(...file.subarray(p + 4, p + 8));
      if (len < 0 || p + 8 + len > file.length) throw refuse(`its ${id} block is cut short`);
      if (id === 'NEND') break;
      chunks.set(id, file.subarray(p + 8, p + 8 + len));
      p += 8 + len;
    }
    const info = chunks.get('INFO'), code = chunks.get('DATA');
    if (!info || info.length < 8 || !code) throw refuse('it has no INFO or DATA block');
    [load, init, play] = [0, 2, 4].map((o) => u16(info, o));
    region = info[6]; chips = info[7]; songs = info[8] ?? 1; start = info[9] ?? 0;
    bank = new Uint8Array(8); bank.set((chunks.get('BANK') ?? new Uint8Array(0)).subarray(0, 8));
    const rate = chunks.get('RATE');
    if (rate) { ntscUs = u16(rate, 0); if (rate.length >= 4) palUs = u16(rate, 2); }
    if ((chunks.get('NSF2')?.[0] ?? 0) & 0x70) throw refuse('it uses NSF2 interrupts or an INIT that never returns');
    [title = '', artist = '', copyright = ''] = String.fromCharCode(...(chunks.get('auth') ?? [])).split('\0').map((t) => (t === '<?>' ? '' : t));
    data = code;
  } else throw refuse('the file is not an NSF or NSFe');

  const foreign = CHIP_NAMES.filter(([bit]) => chips & bit).map(([, name]) => name);
  if (foreign.length) throw refuse(`it needs the ${foreign.join(' and ')} sound chip`);
  if (load < 0x8000) throw refuse('it loads below $8000');
  const pal = (region & 3) === 1, us = pal ? palUs : ntscUs, frame = pal ? 19997 : 16639;
  if (us && Math.abs(us - frame) > 100) throw refuse(`it plays at ${(1e6 / us).toFixed(1)} calls a second, not once per ${pal ? 50 : 60} Hz frame`);

  const image = new Uint8Array(0x8000), gaps = new Uint8Array(0x8000).fill(1), banked = bank.some((b) => b !== 0);
  if (banked) {
    const pad = load & 0xfff;
    for (let w = 0; w < 8; w++) for (let i = 0; i < 0x1000; i++) {
      const byte = data[bank[w] * 0x1000 + i - pad];
      if (byte !== undefined) { image[w * 0x1000 + i] = byte; gaps[w * 0x1000 + i] = 0; }
    }
  } else {
    image.set(data.subarray(0, 0x10000 - load), load - 0x8000);
    gaps.fill(0, load - 0x8000, load - 0x8000 + data.length);
  }
  songs = Math.max(1, songs);
  return { init, play, songs, start: start >= 0 && start < songs ? start : 0, title, artist, copyright, pal, chips, image, gaps, banks: banked ? [...bank] : null };
}

const STORES = new Set([0x8d, 0x8e, 0x8c, 0x9d, 0x99]); // STA/STX/STY abs, STA abs,X, STA abs,Y
const METERED = new Set([0x4000, 0x4004, 0x4008, 0x400c, 0x5000, 0x5004]);
/** CPU cycles per sample bit, by the low four bits of $4010. */
const NTSC_RATES = [428, 380, 340, 320, 286, 254, 226, 214, 190, 160, 142, 128, 106, 84, 72, 54], PAL_RATES = [398, 354, 316, 298, 276, 236, 210, 198, 176, 148, 132, 118, 98, 78, 66, 50];
const START_CALLS = 3000, OTHER_CALLS = 200, MAX_SONGS = 99, INIT_CYCLES = 6_000_000, PLAY_CYCLES = 400_000, HALF_FRAME = 14_915;

interface Sites { metered: Map<number, boolean>; foreign: Map<number, boolean>; problem?: string; readsGap?: boolean; readsSampleBit?: boolean }

const LENGTHS = [10, 254, 20, 2, 40, 4, 80, 6, 160, 8, 60, 10, 14, 12, 26, 14, 12, 16, 24, 18, 48, 20, 96, 22, 192, 24, 72, 26, 16, 28, 32, 30];

/**
 * The note length counters behind reads of $4015 (four channels) and $5015 (the two MMC5 pulses): a driver may wait on them.
 * shortcut: the sample-playing bit reads 0 unless `sampleBit` is given (the warning below), model it when a driver that waits for a sample to end turns up.
 */
class LengthCounters {
  private left: number[]; private enabled = 0; private halt: boolean[];
  private channels: number; private base: number;
  constructor(channels: number, base: number) {
    this.channels = channels; this.base = base; this.left = Array(channels).fill(0); this.halt = Array(channels).fill(false);
  }
  write(a: number, v: number): void {
    const o = a - this.base, ch = o >> 2;
    if (o === 0x15) { this.enabled = v; this.left = this.left.map((n, i) => (v & (1 << i) ? n : 0)); return; }
    if (ch >= this.channels) return;
    if ((o & 3) === 0) this.halt[ch] = (v & (ch === 2 ? 0x80 : 0x20)) !== 0;
    if ((o & 3) === 3 && this.enabled & (1 << ch)) this.left[ch] = LENGTHS[v >> 3];
  }
  clock(): void { this.left = this.left.map((n, i) => (n && !this.halt[i] ? n - 1 : n)); }
  status(): number { return this.left.reduce((bits, n, i) => bits | (n ? 1 << i : 0), 0); }
}

/** Runs one song and returns its APU writes; collects the store sites (address of the opcode -> every write was of that kind). */
function trace(nsf: NsfFile, image: Uint8Array, song: number, calls: number, sites: Sites, stubs?: { at: number; code: Uint8Array }, sampleBit?: 'early' | 'late'): number[] {
  const ram = new Uint8Array(0x8000), log: number[] = [], mmc5 = (nsf.chips & MMC5) !== 0;
  if (stubs) ram.set(stubs.code, stubs.at);
  const own = new LengthCounters(4, 0x4000), extra = new LengthCounters(2, 0x5000);
  // The clock counts bus accesses (one per CPU cycle) and restarts with each call, so a stub's few cycles cannot move a status read.
  let inInit = true, vblank = 0, bus = 0, now = 0, sampleEnd = 0;
  const halfFrame = (): void => { own.clock(); extra.clock(); extra.clock(); }; // the MMC5 pair counts at 240 Hz
  const tick = (): void => { now++; if (++bus === HALF_FRAME) { bus = 0; halfFrame(); } };
  const problem = (text: string): void => { sites.problem ??= text; };
  const note = (map: Map<number, boolean>, hit: boolean): void => { const pc = cpu.opPC; if (hit) map.set(pc, map.get(pc) ?? true); else if (map.has(pc)) map.set(pc, false); };
  const plain = new Set<number>(); // sites that also wrote somewhere a NOP would lose
  const cpu: Cpu6502 = new Cpu6502({
    read: (a) => {
      tick();
      if (a >= 0x8000) { if (nsf.gaps[a - 0x8000]) sites.readsGap = true; if (a >= 0xfffa) problem('its data reaches the interrupt vectors at $FFFA'); return image[a - 0x8000]; }
      if (a < 0x2000) return ram[a & 0x7ff];
      if (a < 0x4000) return (a & 7) === 2 ? (vblank ^= 0x80) : 0;
      if (a === 0x4015) { if (sampleEnd) sites.readsSampleBit = true; return own.status() | (sampleBit && now < sampleEnd ? 16 : 0); }
      if (mmc5 && a === 0x5015) return extra.status();
      if (mmc5 && a === 0x5205) return (ram[0x5205] * ram[0x5206]) & 0xff;
      if (mmc5 && a === 0x5206) return (ram[0x5205] * ram[0x5206]) >> 8;
      return a >= 0x5c00 ? ram[a] : a >> 8;
    },
    write: (a, v) => {
      tick();
      const pc = cpu.opPC;
      if (a < 0x2000) { ram[a & 0x7ff] = v; return; }
      const apu = (a >= 0x4000 && a <= 0x4013) || a === 0x4015 || a === 0x4017 || (mmc5 && a >= 0x5000 && a <= 0x5015);
      if (apu) {
        log.push((a << 8) | v);
        (a < 0x5000 ? own : extra).write(a, v);
        if (a < 0x5000) ram[a] = v;
        if (a === 0x4015 && !(v & 16)) sampleEnd = 0;
        if (a === 0x4015 && v & 16) {
          // The bit falls when the last byte is fetched. The first is fetched at once, the second when the running output byte
          // ends, somewhere within one byte's time (it runs from power-on), and then one per byte's time.
          const later = ram[0x4013] * 16 - (sampleBit === 'late' ? 0 : 1);
          if (now >= sampleEnd) sampleEnd = ram[0x4010] & 0x40 ? Infinity : now + Math.max(0, later) * 8 * (nsf.pal ? PAL_RATES : NTSC_RATES)[ram[0x4010] & 15];
          const at = 0xc000 + ram[0x4012] * 64;
          if (at + ram[0x4013] * 16 + 1 > 0xfffa) problem('a sample reaches the interrupt vectors at $FFFA');
        }
      }
      if (METERED.has(a)) note(sites.metered, true);
      const foreign = (a >= 0x2000 && a < 0x4000) || a === 0x4014 || a === 0x4016 || (a >= 0x5000 && a < 0x5ff6 && !apu && !(mmc5 && (a === 0x5205 || a === 0x5206)) && !(stubs && pc >= 0x5c00 && pc < 0x6000));
      if (foreign) {
        if (mmc5 && a >= 0x5100) problem('it uses MMC5 memory registers');
        // An init loop over $4000-$4017 is harmless: the host sets the sprites up after INIT and strobes the pad itself.
        const harmless = inInit && (a === 0x4014 || a === 0x4016);
        if (!harmless) { note(sites.foreign, true); if (plain.has(pc)) sites.foreign.set(pc, false); } 
        else plain.add(pc);
      } else { plain.add(pc); if (sites.foreign.has(pc)) sites.foreign.set(pc, false); }
      if (nsf.banks && a >= 0x5ff8 && a < 0x6000 && v !== nsf.banks[a - 0x5ff8]) problem('it switches memory banks while it plays');
      if (a >= 0x5205 && a < 0x8000 && !(a < 0x6000 && a >= 0x5207)) ram[a] = v;
      else if (stubs && a >= 0x5c00 && a < 0x5ff0) ram[a] = v;
    },
  });
  cpu.reset(nsf.init); cpu.setA(song); cpu.setX(nsf.pal ? 1 : 0); cpu.setY(0);
  const sp = cpu.getSP();
  cpu.callSubroutine(nsf.init, INIT_CYCLES);
  if (cpu.getSP() < sp) { problem('its INIT does not return'); return log; }
  inInit = false;
  for (let i = 0; i < calls && !sites.problem; i++) {
    cpu.setA(0); cpu.setX(0); cpu.setY(0);
    const before = cpu.getSP();
    bus = 0; now = Math.max(now, (i + 1) * (nsf.pal ? 33_247 : 29_780)); halfFrame(); halfFrame();
    cpu.callSubroutine(nsf.play, PLAY_CYCLES);
    if (cpu.getSP() < before) problem('its PLAY does not return');
  }
  return log;
}

export interface NsfCartridge { rom: Uint8Array; songs: number; pal: boolean; meteredStores: number; warnings: string[] }

/** `player` must be the PAL build for a PAL-only file (parseNsf(file).pal). */
export function buildNsfCartridge(player: NsfPlayer, nsf: NsfFile, name: string): NsfCartridge {
  const songs = Math.min(MAX_SONGS, nsf.songs), warnings: string[] = [];
  if (nsf.songs > songs) warnings.push(`Only the first ${songs} of ${nsf.songs} songs are on the cartridge.`);
  const order = [nsf.start, ...Array.from({ length: songs }, (_, i) => i).filter((i) => i !== nsf.start)];
  const calls = (song: number): number => (song === nsf.start ? START_CALLS : OTHER_CALLS);
  const image = nsf.image.slice(), sites: Sites = { metered: new Map(), foreign: new Map() };
  const want: number[][] = [];
  for (const s of order) {
    want.push(trace(nsf, image, s, calls(s), sites));
    if (sites.problem) throw refuse(sites.problem);
  }
  if (sites.readsGap) { // harmless unless the music depends on what is there: a player, a console and this image each hold something else
    const filled = image.map((byte, i) => (nsf.gaps[i] ? 0xff : byte));
    const unsure = order.filter((s, i) => {
      const other: Sites = { metered: new Map(), foreign: new Map() }, got = trace(nsf, filled, s, calls(s), other);
      return other.problem || got.length !== want[i].length || got.some((w, k) => w !== want[i][k]);
    });
    if (unsure.includes(nsf.start)) throw refuse('its music depends on memory that is not in the file');
    if (unsure.length) warnings.push(`These songs depend on memory that is not in the file and may sound wrong: ${unsure.map((s) => s + 1).join(', ')}.`);
  }
  // A song that writes back the $4015 status it read while a sample plays: when the sample bit falls depends on a phase that no
  // file sets. Writes that differ between the earliest and the latest moment can differ from an NSF player's.
  if (sites.readsSampleBit) {
    const [early, late] = (['early', 'late'] as const).map((bit) => trace(nsf, nsf.image, nsf.start, START_CALLS, { metered: new Map(), foreign: new Map() }, undefined, bit));
    const differ = Math.max(early.length, late.length) - early.filter((w, k) => w === late[k]).length;
    if (differ) warnings.push(`The song writes back the sound status it reads while a sample plays: up to ${differ} of ${early.length} sound writes can differ from an NSF player.`);
  }
  const rom = player.bytes.slice(), host = (addr: number): number => player.hostOffset + addr - 0x8000;
  const inImage = (pc: number): boolean => pc >= 0x8000 && pc < 0xfff8 && STORES.has(image[pc - 0x8000]);
  for (const [pc, only] of sites.foreign) {
    if (!only || !inImage(pc)) throw refuse('its driver writes to the picture or joypad hardware');
    sites.metered.delete(pc);
    image.set([0xea, 0xea, 0xea], pc - 0x8000);
  }
  const code = new Uint8Array(player.stubCount * 7 + 1).fill(0x60);
  let n = 0;
  for (const pc of sites.metered.keys()) {
    if (n >= player.stubCount || !inImage(pc)) continue;
    const o = pc - 0x8000, op = image[o], arg = image[o + 1] | (image[o + 2] << 8);
    const mirror = arg >= 0x4f00 ? arg - 0x5000 + player.shadow5Addr : arg - 0x4000 + player.shadowAddr;
    const at = player.stubAddr + n * 7;
    code.set([op, arg & 0xff, arg >> 8, op, mirror & 0xff, mirror >> 8, 0x60], n * 7);
    image.set([0x20, at & 0xff, at >> 8], o);
    n++;
  }
  const check: Sites = { metered: new Map(), foreign: new Map() };
  order.forEach((s, i) => {
    const got = trace(nsf, image, s, calls(s), check, { at: player.stubAddr, code });
    if (check.problem || got.length !== want[i].length || got.some((w, k) => w !== want[i][k])) throw refuse(check.problem ?? 'its driver reads its own code');
  });
  const word = (o: number, v: number): void => { rom[o] = v & 0xff; rom[o + 1] = v >> 8; };
  rom.set(image, player.imageOffset);
  word(player.imageOffset + 0x7ffa, player.nmiAddr);
  word(player.imageOffset + 0x7ffc, player.resetAddr);
  word(player.imageOffset + 0x7ffe, player.irqAddr);
  rom.set(code, host(player.stubLoadAddr));
  word(host(player.initAddr), nsf.init);
  word(host(player.playAddr), nsf.play);
  rom[host(player.firstAddr)] = nsf.start < songs ? nsf.start : 0;
  rom[host(player.nsubAddr)] = songs;
  const title = nsf.title || name, chipName = nsf.chips & MMC5 ? '2A03 + MMC5' : '2A03';
  rom.set(nesTitle(title.toUpperCase(), player.textLen), host(player.titleAddr));
  rom.set(nesScreenText(nsf.artist || 'UNKNOWN', player.textLen), host(player.authorAddr));
  rom.set(nesScreenText(chipName, player.chipLen), host(player.chipAddr));
  rom.set(nesScrollText(title, { author: nsf.artist, chipName, comments: nsf.copyright }, player.scrollLen), host(player.scrollAddr));
  return { rom, songs, pal: nsf.pal, meteredStores: n, warnings };
}

/** The export dialog's entry: the imported file's bytes -> a .nes for its region. */
export async function exportNsfCartridge(file: Uint8Array, name: string): Promise<NsfCartridge> {
  const nsf = parseNsf(file), base = `${import.meta.env.BASE_URL}nes/nsf/player${nsf.pal ? '-pal' : ''}`;
  const [bin, meta] = await Promise.all([fetch(`${base}.nes`), fetch(`${base}.json`)]);
  if (!bin.ok || !meta.ok) throw new Error('The NES player could not be loaded.');
  return buildNsfCartridge({ ...(await meta.json() as Omit<NsfPlayer, 'bytes'>), bytes: new Uint8Array(await bin.arrayBuffer()) }, nsf, name);
}
