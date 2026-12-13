/**
 * MusicMakerParser Tests - Format capability analysis
 *
 * Covers both 4V and 8V variants.
 *
 * API:
 *   isMusicMaker4VFormat(buffer: ArrayBuffer | Uint8Array, filename?: string): boolean
 *   parseMusicMaker4VFile(buffer: ArrayBuffer, filename: string): TrackerSong  (sync, never null)
 *   isMusicMaker8VFormat(buffer: ArrayBuffer | Uint8Array, filename?: string): boolean
 *   parseMusicMaker8VFile(buffer: ArrayBuffer, filename: string): TrackerSong  (sync, never null)
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";
import {
  isMusicMaker4VFormat,
  parseMusicMaker4VFile,
  isMusicMaker8VFormat,
  parseMusicMaker8VFile,
} from "../formats/MusicMakerParser";
import { analyzeFormat, formatReportToString } from "./formatAnalysis";

const REF = resolve(import.meta.dirname, "../../../../public/data/songs");

// 4V file from MusicMaker V8/- unknown/
const FILE_4V = resolve(REF, "music-maker-4v/easystyleofmsx.mm4");
// 8V file from MusicMaker V8/- unknown/
const FILE_8V = resolve(REF, "musicmaker-v8/roetzmegoem.mm8");

function loadBuf(p: string): ArrayBuffer {
  const b = readFileSync(p);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
}

// ── Detection ─────────────────────────────────────────────────────────────────

describe("isMusicMaker4VFormat / isMusicMaker8VFormat", () => {
  it("detects axelf.mm4 as 4V", () => {
    expect(isMusicMaker4VFormat(loadBuf(FILE_4V), "axelf.mm4")).toBe(true);
  });
  it("detects crockett8.mm8 as 8V", () => {
    expect(isMusicMaker8VFormat(loadBuf(FILE_8V), "crockett8.mm8")).toBe(true);
  });
  it("rejects zeroed buffer for 4V", () => {
    expect(isMusicMaker4VFormat(new ArrayBuffer(64))).toBe(false);
  });
  it("rejects zeroed buffer for 8V", () => {
    expect(isMusicMaker8VFormat(new ArrayBuffer(64))).toBe(false);
  });
});

// ── Parse 4V file ─────────────────────────────────────────────────────────────

describe("parseMusicMaker4VFile — axelf.mm4", () => {
  it("parses without throwing", () => {
    expect(() =>
      parseMusicMaker4VFile(loadBuf(FILE_4V), "axelf.mm4")
    ).not.toThrow();
  });
  // FORM/MMV8 songs go through the sdata grid compiler (415f3b7c2a): the instruments are
  // MusicMakerSynth slots and the engine plays the PCM from the original file bytes.
  it("builds MusicMakerSynth instruments and keeps the file as engine data", () => {
    const buf = loadBuf(FILE_4V);
    const song = parseMusicMaker4VFile(buf, "axelf.mm4");
    expect(song.instruments.length).toBeGreaterThan(0);
    expect(song.instruments.every((i) => i.synthType === "MusicMakerSynth")).toBe(true);
    expect(new Uint8Array(song.musicMakerFileData!)).toEqual(new Uint8Array(buf));
  });
  it("uses 4 channels", () => {
    const song = parseMusicMaker4VFile(loadBuf(FILE_4V), "axelf.mm4");
    expect(song.numChannels).toBe(4);
  });
  it("reports format capabilities", () => {
    const song = parseMusicMaker4VFile(loadBuf(FILE_4V), "axelf.mm4");
    const report = analyzeFormat(song, "axelf.mm4");
    console.log("\n" + formatReportToString(report));
    expect(typeof report.format).toBe("string");
    expect(report.numChannels).toBeGreaterThan(0);
  });
});

// ── Parse 8V file ─────────────────────────────────────────────────────────────

describe("parseMusicMaker8VFile — crockett8.mm8", () => {
  it("parses without throwing", () => {
    expect(() =>
      parseMusicMaker8VFile(loadBuf(FILE_8V), "crockett8.mm8")
    ).not.toThrow();
  });
  it("builds MusicMakerSynth instruments and keeps the file as engine data", () => {
    const buf = loadBuf(FILE_8V);
    const song = parseMusicMaker8VFile(buf, "crockett8.mm8");
    expect(song.instruments.length).toBeGreaterThan(0);
    expect(song.instruments.every((i) => i.synthType === "MusicMakerSynth")).toBe(true);
    expect(new Uint8Array(song.musicMakerFileData!)).toEqual(new Uint8Array(buf));
  });
  it("uses 8 channels", () => {
    const song = parseMusicMaker8VFile(loadBuf(FILE_8V), "crockett8.mm8");
    expect(song.numChannels).toBe(8);
  });
  it("reports format capabilities", () => {
    const song = parseMusicMaker8VFile(loadBuf(FILE_8V), "crockett8.mm8");
    const report = analyzeFormat(song, "crockett8.mm8");
    console.log("\n" + formatReportToString(report));
    expect(typeof report.format).toBe("string");
    expect(report.numChannels).toBeGreaterThan(0);
  });
});
