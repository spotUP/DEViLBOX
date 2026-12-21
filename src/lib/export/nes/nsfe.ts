/**
 * NSFe export: the FamiStudio engine ROM without its iNES header and CHR, plus the NSF entry points of the same player
 * (public/nes/famistudio/player.s fs_nsfinit / fs_nsfplay). The song is data played by the engine, never a register recording.
 * FDS is refused: its player is a RAM image at $6000-$DFFF, not a banked PRG.
 */
import { nesTitle } from './nesCartridge';
import type { FamistudioMeta, FamistudioSong } from './famistudioSong';

/** NSF expansion chip bit; the 2A03 needs none. */
const EXPANSION_BIT: Record<string, number> = { vrc6: 1, vrc7: 2, mmc5: 8, n163: 16, s5b: 32 };

const ascii = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0x7f);
const zstr = (s: string) => Uint8Array.from([...nesTitle(s, s.length), 0]);
const cat = (...parts: Uint8Array[]) => { const o = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let i = 0; for (const p of parts) { o.set(p, i); i += p.length; } return o; };
const le16 = (n: number) => Uint8Array.from([n & 0xff, (n >> 8) & 0xff]);
const chunk = (id: string, data: Uint8Array) => cat(Uint8Array.from([data.length & 0xff, (data.length >> 8) & 0xff, (data.length >> 16) & 0xff, data.length >>> 24]), ascii(id), data);

/** `rom`: the buildFamistudioRom image of `song` for the player `meta` describes. */
export function buildNsfe(rom: Uint8Array, meta: FamistudioMeta, song: Pick<FamistudioSong, 'chip' | 'pal'>, info: { title: string; author?: string }): Uint8Array {
  if (song.chip === 'fds') throw new Error('NSFe export does not support FDS songs. Use the NES ROM export, which writes a disk image.');
  if (!meta.nsfInitAddr || !meta.nsfPlayAddr) throw new Error('The NES player image has no NSF entry points; rebuild it with tools/build-nes-famistudio-player.sh.');
  const data = rom.subarray(16, 16 + rom[4] * 0x4000);
  const page = (meta.prgOffset - 16) / 0x1000; // 4 KB page at $8000
  return cat(
    ascii('NSFE'),
    // No RATE chunk: Mesen2 rejects the file with it. PLAY runs at the console frame rate, like the ROM's NMI.
    chunk('INFO', cat(le16(0x8000), le16(meta.nsfInitAddr), le16(meta.nsfPlayAddr), Uint8Array.from([song.pal ? 1 : 0, EXPANSION_BIT[song.chip ?? ''] ?? 0, 1, 0]))),
    ...(data.length > 0x8000 ? [chunk('BANK', Uint8Array.from({ length: 8 }, (_, i) => page + i))] : []),
    chunk('auth', cat(zstr(info.title), zstr(info.author ?? ''), zstr(''), zstr('DEViLBOX'))),
    chunk('tlbl', zstr(info.title)),
    chunk('DATA', data),
    chunk('NEND', new Uint8Array(0)),
  );
}
