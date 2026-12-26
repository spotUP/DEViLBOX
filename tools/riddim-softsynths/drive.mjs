/**
 * Runs app.js in a Chrome that listens for DevTools on a port, and waits for the result file of serve.mjs.
 *   node drive.mjs <song> <synth|original> <output folder of serve.mjs> [app url] [devtools port] [seconds]
 * Start Chrome yourself, with its own profile and no sound:
 *   "<Chrome>" --headless=new --remote-debugging-port=9333 --user-data-dir=<dir> --mute-audio --autoplay-policy=no-user-gesture-required
 */
import fs from 'node:fs';
import path from 'node:path';
const [song, mode, out, url = 'http://localhost:5199/', port = '9333', seconds = ''] = process.argv.slice(2);
const done = path.join(out, `${song}-${mode}.json`);
fs.rmSync(done, { force: true });
// A tab an earlier run left behind would still hold the app.
for (const t of await (await fetch(`http://localhost:${port}/json`)).json()) if (t.type === 'page' && t.url.startsWith(url)) await fetch(`http://localhost:${port}/json/close/${t.id}`);
const tab = await (await fetch(`http://localhost:${port}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' })).json();
const ws = new WebSocket(tab.webSocketDebuggerUrl);
await new Promise((ok) => { ws.onopen = ok; });
let id = 0;
const call = (expression) => new Promise((ok) => {
  const mine = ++id;
  const on = (m) => { const d = JSON.parse(m.data); if (d.id === mine) { ws.removeEventListener('message', on); ok(d.result?.result?.value ?? d.result?.exceptionDetails?.exception?.description ?? d); } };
  ws.addEventListener('message', on);
  ws.send(JSON.stringify({ id: mine, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
});
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
// The app is up when its root has content.
for (let i = 0; i < 120 && !(await call(`document.getElementById('root')?.childElementCount > 0`)); i++) await wait(500);
await wait(3000);
console.log(await call(`import('http://localhost:5198/app.js?' + Date.now()).then((r) => r.start(${JSON.stringify(song)}, ${JSON.stringify(mode)}, ${Number(seconds) || 'undefined'}))`));
for (let i = 0; i < 400 && !fs.existsSync(done); i++) await wait(1000);
console.log(fs.existsSync(done) ? fs.readFileSync(done, 'utf8').slice(0, 3000) : 'no result: ' + JSON.stringify(await call('JSON.stringify(window.__riddim)')));
await fetch(`http://localhost:${port}/json/close/${tab.id}`);
ws.close();
