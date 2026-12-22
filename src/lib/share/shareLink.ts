/**
 * Link forms:
 *   /s/<song-name>-<id>                         the song stored on the server (id from /api/share); only the id counts
 *   #share=z1.<base64url(deflate(container))>   small song carried in the link, made when the upload fails
 * Made before 2026-12-22, still opened:
 *   #share=z1.<data>.<id>                       small song in the link plus its server id
 *   #share=s.<id>                               stored song
 */
import pako from 'pako';

/** Longest fragment value (prefix included) carried in the link itself; longer songs are uploaded. */
export const SHARE_URL_MAX = 6000;
/** Largest container the server stores (server/src/routes/share.ts SHARE_MAX_BYTES). */
export const SHARE_UPLOAD_MAX = 8 * 1024 * 1024;

export type ShareRef = { mode: 'inline'; container: Uint8Array; id?: string } | { mode: 'stored'; id: string };

function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array {
  const bin = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

/** The inline fragment value for a container, or null when it is over the cut-off. */
export function inlineFragment(container: Uint8Array): string | null {
  const value = `z1.${toBase64Url(pako.deflate(container))}`;
  return value.length <= SHARE_URL_MAX ? value : null;
}

/** The path of a stored song: its name as lower case words, then the id with its case kept. */
export function sharePath(title: string, id: string): string {
  const slug = title.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').slice(0, 41).replace(/^-|-$/g, '').slice(0, 40).replace(/-$/, '');
  return `/s/${slug ? `${slug}-` : ''}${id}`;
}

/** The share reference in a location hash, or null when the hash is not a share link or is malformed. */
export function parseShareHash(hash: string): ShareRef | null {
  const m = /^#share=(?:z1\.([A-Za-z0-9_-]+)(?:\.([0-9A-Za-z]{8}))?|s\.([0-9A-Za-z]{8}))$/.exec(hash);
  if (!m) return null;
  if (m[3]) return { mode: 'stored', id: m[3] };
  try {
    return { mode: 'inline', container: pako.inflate(fromBase64Url(m[1])), id: m[2] };
  } catch {
    return null;
  }
}

const SHARE_PATH = /^\/s\/(?:[^/]*-)?([0-9A-Za-z]{8})\/?$/;
/** A whole link, a path or a bare hash as a URL. */
const asUrl = (link: string): URL => new URL(link, 'https://devilbox.uprough.net/');

export const isSharePath = (pathname: string): boolean => SHARE_PATH.test(pathname);

/** The share reference in a link of any form (whole URL, path or bare hash), or null when it is no share link. */
export function parseShareLink(link: string): ShareRef | null {
  const { pathname, hash } = asUrl(link);
  const id = SHARE_PATH.exec(pathname)?.[1];
  return parseShareHash(hash) ?? (id ? { mode: 'stored', id } : null);
}

/** Cheap check for startup code: is this page load a share link? */
export function isShareLink(link: string): boolean {
  const { pathname, hash } = asUrl(link);
  return hash.startsWith('#share=') || isSharePath(pathname);
}
