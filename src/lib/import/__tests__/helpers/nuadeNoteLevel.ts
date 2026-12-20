/** Peak level of a song on its own nuade player, headless: the product's WASM module, no speakers. */
import { NuadeHeadless } from '@/engine/nuade/nuadeHeadless';

export async function nuadePeak(song: Uint8Array, fileName: string, playerId: string, frames = 24000): Promise<number> {
  const player = await NuadeHeadless.create();
  player.open(song, fileName, playerId);
  player.start(player.defaultSubsong);
  let peak = 0;
  for (let done = 0; done < frames; done += 1200) {
    for (const s of player.render(1200).stereo) peak = Math.max(peak, Math.abs(s));
  }
  player.close();
  return peak;
}
