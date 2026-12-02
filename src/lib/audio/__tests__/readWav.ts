/**
 * Node-side WAV reader for the break slicer tests and tools/breaks-sweep.ts: PCM 8/16/24/32-bit
 * or 32-bit float WAV as the part of AudioBuffer the analyser reads; null for anything else.
 */
import { readFileSync } from 'node:fs';

export function readWav(path: string): AudioBuffer | null {
  const file = readFileSync(path);
  if (file.toString('latin1', 0, 4) !== 'RIFF' || file.toString('latin1', 8, 12) !== 'WAVE') return null;
  let format = 0, channels = 0, sampleRate = 0, bits = 0;
  for (let at = 12; at + 8 <= file.length;) {
    const id = file.toString('latin1', at, at + 4);
    const size = file.readUInt32LE(at + 4);
    if (id === 'fmt ') {
      format = file.readUInt16LE(at + 8);
      channels = file.readUInt16LE(at + 10);
      sampleRate = file.readUInt32LE(at + 12);
      bits = file.readUInt16LE(at + 22);
      if (format === 0xFFFE && size >= 26) format = file.readUInt16LE(at + 32);
    } else if (id === 'data') {
      const bytes = bits / 8;
      if (!channels || !(format === 1 || (format === 3 && bits === 32))) return null;
      const length = Math.floor(Math.min(size, file.length - at - 8) / (bytes * channels));
      const data = Array.from({ length: channels }, () => new Float32Array(length));
      for (let i = 0; i < length; i++) {
        for (let c = 0; c < channels; c++) {
          const o = at + 8 + (i * channels + c) * bytes;
          data[c][i] = format === 3 ? file.readFloatLE(o)
            : bits === 8 ? (file[o] - 128) / 128
              : file.readIntLE(o, bytes) / 2 ** (bits - 1);
        }
      }
      return {
        sampleRate, length, numberOfChannels: channels, duration: length / sampleRate,
        getChannelData: (c: number) => data[c],
      } as unknown as AudioBuffer;
    }
    at += 8 + size + (size & 1);
  }
  return null;
}
