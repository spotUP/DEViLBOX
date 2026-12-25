/** The commands AdPlug's own player holds for a song, read from the AdPlug wasm itself and not through the importer. */
import { readFileSync } from 'node:fs';
import path from 'node:path';

const dir = path.resolve(__dirname, '../../../../../public/adplug');

interface Player {
  _adplug_init(rate: number): number;
  _adplug_load(data: number, length: number, name: number): number;
  _adplug_get_note(pattern: number, row: number, channel: number): number;
  _malloc(size: number): number;
  HEAPU8: Uint8Array;
}
let player: Promise<Player> | null = null;

export interface PlayerCell { command: number; param: number }

/** Loads `file` in the one shared player and returns a reader for its cells, valid until the next call: a second song replaces the first. */
export async function playerCells(file: ArrayBuffer, name: string): Promise<(pattern: number, channel: number, row: number) => PlayerCell> {
  player ??= (async () => {
    const factory = new Function(`${readFileSync(path.join(dir, 'AdPlugPlayer.js'), 'utf8')}; return createAdPlugPlayer;`)() as
      (o: { wasmBinary: Uint8Array }) => Promise<Player>;
    const p = await factory({ wasmBinary: readFileSync(path.join(dir, 'AdPlugPlayer.wasm')) });
    p._adplug_init(48000);
    return p;
  })();
  const p = await player;
  const put = (b: Uint8Array): number => { const at = p._malloc(b.length); p.HEAPU8.set(b, at); return at; };
  if (p._adplug_load(put(new Uint8Array(file)), file.byteLength, put(new TextEncoder().encode(`${name}\0`))) !== 0) throw new Error(`AdPlug does not play ${name}`);
  return (pattern, channel, row) => {
    const packed = p._adplug_get_note(pattern, row, channel);
    return { command: (packed >> 16) & 0xff, param: packed >>> 24 };
  };
}
