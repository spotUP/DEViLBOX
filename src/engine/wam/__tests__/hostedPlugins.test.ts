/**
 * Two amps run as copies on our own site (public/wam/), with all rights of the page and without a question. So each
 * file is one somebody has read (its hash is in hostedPlugins.json), and none of them loads anything from elsewhere.
 * After a change that was read: UPDATE_HOSTED_PLUGINS=1 npx vitest run <this file>.
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { WAM_EFFECT_URLS } from '@/constants/wamPlugins';
import { pluginAddress } from '../pluginAddress';
import { pluginLoadState } from '../pluginGate';

const ROOT = resolve(__dirname, '../../../../public/wam');
const PINS = resolve(__dirname, 'hostedPlugins.json');
const files = readdirSync(ROOT, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name)).sort();
const scripts = files.filter((f) => f.endsWith('.js'));
const HOSTED = { WAMVoxAmp: 'GuitarAmpSim60s/index.js', WAMDistoMachine: 'disto_machine/src/index.js' };

/** Comments out; a // inside an address or a string is not one. */
const code = (source: string): string => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[\s;{}(),])\/\/.*$/gm, '$1');

describe('plugins hosted on our own site', () => {
  it('are the files that were read, no more and no other', () => {
    const now = Object.fromEntries(files.map((f) => [relative(ROOT, f), createHash('sha256').update(readFileSync(f)).digest('hex')]));
    if (process.env.UPDATE_HOSTED_PLUGINS) writeFileSync(PINS, `${JSON.stringify(now, null, 2)}\n`);
    expect(now).toEqual(JSON.parse(readFileSync(PINS, 'utf8')));
  });

  it('import only files beside them', () => {
    const outside: string[] = [];
    for (const file of scripts) {
      for (const [, , address] of code(readFileSync(file, 'utf8')).matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*)(['"`])([^'"`]+)\1/g)) {
        const target = resolve(dirname(file), address);
        if (!address.startsWith('.') || !target.startsWith(`${ROOT}/`) || !existsSync(target)) outside.push(`${relative(ROOT, file)}: ${address}`);
      }
    }
    expect(outside).toEqual([]);
  });

  it('name no other server; the names of XML vocabularies are not loaded', () => {
    const named = scripts.flatMap((file) => [...code(readFileSync(file, 'utf8')).matchAll(/(?:https?:|wss?:)?\/\/[\w[][^\s'"`)]*/g)]
      .filter(([address]) => !/^http:\/\/www\.w3\.org\/(2000\/svg|1999\/xlink)$/.test(address))
      .map(([address]) => `${relative(ROOT, file)}: ${address}`));
    expect(named).toEqual([]);
  });

  it('compute an address only in the places that were read, each from the file\'s own address', () => {
    // fetch() and import() with an address that is not a plain string.
    const places = scripts.flatMap((file) => [...code(readFileSync(file, 'utf8')).matchAll(/\b(?:fetch|import|importScripts|addModule)\(\s*([\w.]+)\s*\)|new (?:WebSocket|EventSource|XMLHttpRequest|Worker)\b/g)]
      .map(([call]) => `${relative(ROOT, file)}: ${call}`));
    expect(places).toEqual([
      'GuitarAmpSim60s/Node.js: fetch(real_url)', 'GuitarAmpSim60s/Node.js: fetch(real_url)', 'GuitarAmpSim60s/Node.js: addModule(real_url)',
      'GuitarAmpSim60s/fetchModule.js: import(url)', 'GuitarAmpSim60s/index.js: fetch(url)',
      'disto_machine/src/convolverdisto.js: fetch(url)', 'disto_machine/src/index.js: fetch(url)',
      'sdk-parammgr/src/sdk/src/addFunctionModule.js: addModule(url)', 'sdk/src/WebAudioModule.js: import(url)', 'sdk/src/WebAudioModule.js: fetch(url)',
    ]);
  });

  it('load without a question, from our own site', () => {
    for (const [type, entry] of Object.entries(HOSTED)) {
      const address = pluginAddress(WAM_EFFECT_URLS[type]);
      expect(address, type).toMatchObject({ kind: 'own' });
      expect(address.kind === 'own' && new URL(address.href).pathname).toBe(`/wam/${entry}`);
      expect(pluginLoadState(address, [])).toBe('load');
    }
  });

  it('have every file their code asks for', () => {
    const node = readFileSync(join(ROOT, 'disto_machine/src/Node.js'), 'utf8');
    const amp = readFileSync(join(ROOT, 'disto_machine/src/ampdisto.js'), 'utf8');
    const urlOf = Object.fromEntries([...node.slice(0, node.indexOf('setup(')).matchAll(/name: "([^"]+)",\s*url:\s*"([^"]+)"/g)].map((m) => [m[1], m[2]]));
    const used = new Set([...amp.matchAll(/\b[RC]N: "([^"]+)"/g)].map((m) => m[1]));
    expect(used.size).toBe(4);
    for (const name of used) expect(existsSync(join(ROOT, 'disto_machine/src', decodeURIComponent(urlOf[name]))), name).toBe(true);
    for (const [gui, dir] of [['GuitarAmpSim60s/Gui', '.'], ['disto_machine/src/Gui', '.']]) {
      const source = code(readFileSync(join(ROOT, gui, 'Gui.js'), 'utf8'));
      const pictures = [...new Set([...source.matchAll(/['"](\.\/[\w./-]+\.(?:png|webp|jpg))['"]/g)].map((m) => m[1]))];
      expect(pictures.length).toBeGreaterThan(2);
      for (const p of pictures) expect(existsSync(join(ROOT, gui, dir, p)), p).toBe(true);
    }
  });
});
