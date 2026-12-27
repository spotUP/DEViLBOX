/**
 * Regression tests for project file compression (DVBZ format)
 * and NanoExporter LZMA compression.
 *
 * Guards:
 * - DVBZ compress/decompress round-trip
 * - Backward compatibility with raw JSON input
 * - NanoExporter LZMA round-trip
 * - Compression actually reduces size
 * - A song made from a module stores the module and its samples once
 */

import { describe, it, expect } from 'vitest';
import pako from 'pako';
import { compressProject, decompressProject, isCompressedProject } from '@/lib/projectCompression';
import { NanoExporter } from '@/lib/export/NanoExporter';
import type { Pattern, TrackerCell } from '@/types/tracker';
import type { InstrumentConfig } from '@/types/instrument';

// ── DVBZ Project Compression ───────────────────────────────────────────────

describe('projectCompression — DVBZ format', () => {
  const sampleProject = {
    format: 'devilbox-song',
    version: '1.0.0',
    bpm: 140,
    patterns: [{ id: 0, length: 64, channels: [] }],
    instruments: [{ id: 1, name: 'Bass', synthType: 'TB303' }],
  };

  it('round-trips JSON through compress/decompress', () => {
    const json = JSON.stringify(sampleProject);
    const compressed = compressProject(json);
    const decompressed = decompressProject(compressed);
    expect(decompressed).toBe(json);
  });

  it('compressed output starts with DVBZ magic', () => {
    const compressed = compressProject('{}');
    const bytes = new Uint8Array(compressed);
    expect(bytes[0]).toBe(0x44); // D
    expect(bytes[1]).toBe(0x56); // V
    expect(bytes[2]).toBe(0x42); // B
    expect(bytes[3]).toBe(0x5A); // Z
    expect(bytes[4]).toBe(1);    // version
  });

  it('stores uncompressed size in header', () => {
    const json = JSON.stringify(sampleProject);
    const compressed = compressProject(json);
    const view = new DataView(compressed);
    const storedSize = view.getUint32(5, true);
    const encoder = new TextEncoder();
    expect(storedSize).toBe(encoder.encode(json).length);
  });

  it('compressed output is smaller than raw JSON', () => {
    const json = JSON.stringify(sampleProject);
    const compressed = compressProject(json);
    expect(compressed.byteLength).toBeLessThan(new TextEncoder().encode(json).length);
  });

  it('isCompressedProject detects DVBZ format', () => {
    const compressed = compressProject('{}');
    expect(isCompressedProject(compressed)).toBe(true);
  });

  it('isCompressedProject rejects raw JSON', () => {
    const raw = new TextEncoder().encode('{"format":"devilbox-song"}');
    expect(isCompressedProject(raw.buffer)).toBe(false);
  });

  it('decompressProject handles raw JSON (backward compat)', () => {
    const json = '{"format":"devilbox-song","bpm":120}';
    const raw = new TextEncoder().encode(json);
    const result = decompressProject(raw.buffer);
    expect(result).toBe(json);
    expect(JSON.parse(result).bpm).toBe(120);
  });

  it('handles empty JSON object', () => {
    const json = '{}';
    const compressed = compressProject(json);
    expect(decompressProject(compressed)).toBe(json);
  });

  it('handles large project data', () => {
    const large = { data: 'x'.repeat(100000), nested: Array(1000).fill({ a: 1, b: 2 }) };
    const json = JSON.stringify(large);
    const compressed = compressProject(json);
    expect(decompressProject(compressed)).toBe(json);
    // Should achieve meaningful compression on repetitive data
    expect(compressed.byteLength).toBeLessThan(json.length / 2);
  });

  it('handles unicode content', () => {
    const json = JSON.stringify({ name: '🎵 Tëst Sóng 日本語', author: 'Ünïcödë' });
    const compressed = compressProject(json);
    expect(decompressProject(compressed)).toBe(json);
  });

  // The owner, 2026-12-26: "bambam.dbx is bigger than bambam.mod". The file held the module twice and every
  // converted instrument's sample up to three times.
  describe('a song whose instruments were turned into synths', () => {
    // Noise, so deflate finds nothing by itself: whatever stands in the file twice counts twice.
    let seed = 1;
    const noise = (length: number) => Uint8Array.from({ length }, () => (seed = (seed * 48271) % 2147483647) >> 8 & 0xff);
    const module = noise(40000);
    const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64');

    /** The WAV the MOD import makes of 8-bit module samples; a loop stands in a smpl chunk before the PCM. */
    const wavOf = (samples: Uint8Array, loop: boolean): Uint8Array => {
      const smpl = loop ? 68 : 0;
      const wav = Buffer.alloc(44 + smpl + 2 * samples.length);
      wav.write('RIFF', 0); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16);
      if (loop) { wav.write('smpl', 36); wav.writeUInt32LE(60, 40); wav[70] = 7; }
      wav.write('data', 36 + smpl); wav.writeUInt32LE(2 * samples.length, 40 + smpl);
      samples.forEach((v, i) => { wav[44 + smpl + 2 * i + 1] = v; });
      return wav;
    };
    const instrument = (id: number, wav: Uint8Array) => {
      const url = `data:audio/wav;base64,${base64(wav)}`;
      return { id, synthType: 'MonoSynth', metadata: { preservedSample: { url, baseNote: 'C3' } }, parameters: { sampleUrl: url } };
    };
    const song = (instruments: unknown[]) => JSON.stringify({
      originalModuleData: { base64: base64(module), format: 'MOD' },
      nativeEngineData: { libopenmptFileData: base64(module) },
      instruments,
    });
    const fromModule = [
      instrument(1, wavOf(module.subarray(2000, 12000), false)),
      instrument(2, wavOf(module.subarray(12000, 30000), true)),
    ];

    it('gives back the same text, samples included', () => {
      const json = song(fromModule);
      const file = compressProject(json);
      expect(new Uint8Array(file)[4]).toBe(3);
      expect(decompressProject(file)).toBe(json);
    });

    it('gives back a big song too, which is deflated', () => {
      const json = JSON.stringify({ song: song(fromModule), nativeEngineData: { bytes: base64(noise(600 * 1024)) } });
      const file = compressProject(json);
      expect(new Uint8Array(file)[4]).toBe(2);
      expect(decompressProject(file)).toBe(json);
    });

    it('holds the module once and takes the old samples from it', () => {
      // LZMA alone adds 581 bytes to this noise; a second copy of the smaller sample would add 10000.
      expect(compressProject(song(fromModule)).byteLength).toBeLessThan(module.length + 1500);
    });

    it('keeps a sample the module does not hold, once', () => {
      const own = noise(5000);
      const json = song([instrument(1, wavOf(own, false))]);
      const file = compressProject(json);
      expect(decompressProject(file)).toBe(json);
      expect(file.byteLength).toBeGreaterThan(module.length + own.length);
      expect(file.byteLength).toBeLessThan(module.length + 2 * own.length);
    });

    it('opens a file written before the module was stored once (version 1)', () => {
      const json = song(fromModule);
      const body = pako.deflate(new TextEncoder().encode(json));
      const file = new Uint8Array(9 + body.length);
      file.set([0x44, 0x56, 0x42, 0x5a, 1]);
      file.set(body, 9);
      expect(decompressProject(file.buffer)).toBe(json);
    });

    it('says so when the file comes from a newer version', () => {
      const file = compressProject('{}');
      new Uint8Array(file)[4] = 4;
      expect(() => decompressProject(file)).toThrow('newer DEViLBOX');
    });
  });
});

