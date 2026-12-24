/**
 * SHA-256, HMAC and PBKDF2 without WebCrypto. A phone opens the remote page over plain http on the local
 * network, and browsers give such a page no `crypto.subtle`. Leaf module: the server bundles it.
 */
const primes: number[] = [];
for (let n = 2; primes.length < 64; n++) if (primes.every((p) => n % p)) primes.push(n);
/** The first 32 bits of the fraction, as the standard defines its constants. */
const fraction = (x: number): number => Math.floor((x % 1) * 2 ** 32) | 0;
const K = Int32Array.from(primes, (p) => fraction(Math.cbrt(p)));
const START = Int32Array.from(primes.slice(0, 8), (p) => fraction(Math.sqrt(p)));
const W = new Int32Array(64);

/** One 64-byte block of 16 words, mixed into `state`. */
function mix(state: Int32Array, block: ArrayLike<number>): void {
  for (let i = 0; i < 16; i++) W[i] = block[i];
  for (let i = 16; i < 64; i++) {
    const a = W[i - 15], b = W[i - 2];
    W[i] = (W[i - 16] + W[i - 7]
      + ((a >>> 7 | a << 25) ^ (a >>> 18 | a << 14) ^ (a >>> 3))
      + ((b >>> 17 | b << 15) ^ (b >>> 19 | b << 13) ^ (b >>> 10))) | 0;
  }
  let a = state[0], b = state[1], c = state[2], d = state[3], e = state[4], f = state[5], g = state[6], h = state[7];
  for (let i = 0; i < 64; i++) {
    const t = (h + ((e >>> 6 | e << 26) ^ (e >>> 11 | e << 21) ^ (e >>> 25 | e << 7)) + ((e & f) ^ (~e & g)) + K[i] + W[i]) | 0;
    const u = (((a >>> 2 | a << 30) ^ (a >>> 13 | a << 19) ^ (a >>> 22 | a << 10)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
    h = g; g = f; f = e; e = (d + t) | 0; d = c; c = b; b = a; a = (t + u) | 0;
  }
  state[0] += a; state[1] += b; state[2] += c; state[3] += d;
  state[4] += e; state[5] += f; state[6] += g; state[7] += h;
}

/** Hash `data` on top of `state`, which has taken `before` bytes already. */
function finish(state: Int32Array, data: Uint8Array, before = 0): Int32Array {
  const out = state.slice();
  const padded = new Uint8Array(Math.ceil((data.length + 9) / 64) * 64);
  padded.set(data);
  padded[data.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 4, (before + data.length) * 8);
  for (let at = 0; at < padded.length; at += 64) mix(out, Array.from({ length: 16 }, (_, i) => view.getInt32(at + i * 4)));
  return out;
}

function toBytes(words: Int32Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(32);
  const view = new DataView(out.buffer);
  words.forEach((w, i) => view.setInt32(i * 4, w));
  return out;
}

/** The states after the inner and the outer key block. */
function keyed(key: Uint8Array): [inner: Int32Array, outer: Int32Array] {
  const block = new Uint8Array(64);
  block.set(key.length > 64 ? plainSha256(key) : key);
  const view = new DataView(block.buffer);
  const after = (pad: number): Int32Array => {
    const state = START.slice();
    mix(state, Array.from({ length: 16 }, (_, i) => view.getInt32(i * 4) ^ pad));
    return state;
  };
  return [after(0x36363636), after(0x5c5c5c5c)];
}

export const plainSha256 = (data: Uint8Array): Uint8Array<ArrayBuffer> => toBytes(finish(START, data));

export function plainHmac(key: Uint8Array, data: Uint8Array): Uint8Array<ArrayBuffer> {
  const [inner, outer] = keyed(key);
  return toBytes(finish(outer, toBytes(finish(inner, data, 64)), 64));
}

/** The first 32 bytes, the only length the link uses. */
export function plainPbkdf2(password: Uint8Array, salt: Uint8Array, iterations: number): Uint8Array<ArrayBuffer> {
  const [inner, outer] = keyed(password);
  const first = new Uint8Array(salt.length + 4);
  first.set(salt);
  first[salt.length + 3] = 1;
  const last = finish(outer, toBytes(finish(inner, first, 64)), 64);
  const sum = last.slice();
  // Every further round hashes 32 bytes behind a key block: one fixed block with its padding.
  const block = new Int32Array(16);
  block[8] = 0x80000000 | 0;
  block[15] = 96 * 8;
  const state = new Int32Array(8);
  for (let n = 1; n < iterations; n++) {
    block.set(last); state.set(inner); mix(state, block);
    block.set(state); last.set(outer); mix(last, block);
    for (let i = 0; i < 8; i++) sum[i] ^= last[i];
  }
  return toBytes(sum);
}
