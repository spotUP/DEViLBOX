/** Famicom Disk System side image (.fds, fwNES header) holding the FamiStudio FDS player: the $6000-$DFFF program, the
 *  pattern table (screen.chr) and a 1-byte boot file that writes $90 to PPU $2000 (NMI on). That NMI arrives through
 *  NMI 3 ($DFFA = fs_fdsboot in player.s) while the BIOS still loads, so the BIOS never runs its license check and no
 *  BIOS data is copied onto the disk. Layout per the nesdev wiki "FDS disk format" (block CRCs are not stored in .fds). */

export const FDS_SIDE_BYTES = 65500;

export interface FdsFile { name: string; id: number; addr: number; type: 0 | 1 | 2; data: Uint8Array } // type: 0 PRG, 1 CHR, 2 nametable

const ascii = (s: string, n: number): number[] => Array.from({ length: n }, (_, i) => (s.charCodeAt(i) || 0x20) & 0x7f);

/** One disk side: block 1 (disk info), block 2 (file count), then block 3 (header) + block 4 (data) per file; boot loads
 *  every file whose ID is at most bootId. */
export function buildFdsSide(files: FdsFile[], bootId: number, gameName = 'DVB'): Uint8Array {
  const out: number[] = [];
  const date = [0x61, 0x02, 0x21]; // BCD Showa year, month, day (1986-02-21, FDS launch); the BIOS does not check it
  out.push(0x01, ...ascii('*NINTENDO-HVC*', 14), 0x00, ...ascii(gameName, 3), 0x20, 0x00, 0x00, 0x00, 0x00, 0x00, bootId,
    0xff, 0xff, 0xff, 0xff, 0xff, ...date, 0x49, 0x61, 0x00, 0x00, 0x02, 0x00, 0x00, 0x00, 0x00, 0x00,
    ...date, 0x00, 0x80, 0x00, 0x00, 0x07, 0x00, 0x00, 0x00, 0x00);
  out.push(0x02, files.length);
  files.forEach((f, i) => {
    out.push(0x03, i, f.id, ...ascii(f.name, 8), f.addr & 0xff, f.addr >> 8, f.data.length & 0xff, f.data.length >> 8, f.type);
    out.push(0x04, ...f.data);
  });
  if (out.length > FDS_SIDE_BYTES) throw new Error(`FDS side ${out.length} bytes > ${FDS_SIDE_BYTES}`);
  const side = new Uint8Array(FDS_SIDE_BYTES);
  side.set(out);
  return side;
}

/** .fds file: fwNES header ("FDS", $1A, side count, 11 zero bytes) + one side with program, CHR and the bypass boot file. */
export function buildFamistudioFds(program: Uint8Array, chr: Uint8Array, gameName?: string): Uint8Array {
  if (program.length !== 0x8000) throw new Error(`FDS program ${program.length} bytes, expected 32768 ($6000-$DFFF)`);
  const side = buildFdsSide([
    { name: 'DVBPRG', id: 0, addr: 0x6000, type: 0, data: program },
    { name: 'DVBCHR', id: 1, addr: 0x0000, type: 1, data: chr },
    { name: 'DVBBOOT', id: 2, addr: 0x2000, type: 0, data: Uint8Array.of(0x90) }, // last boot file: PPU $2000 = $90, NMI on
    // Skipped (id > boot id) but still read: keeps the BIOS busy past the next vblank, so the NMI lands
    // through $DFFA (fs_fdsboot). Without it the BIOS rewrites $2000=$10 before that vblank and never boots.
    { name: 'DVBPAD', id: 3, addr: 0x6000, type: 0, data: new Uint8Array(0x400) },
  ], 2, gameName);
  const fds = new Uint8Array(16 + FDS_SIDE_BYTES);
  fds.set([0x46, 0x44, 0x53, 0x1a, 1]);
  fds.set(side, 16);
  return fds;
}
