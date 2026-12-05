/**
 * Development must not run the service worker (it revalidated and cached every
 * Vite module on each load), and a worker update must prune only its own old
 * caches and never store partial or non-GET responses.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { isWorkerOnlyCache, removeServiceWorker } from '../lib/serviceWorkerRegistration';

describe('removeServiceWorker (development)', () => {
  it('unregisters every worker and deletes only the worker-only caches', async () => {
    let unregistered = 0;
    const reg = { unregister: async () => { unregistered++; return true; } };
    const names = ['app-shell-v1', 'app-shell-v0', 'sample-packs-v1', 'wam-plugins-v1', 'devilbox-soundfonts-v1'];
    const deleted: string[] = [];
    await removeServiceWorker(
      { getRegistrations: async () => [reg, reg] },
      { keys: async () => names, delete: async (n) => { deleted.push(n); return true; } },
    );
    expect(unregistered).toBe(2);
    expect(deleted.sort()).toEqual(['app-shell-v0', 'app-shell-v1']);
  });

  it('keeps caches app code reads directly', () => {
    expect(isWorkerOnlyCache('sample-packs-v1')).toBe(false);
    expect(isWorkerOnlyCache('wam-plugins-v1')).toBe(false);
    expect(isWorkerOnlyCache('instrument-classifier-ced-v1')).toBe(false);
  });
});

type Listener = (e: Record<string, unknown>) => void;

function loadWorker(cacheNames: string[], network: () => Promise<Response>) {
  const listeners = new Map<string, Listener>();
  const stored = new Map<string, Response>();
  const deleted: string[] = [];
  const cache = {
    match: async (req: { url: string }) => stored.get(req.url)?.clone(),
    put: async (req: { url: string }, res: Response) => { stored.set(req.url, res); },
  };
  const self = {
    location: { origin: 'https://devilbox.test' },
    addEventListener: (type: string, fn: Listener) => { listeners.set(type, fn); },
    skipWaiting: () => {},
    clients: { claim: () => {} },
  };
  const caches = {
    open: async () => cache,
    keys: async () => cacheNames,
    delete: async (n: string) => { deleted.push(n); return true; },
  };
  const src = readFileSync(resolve(__dirname, '../../public/sw.js'), 'utf8');
  new Function('self', 'caches', 'fetch', src)(self, caches, network);

  const activate = () => new Promise<void>((done) => {
    listeners.get('activate')!({ waitUntil: (p: Promise<unknown>) => { p.then(() => done()); } });
  });
  const get = (path: string, headers?: Record<string, string>) => new Promise<void>((done) => {
    listeners.get('fetch')!({
      request: { url: `https://devilbox.test${path}`, method: 'GET', headers: new Headers(headers) },
      respondWith: (p: Promise<Response>) => { p.then(() => done()); },
    });
  });
  return { activate, get, stored, deleted };
}

describe('the service worker caches', () => {
  it('prunes old versions of its own caches and leaves app caches alone', async () => {
    const sw = loadWorker(
      ['app-shell-v0', 'app-shell-v1', 'sample-packs-v1', 'wam-plugins-v1', 'devilbox-soundfonts-v1', 'instrument-classifier-ced-v1'],
      async () => new Response('x'),
    );
    await sw.activate();
    expect(sw.deleted).toEqual(['app-shell-v0']);
  });

  it('does not store a partial (206) response', async () => {
    const sw = loadWorker([], async () => new Response('part', { status: 206 }));
    await sw.get('/furnace/engine.wasm', { range: 'bytes=0-3' });
    expect(sw.stored.size).toBe(0);
  });

  it('still stores a complete response', async () => {
    const sw = loadWorker([], async () => new Response('whole'));
    await sw.get('/furnace/engine.wasm');
    expect(sw.stored.size).toBe(1);
  });
});
