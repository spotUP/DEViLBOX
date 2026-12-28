import { it } from 'vitest';
import { readFileSync, writeFileSync } from 'fs';
import { parseProTracker4File } from '@lib/import/formats/ProTracker4Parser';
import { encodeMODCell } from '@/engine/uade/encoders/MODEncoder';
import { exportProTracker4 } from '@lib/export/ProTracker4Exporter';
import { baselineOf, setGridBaseline } from '@/lib/song/gridBaseline';

it('pt4 showcase cells', async () => {
  const f = readFileSync('test-data/pt4/hyperbased-pt4-showcase-fx.mod');
  const bytes = f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength) as ArrayBuffer;
  const song = await parseProTracker4File(bytes, 'x.mod');
  const u = new Uint8Array(bytes); const out: string[] = [];
  out.push(`patterns ${song.patterns.length} ch ${song.patterns[0].channels.length} instruments ${song.instruments.length}`);
  let fileNotes = 0, gridNotes = 0, gridLost = 0, reencLost = 0, reencDiff = 0; const lostEx: string[] = []; const diffEx: string[] = [];
  for (let p = 0; p < song.patterns.length; p++) for (let r = 0; r < 64; r++) for (let c = 0; c < 32; c++) {
    const o = 1084 + p * 64 * 128 + (r * 32 + c) * 4; const per = ((u[o] & 15) << 8) | u[o + 1];
    const cell = song.patterns[p].channels[c].rows[r];
    if (per) fileNotes++;
    if (cell.note > 0 && cell.note < 97) gridNotes++; else if (per) { gridLost++; if (lostEx.length < 10) lostEx.push(`p${p} r${r} c${c + 1} per ${per} cell ${JSON.stringify(cell)}`); }
    const e = encodeMODCell(cell);
    let d = false; for (let i = 0; i < 4; i++) if (e[i] !== u[o + i]) d = true;
    if (d) { reencDiff++; const ep = ((e[0] & 15) << 8) | e[1]; if (per && !ep) reencLost++; if (diffEx.length < 15) diffEx.push(`p${p} r${r} c${c + 1} file ${[...u.slice(o, o + 4)].map(x => x.toString(16)).join(' ')} enc ${[...e].map(x => x.toString(16)).join(' ')} note ${cell.note} per ${cell.period}`); }
  }
  out.push(`fileNotes ${fileNotes} gridNotes ${gridNotes} gridLost ${gridLost} reencDiff ${reencDiff} reencLostNote ${reencLost}`, ...lostEx, ...diffEx);
  setGridBaseline(baselineOf(song.patterns));
  const ex = exportProTracker4(song).data; let nd = 0; for (let i = 0; i < u.length; i++) if (ex[i] !== u[i]) nd++;
  out.push(`unedited export differing bytes ${nd} len ${ex.length}/${u.length}`);
  writeFileSync(process.env.OUTF!, out.join('\n'));
});
