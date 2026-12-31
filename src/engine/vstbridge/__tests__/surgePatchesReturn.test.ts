/**
 * 24 of the 639 factory patches hung the Surge engine on their first note and 38 played at 8 times full scale: nobody told
 * the engine a tempo, so every free-running LFO started at "not a number".
 * A Spring Reverb took 276 MB, which the audio thread had to fetch and clear.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { Worker } from 'node:worker_threads';
import JSZip from 'jszip';
import { describe, it, expect } from 'vitest';

const dir = process.env.SURGE_DIR ?? resolve(process.cwd(), 'public/surge');
// The factory patches are packed one archive per folder (tools/surge-skins.py patches)
const PATCHES = resolve(process.cwd(), 'public/surge/patches');
const archives = await Promise.all(readdirSync(PATCHES).filter((name) => name.endsWith('.zip')).map((name) => JSZip.loadAsync(readFileSync(resolve(PATCHES, name)))));
const patches = { files: Object.assign({}, ...archives.map((archive) => archive.files)) as JSZip['files'] };

// A thread of its own: a hanging engine never gives the time limit of a test its turn
const PLAY = `
const { parentPort, workerData } = require('node:worker_threads');
const { readFileSync } = require('node:fs');
const { pathToFileURL } = require('node:url');
const instantiate = WebAssembly.instantiate;
let memory;
WebAssembly.instantiate = async (...args) => {
  const result = await instantiate(...args);
  memory = Object.values(result.instance.exports).find((value) => value instanceof WebAssembly.Memory);
  return result;
};
(async () => {
  const { default: create } = await import(pathToFileURL(workerData.dir + '/Surge.js').href);
  const module = await create({ wasmBinary: readFileSync(workerData.dir + '/Surge.wasm'), print() {}, printErr() {} });
  const surge = new module.SurgeSynth();
  surge.initialize(44100);
  surge.handleCommand('loadPatch', workerData.patch);
  const left = module._malloc(512), right = module._malloc(512);
  let peak = 0;
  const run = (blocks) => {
    for (let b = 0; b < blocks; b++) {
      surge.process(left, right, 128);
      for (let i = 0; i < 128; i++) {
        const v = Math.abs(module.getValue(left + i * 4, 'float'));
        if (!(v <= peak)) peak = v;
      }
    }
  };
  parentPort.postMessage('ready');
  run(4); surge.noteOn(60, 100); run(1100); surge.noteOff(60); run(10); // over 3 seconds: Pad 4 rises slowly
  parentPort.postMessage({ peak, megabytes: memory.buffer.byteLength / 1048576 });
})();
`;

interface Played { peak: number; megabytes: number }
async function play(name: string): Promise<Played | 'hangs'> {
  const file = Object.values(patches.files).find((entry) => entry.name.endsWith(name));
  if (!file) throw new Error(`no patch ${name}`);
  const patch = await file.async('uint8array');
  return new Promise((done, fail) => {
    const worker = new Worker(PLAY, { eval: true, workerData: { dir, patch } });
    let limit: ReturnType<typeof setTimeout> | undefined;
    const end = (result: Played | 'hangs'): void => {
      clearTimeout(limit);
      void worker.terminate();
      done(result);
    };
    worker.on('message', (message: 'ready' | Played) => {
      if (message === 'ready') limit = setTimeout(() => end('hangs'), 15000);
      else end(message);
    });
    worker.on('error', fail);
  });
}

describe('Surge factory patches with a free-running LFO', () => {
  it.each([
    ['Leads/Cell.fxp', 'on a wavetable oscillator'],
    ['Plucks/Pure Square.fxp', 'on a pulse width'],
    ['Leads/Riemann.fxp', 'on a filter'],
    ['Pads/Pad 4.fxp', 'on an effect'],
  ])('%s, %s, plays a note at a normal level', async (patch) => {
    const played = await play(patch);
    if (played === 'hangs') return expect.fail('the engine hangs');
    const { peak } = played;
    expect(peak).toBeGreaterThan(0.01);
    expect(peak).toBeLessThan(2);
  }, 40000);
});

it('a patch with a Spring Reverb needs no more than a few megabytes for it', async () => {
  const played = await play('11 Example - Reich - Piano Phase.fxp');
  if (played === 'hangs') return expect.fail('the engine hangs');
  expect(played.megabytes).toBeLessThan(200); // 128 at the start
}, 40000);
