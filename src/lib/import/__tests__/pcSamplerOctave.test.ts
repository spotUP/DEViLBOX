/**
 * XM-family and PC-tracker sample instruments play by note number: grid 49 =
 * C-4 = OpenMPT C-5 = the sample at its own rate (relative note shifts it). The
 * native XM path named the base C3 and the rate took the ProTracker period path,
 * so banana boat's instruments rated 9.02 where libopenmpt plays 2.245; MTM and
 * RTM (createSamplerInstrument) were 4x off. Native rate at each instrument's top
 * note must equal libopenmpt's conversion of the same file.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { samplePlaybackRate } from '@engine/samplePlaybackRate';
import { shimOpenMptScriptTag } from '@lib/export/__tests__/openMptShim';

function topNotes(song: TrackerSong): Map<number, number> {
  const top = new Map<number, number>();
  for (const p of song.patterns) for (const c of p.channels) for (const r of c.rows) {
    if (r.instrument > 0 && r.note > 0 && r.note < 97) top.set(r.instrument, Math.max(top.get(r.instrument) ?? 0, r.note));
  }
  return top;
}

describe('PC sample instruments play at libopenmpt rate', () => {
  it.each([
    'src/__tests__/fixtures/classifier-corpus/banana boat ii-jogeir liljedahl.xm',
    'public/data/songs/real-tracker/odyssey.rtm',
    'public/data/songs/multi-tracker/anonymous in 4ce.mtm',
    'public/data/songs/screamtracker-stmik/futurebrain.stx',
  ])('%s', async (path) => {
    shimOpenMptScriptTag();
    const name = path.split('/').pop()!;
    const b = readFileSync(join(process.cwd(), path));
    const { parseModuleToSong } = await import('@lib/import/parseModuleToSong');
    const native = await parseModuleToSong(new File([b], name));
    const { parseWithOpenMPT } = await import('@lib/import/wasm/OpenMPTConverter');
    const omp = await parseWithOpenMPT(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, name);

    // The format name the keyboard goes by (liveSongFormat): an STX song plays as S3M but is named STX.
    const format = (native.patterns[0]?.importMetadata?.sourceFormat as string | undefined) ?? native.format;
    const nativeTop = topNotes(native);
    expect(nativeTop.size).toBeGreaterThan(0);
    const rows: string[] = [];
    let checked = 0;
    for (const [id, note] of nativeTop) {
      const ni = native.instruments.find(i => i.id === id);
      const oi = omp.instruments.find(i => i.id === id);
      if (!ni?.sample || !oi?.sample) continue;
      const n = samplePlaybackRate(ni, note, undefined, format);
      const rel = ni.metadata?.modPlayback?.relativeNote ?? 0;
      // libopenmpt's conversion drops an XM sample's relative note (banana i19
      // keeps c5Speed 8363, i25 folds it into c5Speed but names the base D#4), so
      // a relative-noted sample is checked against FT2's rule: note + relativeNote,
      // C-4 = the sample's 8363 Hz (finetune left out, see calculateBaseNote).
      const o = rel === 0
        ? samplePlaybackRate(oi, note, undefined, omp.format) * (oi.sample.sampleRate || 8363) / (ni.sample.sampleRate || 8363)
        : 2 ** ((note - 49 + rel) / 12);
      rows.push(`i${id} n${note} ${n.toFixed(3)}/${o.toFixed(3)}`);
      // Within half a semitone: native leaves finetune out, libopenmpt folds it in.
      expect(Math.abs(Math.log2(n / o)) * 12, `instrument ${id} note ${note}: ${n} vs ${o}`).toBeLessThan(0.5);
      checked++;
    }
    console.log(`[rate] ${name}: ${rows.slice(0, 6).join(' ; ')}`);
    expect(checked).toBeGreaterThan(0);
  }, 60000);
});
