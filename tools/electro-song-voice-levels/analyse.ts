/**
 * Voice levels of Duty Cycle, step 3 of 3: the loudness of every voice as heard in the app.
 * Run: npx tsx --tsconfig tsconfig.app.json tools/electro-song-voice-levels/analyse.ts <recording.json> <song.dbx as it played> [--drop 5,6] [--write]
 * Per line: K-weighted power over 400 ms blocks while its note sounds, gated as in ITU-R BS.1770 (-70 LUFS, then 10 dB
 * under the mean), and the rest of the mix under those blocks. --drop leaves out song positions; --write stores the
 * table the level test reads (src/lib/song/__tests__/dutyCycleVoiceLevels.json).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { decompressProject } from '../../src/lib/projectCompression';

type Cell = { note: number; instrument: number };
type Song = { instruments: { id: number; name: string; volume: number }[]; patterns: { channels: { rows: Cell[] }[] }[]; mixer: { channels: { insertEffects?: { type: string; parameters: Record<string, number | string> }[] }[] } };
const [file, songFile] = process.argv.slice(2);
const drop = (process.argv.includes('--drop') ? process.argv[process.argv.indexOf('--drop') + 1] : '').split(',').filter(Boolean).map(Number);
let recording = JSON.parse(readFileSync(file, 'utf8')) as { result?: string; names: string[]; rows: number[][] };
if (recording.result) recording = JSON.parse(recording.result);
const bytes = readFileSync(songFile);
const song = JSON.parse(decompressProject(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer)) as Song;
const col = (name: string): number => 3 + 2 * recording.names.indexOf(name);
const CHANNEL: Record<string, number> = { vox: 5, throat: 6, sam: 7, copy: 8, paul: 9, reader: 10, tutor: 11, vera: 12, mia: 13, abel: 14, kid: 15 };
const power = (dB: number): number => 10 ** (dB / 10), mean = (a: number[]): number => a.reduce((s, x) => s + x, 0) / Math.max(1, a.length);
const lufs = (p: number): number => -0.691 + 10 * Math.log10(p), FLOOR = power(-70 + 0.691);
const found: { position: number; who: string; id: number; lufs: number; music: number; viaStrip: boolean }[] = [];
song.patterns.forEach((pattern, position) => {
  if (drop.includes(position)) return;
  for (const [who, channel] of Object.entries(CHANNEL)) {
    const rows = pattern.channels[channel].rows;
    let start = -1, id = 0;
    for (let r = 0; r <= rows.length; r++) {
      const cell = rows[r];
      if (cell && cell.note > 0 && cell.note < 97 && start < 0) { start = r; id = cell.instrument; }
      if ((cell && cell.note !== 97) || start < 0) continue;
      // A block covers the 400 ms before its poll: about three rows.
      const polls = recording.rows.filter((x) => x[1] === position && x[2] >= start + 3 && x[2] <= Math.min(r + 3, 63));
      const strip = polls.map((x) => power(x[col(who)])), bus = polls.map((x) => power(x[col('synth')]));
      // A voice that leaves its strip silent sounds on the shared synth bus.
      const viaStrip = mean(strip) > FLOOR, own = viaStrip ? strip : bus;
      const gate = Math.max(FLOOR, mean(own.filter((p) => p > FLOOR)) / 10), kept = polls.map((_, n) => n).filter((n) => own[n] > gate);
      if (kept.length) found.push({ position, who, id, viaStrip, lufs: lufs(mean(kept.map((n) => own[n]))), music: lufs(mean(kept.map((n) => Math.max(power(polls[n][col('pre')]) - own[n], power(polls[n][col('pre')]) * 0.03)))) });
      start = -1;
    }
  }
});
const stripOf = (channel: number): number => {
  const last = song.mixer.channels[channel].insertEffects?.at(-1);
  return last?.type === 'Filter' && last.parameters.type === 'highshelf' && last.parameters.frequency === 10 ? Number(last.parameters.gain) : 0;
};
const voices = song.instruments.filter((i) => i.id >= 7).map((voice) => {
  const at = found.filter((f) => f.id === voice.id), level = at.map((f) => f.lufs).sort((a, b) => a - b);
  return { name: voice.name, volume: voice.volume, channel: CHANNEL[at[0]?.who], viaStrip: at[0]?.viaStrip, strip: stripOf(CHANNEL[at[0]?.who] ?? 0),
    lufs: Math.round(mean(level) * 10) / 10, each: level.map((l) => Math.round(l * 10) / 10), music: Math.round(mean(at.map((f) => f.music)) * 10) / 10, positions: at.map((f) => f.position) };
});
for (const v of voices) console.log(`${String(v.lufs).padStart(6)} LUFS (${v.each.join(' ')})  music ${v.music}  ${v.viaStrip ? 'strip' : 'synth bus'}  volume ${v.volume} strip ${v.strip}  ${v.name}`);
console.log('peak before the limiter', Math.max(...recording.rows.map((x) => x[col('pre') + 1])), 'after it', Math.max(...recording.rows.map((x) => x[col('mix') + 1])));
if (process.argv.includes('--write')) {
  writeFileSync('src/lib/song/__tests__/dutyCycleVoiceLevels.json', `${JSON.stringify({ method: 'tools/electro-song-voice-levels: K-weighted, gated loudness (LUFS) of each voice as heard in the app, at the instrument volume and strip level step named in the row', dropped: drop, voices: voices.map(({ each, positions, ...rest }) => ({ ...rest, measuredAt: positions })) }, null, 1)}\n`);
}
