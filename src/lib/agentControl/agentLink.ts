/**
 * The link between the page and the agent helper (GF-9): address, messages and proofs, spelled once
 * for both sides. Threats and answers: thoughts/shared/plans/2026-12-22-agent-control-switch.md.
 *
 * Leaf module: the server bundles it. WebCrypto exists in Node and in a page over https or on localhost.
 * The phone remote's page is neither, so plainSha256 stands in there.
 */
import { plainHmac, plainPbkdf2, plainSha256 } from './plainSha256';

export const AGENT_LINK_PORT = 4013;
export const AGENT_LINK_HOST = `127.0.0.1:${AGENT_LINK_PORT}`;
export const AGENT_LINK_URL = `ws://${AGENT_LINK_HOST}`;
/** Another DEViLBOX page took the link; the replaced page must not dial again by itself. */
export const AGENT_LINK_REPLACED = 4001;

export const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 8;

export type RefusalReason = 'unknown-pairing' | 'wrong-code' | 'no-code' | 'bad-message';

/** Page to helper. */
export type PageMessage =
  | { t: 'hello'; mode: 'pair'; nonce: string }
  | { t: 'hello'; mode: 'auth'; nonce: string; ids: string[] }
  | { t: 'proof'; proof: string }
  | { t: 'forget' };

/** Helper to page, before the link is live. After that both sides use BridgeRequest and BridgeResponse. */
export type HelperMessage =
  | { t: 'challenge'; nonce: string; id?: string; proof?: string }
  | { t: 'paired'; proof: string; id: string; secret: string; agent: string }
  | { t: 'ready'; agent: string }
  | { t: 'refused'; reason: RefusalReason };

type Bytes = Uint8Array<ArrayBuffer>;
const utf8 = (s: string): Bytes => new TextEncoder().encode(s) as Bytes;
export const toHex = (b: Uint8Array): string => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
/** Bytes of a hex string, or null when it is not `length` bytes of hex. */
export function fromHex(s: unknown, length = 32): Bytes | null {
  if (typeof s !== 'string' || s.length !== length * 2 || !/^[0-9a-f]*$/.test(s)) return null;
  return Uint8Array.from({ length }, (_, i) => parseInt(s.slice(i * 2, i * 2 + 2), 16));
}
export const randomHex = (bytes: number): string => toHex(crypto.getRandomValues(new Uint8Array(bytes)));

/** Same time for every input of the same length. */
export function sameHex(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Typed codes may hold spaces, a dash or small letters. */
export const cleanCode = (code: string): string => code.toUpperCase().replace(/[^A-Z0-9]/g, '');

export async function sha256(data: Bytes): Promise<Bytes> {
  if (!crypto.subtle) return plainSha256(data);
  return new Uint8Array(await crypto.subtle.digest('SHA-256', data));
}

/** HMAC over a role and both random numbers: a proof is good for one side of one connection. */
export async function prove(key: Bytes, role: 'page' | 'helper' | 'secret', nonces: string): Promise<string> {
  if (!crypto.subtle) return toHex(plainHmac(key, utf8(`${role}|${nonces}`)));
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return toHex(new Uint8Array(await crypto.subtle.sign('HMAC', k, utf8(`${role}|${nonces}`))));
}

const CODE_KEY_ROUNDS = 200_000;
/** Slow key from the short code, so that a recorded proof cannot be searched in the code's lifetime. */
export async function codeKey(code: string, nonces: string): Promise<Bytes> {
  if (!crypto.subtle) return plainPbkdf2(utf8(code), utf8(nonces), CODE_KEY_ROUNDS);
  const k = await crypto.subtle.importKey('raw', utf8(code), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: utf8(nonces), iterations: CODE_KEY_ROUNDS }, k, 256));
}

/** Hide or reveal 32 bytes under a proof of the same length. */
export function maskHex(a: Bytes, bHex: string): string {
  const b = fromHex(bHex);
  if (!b) throw new Error('not a proof');
  return toHex(a.map((x, i) => x ^ b[i]));
}
