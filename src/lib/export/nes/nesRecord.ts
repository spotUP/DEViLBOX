/** NES exports of the live song for the export dialog: FamiStudio song data in the FamiStudio engine, as a ROM, an FDS disk or an NSFe. */
import { buildFamistudioFds } from './fdsDisk';
import { useFormatStore } from '@stores';
import { buildNsfe } from './nsfe';
import { nesChipsOf } from './nesExport';
import { buildFamistudioRom, famistudioPlayerName, furnaceToFamistudio, type FamistudioMeta } from './famistudioSong';
import { liveFurnaceModule } from '../liveFurModule';

/** NES cartridge: the live song as FamiStudio song data inside the FamiStudio sound engine ROM (2A03 on NROM, or on an FME-7 board when the music is past 16 KB; plus the three VRC6 channels on a mapper-24 board, or the two MMC5 pulses on a mapper-5 board; other expansion chips are dropped and listed in the warnings). `nsfe`: the same engine and data as an NSFe file. */
export async function exportNesFamistudioRom(title: string, author?: string, format: 'nes' | 'nsfe' = 'nes'): Promise<{ rom: Uint8Array; warnings: string[]; ext: 'nes' | 'fds' | 'nsfe' }> {
  const native = useFormatStore.getState().furnaceNative;
  if (!nesChipsOf(native?.chipIds, native?.chipFlags).includes('nes')) throw new Error('This song has no NES 2A03 channels.');
  const base = import.meta.env.BASE_URL;
  const load = async (name: string): Promise<{ player: ArrayBuffer; meta: FamistudioMeta }> => {
    const [player, meta] = await Promise.all([
      fetch(`${base}nes/famistudio/${name}.${name === 'player-fds' ? 'bin' : 'nes'}`).then((r) => r.arrayBuffer()),
      fetch(`${base}nes/famistudio/${name}.json`).then((r) => r.json() as Promise<FamistudioMeta>),
    ]);
    return { player, meta };
  };
  const [plain, live] = await Promise.all([load('player'), liveFurnaceModule()]);
  const song = furnaceToFamistudio(live.module, live.subsong, plain.meta.dpcmCap);
  // 2A03 + VRC6: the mapper-24 build of the same engine; 2A03 + MMC5: the mapper-5 build; music past 16 KB: the 24 KB builds at $6000 (FME-7 / VRC6 + PRG RAM)
  const name = famistudioPlayerName(song);
  const { player, meta } = name === 'player' ? plain : await load(name);
  const rom = buildFamistudioRom(new Uint8Array(player), meta, song, { title, author });
  const warnings = [...live.warnings, ...song.lossy.map((l) => `Not carried to the FamiStudio engine: ${l}`)];
  if (format === 'nsfe') return { rom: buildNsfe(rom, meta, song, { title, author }), ext: 'nsfe', warnings };
  // FDS: the player is a raw $6000-$DFFF RAM image; it goes on a .fds disk side with the pattern table. The BIOS is the user's.
  if (song.chip === 'fds') {
    const chrBuf: ArrayBuffer = await (await fetch(`${base}nes/screen.chr`)).arrayBuffer();
    const chr = new Uint8Array(chrBuf);
    return { rom: buildFamistudioFds(rom, chr), ext: 'fds', warnings };
  }
  return { rom, ext: 'nes', warnings };
}
