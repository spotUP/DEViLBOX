/** Opens one Amiga Hybrid song in a wasm instance of its own and answers its memory (hybridBuild.ts), null when it cannot. */
import { buildHybridSong, type HybridBuildRequest } from '@engine/amigahybrid/hybridBuild';

self.onmessage = async (e: MessageEvent<HybridBuildRequest>) => {
  const post = self as unknown as Worker;
  try {
    const build = await buildHybridSong(e.data);
    post.postMessage(build, build ? [build.pages.buffer as ArrayBuffer] : []);
  } catch (err) {
    console.error('[AmigaHybrid] the build worker failed:', err);
    post.postMessage(null);
  }
};
