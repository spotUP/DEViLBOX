import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { loadManifest, listManifestDirectory } from '../serverFS';

describe('file manifest', () => {
  it('is not statically imported by serverFS, so it stays out of the initial bundle', () => {
    const src = readFileSync('src/lib/serverFS.ts', 'utf8');
    expect(src).not.toMatch(/^import .*file-manifest/m);
    expect(src).toMatch(/import\('@generated\/file-manifest\.json'\)/);
  });

  it('loads once on demand and lists the same rows as the file', async () => {
    const [a, b] = await Promise.all([loadManifest(), loadManifest()]);
    expect(a).toBe(b);
    expect(Array.isArray(a)).toBe(true);
    const top = await listManifestDirectory('');
    expect(top.some(e => e.isDirectory && e.name === 'songs')).toBe(true);
  });
});
