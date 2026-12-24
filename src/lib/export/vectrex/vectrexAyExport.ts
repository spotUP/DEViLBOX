import type { FurnaceModule } from '@lib/import/formats/FurnaceSongParser';
import { furnaceToPt3 } from '../zx/pt3Song';
import { liveAyModule } from '../zx/zxPt3Export';
import { VECTREX_AY_CLOCK } from './pt3Tables';
import { buildVectrexPt3Cartridge, fetchVectrexPlayer, type VectrexPlayer } from './vectrexCartridge';

/** The Vectrex PT3 player is called 50 times a second. */
const PLAYER_HZ = 50;

export function vectrexPt3Song(m: FurnaceModule, player: VectrexPlayer, title: string, author: string, subsong = 0): ReturnType<typeof furnaceToPt3> {
  return furnaceToPt3(m, subsong, title, author, VECTREX_AY_CLOCK, PLAYER_HZ, player.maxCartridge - player.dataOffset);
}

/** The live AY song, as loaded or edited, as a Vectrex cartridge: PT3 song data for the 6809 port of the PT3 player. */
export async function exportVectrexAyCartridge(title: string, author = ''): Promise<{ bin: Uint8Array; moduleBytes: number; seconds: number; warnings: string[] }> {
  const live = await liveAyModule('vectrex');
  const player = await fetchVectrexPlayer();
  const song = vectrexPt3Song(live.module, player, title, author, live.subsong);
  return { ...buildVectrexPt3Cartridge(song.module, player, title.slice(0, 16), author || undefined), seconds: song.frames / PLAYER_HZ, warnings: [...live.warnings, ...song.lossy] };
}
