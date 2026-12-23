/**
 * PC-tracker native parsers (669, 667, FAR, PLM, ULT, STM, MDL, AMF, GT2, GDM,
 * DTM) wrote OpenMPT's own note number into the cell, 12 above the FT2 naming
 * libopenmpt's conversion and the edit bridge use (grid 49 = C-4 = OpenMPT C-5 =
 * the sample at its own rate), and built their Samplers with ProTracker naming
 * (base C3, Amiga period path). STX named its notes in ProTracker naming, 24
 * below. The native grid must name the notes libopenmpt's conversion names, the
 * Sampler must play them at the same rate, and the song must not claim MOD (the
 * edit bridge adds 36 for MOD, 12 otherwise).
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { samplePlaybackRate } from '@engine/samplePlaybackRate';
import { mapNoteToOpenMPT } from '@lib/import/wasm/OpenMPTConverter';
import { shimOpenMptScriptTag } from '@lib/export/__tests__/openMptShim';
import type { TrackerCell } from '@/types/tracker';
import { decode669Bytes, encode669Edit } from '@lib/import/formats/Format669Parser';
import { encode669Cell } from '@engine/uade/encoders/Composer667Encoder';
import { encodeFARCell } from '@engine/uade/encoders/FAREncoder';
import { encodePLMNote } from '@engine/uade/encoders/PLMEncoder';
import { encodeSTMCell } from '@engine/uade/encoders/STMEncoder';
import { ultEncoder } from '@engine/uade/encoders/ULTEncoder';
import { encodeMDLTrack } from '@engine/uade/encoders/MDLEncoder';
import { encodeAMFCell } from '@engine/uade/encoders/AMFEncoder';
import { asylumNoteToGrid } from '@lib/import/formats/AMFParser';
import { gdmEncoder, gdmModEncoder } from '@engine/uade/encoders/GDMEncoder';
import { encodeDTM204Cell } from '@engine/uade/encoders/DTMEncoder';
import { stxEncoder } from '@engine/uade/encoders/STXEncoder';

function topNotes(song: TrackerSong): Map<number, number> {
  const top = new Map<number, number>();
  for (const p of song.patterns) for (const c of p.channels) for (const r of c.rows) {
    if (r.instrument > 0 && r.note > 0 && r.note < 97) top.set(r.instrument, Math.max(top.get(r.instrument) ?? 0, r.note));
  }
  return top;
}

describe('PC native grid octave matches libopenmpt', () => {
  it.each([
    'composer-669/speed fighter.669',
    'composer-667/speed fighter.667',
    'farandole-composer/m31.far',
    'disorder-tracker-2/parity_error.plm',
    'ultra-tracker/seasons.ult',
    'scream-tracker-2/slideshow i.stm',
    'digi-trakker/mayday.mdl',
    'digi-trakker/rohadtjo.mdl',
    'advanced-music-format/avoid.amf',
    'advanced-music-format/dsmi_pan.amf',
    'graoumf-tracker-2/gimmekuh.gt2',
    'general-digimusic/breakin\'s chipsong.gdm',
    'general-digimusic/tilbury fair (remix).gdm',
    'digital-tracker-dtm/sonic subspace.dtm',
    'screamtracker-stmik/futurebrain.stx',
    'digibooster-pro/invisibility.dbm',
    'protracker-iff/rew_vibr.ptm',
  ])('%s', async (path) => {
    shimOpenMptScriptTag();
    const name = path.split('/').pop()!;
    const b = readFileSync(join(process.cwd(), 'public/data/songs', path));
    const { parseModuleToSong } = await import('@lib/import/parseModuleToSong');
    const native = await parseModuleToSong(new File([b], name));
    const { parseWithOpenMPT } = await import('@lib/import/wasm/OpenMPTConverter');
    const omp = await parseWithOpenMPT(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, name);

    const nativeTop = topNotes(native);
    const ompTop = topNotes(omp);
    const rows: string[] = [];
    for (const [id, note] of nativeTop) {
      const ni = native.instruments.find(i => i.id === id);
      const oi = omp.instruments.find(i => i.id === id);
      const n = ni?.sample ? samplePlaybackRate(ni, note, undefined, native.format) : NaN;
      const o = oi?.sample ? samplePlaybackRate(oi, note, undefined, omp.format) * (oi.sample.sampleRate || 8363) / (ni?.sample?.sampleRate || 8363) : NaN;
      rows.push(`i${id} n${note}/${ompTop.get(id)} ${n.toFixed(3)}/${o.toFixed(3)}`);
    }
    console.log(`[grid] ${name} ${native.format}/${omp.format}: ${rows.slice(0, 5).join(' ; ')}`);

    expect(nativeTop.size).toBeGreaterThan(0);
    expect(Object.fromEntries(nativeTop)).toEqual(Object.fromEntries(ompTop));
    // The edit bridge must write a grid note back as the OpenMPT note libopenmpt read.
    const [id, note] = [...nativeTop][0];
    expect(mapNoteToOpenMPT(note, native.format)).toBe(mapNoteToOpenMPT(ompTop.get(id)!, omp.format));
    let checked = 0;
    for (const [id, note] of nativeTop) {
      const ni = native.instruments.find(i => i.id === id);
      const oi = omp.instruments.find(i => i.id === id);
      if (!ni?.sample || !oi?.sample) continue;
      const n = samplePlaybackRate(ni, note, undefined, native.format);
      const o = samplePlaybackRate(oi, note, undefined, omp.format) * (oi.sample.sampleRate || 8363) / (ni.sample.sampleRate || 8363);
      // Within half a semitone: native leaves finetune out where libopenmpt folds it in.
      expect(Math.abs(Math.log2(n / o)) * 12, `instrument ${id} note ${note}: ${n} vs ${o}`).toBeLessThan(0.5);
      checked++;
    }
    expect(checked).toBeGreaterThan(0);
  }, 60000);
});

// DTM chunks are not IFF-padded: an odd-length DAIT chunk (sample 2, 25185 bytes) used to skew the chunk walk,
// so every later sample chunk was lost. Each of these instruments must carry libopenmpt's sample, same length.
describe('DTM sample chunks match libopenmpt', () => {
  const wavFrames = (buf: ArrayBuffer | undefined) => (buf ? new DataView(buf).getUint32(40, true) / 2 : 0);
  it('sonic subspace.dtm i3 i5 i14 i20 have samples of libopenmpt length', async () => {
    shimOpenMptScriptTag();
    const name = 'sonic subspace.dtm';
    const b = readFileSync(join(process.cwd(), 'public/data/songs/digital-tracker-dtm', name));
    const { parseModuleToSong } = await import('@lib/import/parseModuleToSong');
    const native = await parseModuleToSong(new File([b], name));
    const { parseWithOpenMPT } = await import('@lib/import/wasm/OpenMPTConverter');
    const omp = await parseWithOpenMPT(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, name);
    for (const id of [3, 5, 14, 20]) {
      const ni = native.instruments.find(i => i.id === id);
      const oi = omp.instruments.find(i => i.id === id);
      expect(oi?.sample?.audioBuffer, `libopenmpt i${id}`).toBeTruthy();
      expect(wavFrames(ni?.sample?.audioBuffer), `i${id} frames`).toBe(wavFrames(oi?.sample?.audioBuffer));
    }
    // The exporter writes unpadded chunks too: libopenmpt reads every sample back from our export.
    const { exportDTM } = await import('@lib/export/DTMExporter');
    const out = await (await exportDTM(native)).data.arrayBuffer();
    const back = await parseWithOpenMPT(out, name);
    for (const id of [3, 5, 14, 20]) {
      const bi = back.instruments.find(i => i.id === id);
      const oi = omp.instruments.find(i => i.id === id);
      expect(wavFrames(bi?.sample?.audioBuffer), `export i${id} frames`).toBe(wavFrames(oi?.sample?.audioBuffer));
    }
  }, 60000);
});

// Grid 49 (C-4) is OpenMPT C-5: the file byte each loader turns into C-5.
describe('PC encoders write grid C-4 as the loader byte for OpenMPT C-5', () => {
  const c4 = { note: 49, instrument: 1, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 } as TrackerCell;
  it('669 and 667: note byte 24 (loader adds 37)', () => {
    expect(encode669Edit(c4)[0] >> 2).toBe(24);
    expect(encode669Cell(c4)[0] >> 2).toBe(24);
    expect(decode669Bytes(encode669Edit(c4)).note).toBe(49);
  });
  it('FAR: note byte 25 (loader adds 36)', () => expect(encodeFARCell(c4)[0]).toBe(25));
  it('PLM: octave 4 semitone 0 (loader adds 13)', () => expect(encodePLMNote(49)).toBe(0x40));
  it('STM: octave 2 semitone 0 (loader adds 36 + 1)', () => expect(encodeSTMCell(c4)[0]).toBe(0x20));
  it('ULT: note byte 37 (loader adds 24)', () => expect(ultEncoder.encodePattern([c4], 0)[0]).toBe(37));
  it('MDL: note byte 61 (loader keeps it)', () => expect(encodeMDLTrack([c4]).slice(0, 2)).toEqual(Uint8Array.from([0x0F, 61])));
  // ASYLUM is MOD to libopenmpt (ProTracker naming: grid C-2 = 25 = OpenMPT C-5). No local ASYLUM song: unmeasured.
  it('ASYLUM: grid C-2 is note byte 48 (loader adds 13) and decodes back', () => {
    expect(encodeAMFCell({ ...c4, note: 25 })[0]).toBe(48);
    expect(asylumNoteToGrid(48)).toBe(25);
  });
  it('GDM: octave 4 semitone 0 (loader adds 13); MOD-origin grid C-2 too', () => {
    expect(gdmEncoder.encodePattern([c4], 0)[1]).toBe(0x41);
    expect(gdmModEncoder.encodePattern([{ ...c4, note: 25 }], 0)[1]).toBe(0x41);
  });
  it('DTM 2.04: BCD octave 4 semitone 0 (loader adds 12)', () => expect(encodeDTM204Cell(c4)[0]).toBe(0x41));
  it('STX: octave 2 semitone 0 (loader adds 36 + 1)', () => expect(stxEncoder.encodePattern([c4], 0)[1]).toBe(0x20));
});
