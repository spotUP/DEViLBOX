#!/usr/bin/env node
// Sets each patch's level from the single-instrument recordings in the app.
//   node level.mjs <song> <file with lines "<instrument> <song-compare.mjs JSON>">
// Adds the correction to specs/<song>.levels.json, which serve.mjs adds to the spec's volume.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const [song, file] = process.argv.slice(2);
const { default: spec } = await import(`./specs/${song}.mjs`);
const out = path.join(path.dirname(fileURLToPath(import.meta.url)), 'specs', `${song}.levels.json`);
const levels = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, 'utf8')) : {};
for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
  const [n, json] = [line.slice(0, line.indexOf(' ')), line.slice(line.indexOf(' ') + 1)];
  if (!spec.instruments[n] || !json.startsWith('{')) continue;
  const off = JSON.parse(json).levelSynthMinusOriginal.mono;
  // A MonoSynth volume step of X dB moves its output by about 2X dB (measured in the rig).
  const step = spec.instruments[n].config.synthType === 'MonoSynth' ? off / 2 : off;
  if (Number.isFinite(step) && Math.abs(step) < 40) levels[n] = +((levels[n] ?? 0) - step).toFixed(1);
}
fs.writeFileSync(out, JSON.stringify(levels, null, 2) + '\n');
console.log(JSON.stringify(levels));
