/**
 * Hands the modules and the patches to the DEViLBOX page and takes back what the page makes (app.js).
 *   node serve.mjs <folder with the four .mod files> <output folder> [port, default 5198]
 * GET /app.js, GET /mod/<song>[?only=N], GET /spec/<song> (the patches of specs/<song>.mjs as JSON), PUT /out/<file name>.
 * The modules are only read. Listens on localhost only.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const [mods, out, port = '5198'] = process.argv.slice(2);
// Left, right, right, left as the app's recording of the modules has it: 4.4 dB between the sides.
const AMIGA_PANS = [-31, 31, 31, -31];
const HERE = path.dirname(fileURLToPath(import.meta.url));
fs.mkdirSync(out, { recursive: true });
http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, PUT, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', '*');
  const [, kind, name] = decodeURIComponent(req.url.split('?')[0]).split('/');
  try {
    if (req.method === 'OPTIONS') return res.end();
    if (kind === 'app.js') { res.setHeader('Content-Type', 'text/javascript'); return res.end(fs.readFileSync(path.join(HERE, 'app.js'))); }
    const { default: spec } = await import(`./specs/${path.basename(name)}.mjs?${Date.now()}`).catch(() => ({ default: null }));
    if (kind === 'mod' && spec) {
      const mod = fs.readFileSync(path.join(mods, spec.file));
      // ?only=N: a copy in memory with the sample data of every other instrument silent, to hear one instrument in the song.
      const only = Number(new URL(req.url, 'http://x').searchParams.get('only'));
      if (only) {
        let at = 1084 + 1024 * (Math.max(...mod.subarray(952, 1080)) + 1);
        for (let n = 1; n <= 31; n++) { const len = 2 * mod.readUInt16BE(20 + 30 * (n - 1) + 22); if (n !== only) mod.fill(0, at, at + len); at += len; }
      }
      return res.end(mod);
    }
    if (kind === 'spec' && spec) {
      // The trim is the one level step between the single-note rig and the song in the app, the same for every patch.
      // specs/<song>.levels.json: dB per instrument on top of the spec's volume, set by level.mjs from the recordings in the app.
      const levelsFile = path.join(HERE, 'specs', `${path.basename(name)}.levels.json`);
      const levels = fs.existsSync(levelsFile) ? JSON.parse(fs.readFileSync(levelsFile, 'utf8')) : {};
      const instruments = Object.fromEntries(Object.entries(spec.instruments).map(([n, p]) => [n, { ...p.config, id: Number(n), volume: +(p.config.volume + (levels[n] ?? 0) + (spec.trim ?? 0)).toFixed(1) }]));
      res.setHeader('Content-Type', 'application/json');
      return res.end(JSON.stringify({ file: spec.file, instruments, pans: spec.pans ?? AMIGA_PANS }));
    }
    if (kind === 'out' && req.method === 'PUT') {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      fs.writeFileSync(path.join(out, path.basename(name)), Buffer.concat(chunks));
      return res.end('ok');
    }
    res.statusCode = 404; res.end('no');
  } catch (e) { res.statusCode = 500; res.end(String(e)); }
}).listen(Number(port), '127.0.0.1', () => console.log(`riddim serve on ${port}`));