// ── NanoExporter LZMA Compression ──────────────────────────────────────────

function makeTestCell(note = 0, instrument = 0, volume = 0, effTyp = 0, eff = 0): TrackerCell {
  return { note, instrument, volume, effTyp, eff, effTyp2: 0, eff2: 0 };
}

function makeTestPattern(numChannels: number, numRows: number): Pattern {
  const channels = Array.from({ length: numChannels }, () => ({
    rows: Array.from({ length: numRows }, (_, i) =>
      i % 4 === 0 ? makeTestCell(48 + (i % 12), 1, 64, 0, 0) : makeTestCell()
    ),
  }));
  return { id: 0, length: numRows, channels } as unknown as Pattern;
}

function makeTestInstrument(id: number): InstrumentConfig {
  return {
    id,
    name: `Inst ${id}`,
    synthType: 'Synth',
    volume: -6,
    pan: 0,
  } as InstrumentConfig;
}

describe('NanoExporter — LZMA compression', () => {
  const instruments = [makeTestInstrument(1), makeTestInstrument(2)];
  const patterns = [makeTestPattern(4, 64)];
  const patternOrder = [0];

  it('exportCompressed produces version 2 header', () => {
    const compressed = NanoExporter.exportCompressed(instruments, patterns, patternOrder, 140, 6);
    expect(compressed[0]).toBe(0xDB);
    expect(compressed[1]).toBe(0x58);
    expect(compressed[2]).toBe(0x4E);
    expect(compressed[3]).toBe(0x21);
    expect(compressed[4]).toBe(2); // version 2 = LZMA
  });

  it('stores uncompressed size in header', () => {
    const raw = NanoExporter.export(instruments, patterns, patternOrder, 140, 6);
    const compressed = NanoExporter.exportCompressed(instruments, patterns, patternOrder, 140, 6);
    const view = new DataView(compressed.buffer, compressed.byteOffset);
    const storedSize = view.getUint32(5, true);
    expect(storedSize).toBe(raw.length);
  });

  it('LZMA compressed is smaller than raw', () => {
    const raw = NanoExporter.export(instruments, patterns, patternOrder, 140, 6);
    const compressed = NanoExporter.exportCompressed(instruments, patterns, patternOrder, 140, 6);
    expect(compressed.length).toBeLessThan(raw.length);
  });

  it('round-trips through compress/decompress', () => {
    const raw = NanoExporter.export(instruments, patterns, patternOrder, 140, 6);
    const compressed = NanoExporter.exportCompressed(instruments, patterns, patternOrder, 140, 6);
    const decompressed = NanoExporter.decompress(compressed);

    // Verify the decompressed payload matches raw v1 data
    expect(decompressed.length).toBe(raw.length);
    for (let i = 0; i < raw.length; i++) {
      expect(decompressed[i]).toBe(raw[i]);
    }
  });

  it('decompress passes through v1 uncompressed data', () => {
    const raw = NanoExporter.export(instruments, patterns, patternOrder, 140, 6);
    const passthrough = NanoExporter.decompress(raw);
    expect(passthrough).toBe(raw); // Same reference — no copy
  });

  it('decompress rejects invalid magic', () => {
    const bad = new Uint8Array([0x00, 0x00, 0x00, 0x00, 1, 0, 0, 0, 0]);
    expect(() => NanoExporter.decompress(bad)).toThrow('bad magic');
  });

  it('decompress rejects unsupported version', () => {
    const bad = new Uint8Array([0xDB, 0x58, 0x4E, 0x21, 99, 0, 0, 0, 0]);
    expect(() => NanoExporter.decompress(bad)).toThrow('Unsupported Nano version');
  });
});
