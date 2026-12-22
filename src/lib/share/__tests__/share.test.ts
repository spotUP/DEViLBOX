import { describe, expect, it } from 'vitest';
import { packShare, unpackShare } from '../shareContainer';
import { inlineFragment, isShareLink, parseShareHash, parseShareLink, sharePath, SHARE_URL_MAX } from '../shareLink';
import { startupPolicy } from '@lib/startup/startupPolicy';

const on = { welcomeDialogEnabled: true, welcomeJingleEnabled: true };

function noise(n: number): Uint8Array {
  const b = new Uint8Array(n);
  let x = 123456789;
  for (let i = 0; i < n; i++) { x = (x * 1103515245 + 12345) >>> 0; b[i] = x >>> 24; }
  return b;
}

describe('share container', () => {
  it('round-trips a song with companions', () => {
    const song = { name: 'a.mod', bytes: noise(100), companions: [{ name: 'a.smp', bytes: noise(7) }] };
    const back = unpackShare(packShare(song));
    expect(back.name).toBe('a.mod');
    expect(Array.from(back.bytes)).toEqual(Array.from(song.bytes));
    expect(back.companions).toHaveLength(1);
    expect(back.companions[0].name).toBe('a.smp');
    expect(Array.from(back.companions[0].bytes)).toEqual(Array.from(song.companions[0].bytes));
  });

  it('round-trips an empty song', () => {
    const back = unpackShare(packShare({ name: 'e.dbx', bytes: new Uint8Array(0), companions: [] }));
    expect(back.bytes.length).toBe(0);
    expect(back.companions).toHaveLength(0);
  });

  it('rejects corrupt data and a wrong version with a readable error', () => {
    expect(() => unpackShare(new Uint8Array([1, 0]))).toThrow();
    const good = packShare({ name: 'a', bytes: noise(5), companions: [] });
    good[0] = 99;
    expect(() => unpackShare(good)).toThrow(/version|supported|newer/i);
  });

  it('carries the dub bus and Auto Dub settings', () => {
    const dub = { dubBus: { enabled: true, echoIntensity: 0.6 }, autoDub: { enabled: true, persona: 'perry', intensity: 0.5, moveBlacklist: ['tapeStop'] } };
    const back = unpackShare(packShare({ name: 'a.mod', bytes: noise(30), companions: [], dub }));
    expect(back.dub).toEqual(dub);
  });

  it('opens an old link without dub state unchanged', () => {
    const back = unpackShare(packShare({ name: 'a.mod', bytes: noise(30), companions: [] }));
    expect(back.dub).toBeUndefined();
    expect(Array.from(back.bytes)).toEqual(Array.from(noise(30)));
  });
});

describe('share link', () => {
  it('inline link fits at the URL limit and falls back above it', () => {
    const small = packShare({ name: 'a', bytes: noise(200), companions: [] });
    const frag = inlineFragment(small);
    expect(frag).not.toBeNull();
    expect(frag!.length).toBeLessThanOrEqual(SHARE_URL_MAX);
    const parsed = parseShareHash(`#share=${frag}`);
    expect(parsed?.mode).toBe('inline');
    if (parsed?.mode === 'inline') expect(Array.from(unpackShare(parsed.container).bytes)).toEqual(Array.from(noise(200)));
    expect(inlineFragment(packShare({ name: 'a', bytes: noise(20000), companions: [] }))).toBeNull();
  });

  it('an inline link may carry the server id after the data, and still opens without it', () => {
    const frag = inlineFragment(packShare({ name: 'a', bytes: noise(50), companions: [] }))!;
    const withId = parseShareHash(`#share=${frag}.AbC123xy`);
    expect(withId).toMatchObject({ mode: 'inline', id: 'AbC123xy' });
    expect(parseShareHash(`#share=${frag}`)).toMatchObject({ mode: 'inline', id: undefined });
    expect(parseShareHash(`#share=${frag}.toolongid1`)).toBeNull();
  });

  it('parses stored links and ignores other hashes', () => {
    expect(parseShareHash('#share=s.AbC123xy')).toEqual({ mode: 'stored', id: 'AbC123xy' });
    expect(parseShareHash('#/_view=dj')).toBeNull();
    expect(parseShareHash('')).toBeNull();
    expect(isShareLink('#share=s.x')).toBe(true);
    expect(isShareLink('#other')).toBe(false);
  });

  it('a /s/ link opens by its id, with, without or with a wrong name', () => {
    for (const link of ['https://devilbox.uprough.net/s/twin-solder-AbC123xy', '/s/AbC123xy', '/s/wrong%20n%C3%A5me-AbC123xy', 'http://localhost:5174/s/a-AbC123xy?quiet']) {
      expect(parseShareLink(link), link).toEqual({ mode: 'stored', id: 'AbC123xy' });
      expect(isShareLink(link), link).toBe(true);
    }
    for (const link of ['https://devilbox.uprough.net/', '/s/short', '/x/a-AbC123xy', '/s/a/b-AbC123xy']) {
      expect(parseShareLink(link), link).toBeNull();
      expect(isShareLink(link), link).toBe(false);
    }
  });

  it('opens the old forms from a whole link too', () => {
    const frag = inlineFragment(packShare({ name: 'a', bytes: noise(50), companions: [] }))!;
    expect(parseShareLink(`https://devilbox.uprough.net/#share=${frag}.AbC123xy`)).toMatchObject({ mode: 'inline', id: 'AbC123xy' });
    expect(parseShareLink(`https://devilbox.uprough.net/#share=${frag}`)).toMatchObject({ mode: 'inline' });
    expect(parseShareLink('https://devilbox.uprough.net/#share=s.AbC123xy')).toEqual({ mode: 'stored', id: 'AbC123xy' });
  });

  it('makes a short readable path and keeps the case of the id', () => {
    expect(sharePath('Twin  Solder!', 'AbC123xy')).toBe('/s/twin-solder-AbC123xy');
    expect(sharePath('Kött & Blod', 'AbC123xy')).toBe('/s/kott-blod-AbC123xy');
    expect(sharePath('', 'AbC123xy')).toBe('/s/AbC123xy');
    expect(sharePath('\u6f22', 'AbC123xy')).toBe('/s/AbC123xy');
    const long = sharePath(`--${'abc '.repeat(50)}`, 'AbC123xy');
    expect(long).toMatch(/^\/s\/[a-z0-9]+(-[a-z0-9]+)*-AbC123xy$/);
    expect(long.length).toBeLessThanOrEqual(3 + 40 + 9);
  });

  it('a share hash skips the welcome dialog and jingle', () => {
    expect(startupPolicy('', on, '#share=s.AbC123xy')).toEqual({ openDialog: false, runJingle: false });
    expect(startupPolicy('', on, 'https://devilbox.uprough.net/s/a-AbC123xy')).toEqual({ openDialog: false, runJingle: false });
  });
});
