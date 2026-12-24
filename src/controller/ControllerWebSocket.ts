/**
 * The phone's end of the phone remote. It pairs once with the code from the QR code (agentLink.ts has the
 * proofs), keeps the pairing in this browser, and dials again by itself while the remote is off or away.
 */
import {
  AGENT_LINK_REPLACED, codeKey, fromHex, maskHex, prove, randomHex, sameHex, sha256,
  type HelperMessage, type PageMessage,
} from '@/lib/agentControl/agentLink';
import { PHONE_REMOTE_PORT } from '@/lib/dj/phoneRemote';

/** `waiting`: DEViLBOX does not answer. `replaced`: another phone took over. */
export type PhoneLinkStatus = 'connecting' | 'connected' | 'waiting' | 'unpaired' | 'replaced';

const STORE_KEY = 'devilbox-phone-remote';
const RETRY_MS = 2_000;
const CALL_TIMEOUT_MS = 5_000;
const REFUSED_TEXT: Record<string, string> = {
  'wrong-code': 'That code is not right.',
  'no-code': 'The code has expired or was used before.',
};

type Listener = (status: PhoneLinkStatus, problem: string) => void;
type Pairing = { id: string; secret: string };

let listener: Listener | null = null;
let url = '';
let ws: WebSocket | null = null;
let live = false;
let retry: ReturnType<typeof setTimeout> | null = null;
/** The one-use code from the address, until it is used or refused. */
let code = '';
let nextId = 0;
const pending = new Map<string, { resolve: (data: unknown) => void; reject: (err: Error) => void; timer: ReturnType<typeof setTimeout> }>();

function readPairing(): Pairing | null {
  try {
    const p = JSON.parse(localStorage.getItem(STORE_KEY) ?? 'null') as Pairing | null;
    return p && typeof p.id === 'string' && fromHex(p.secret) ? p : null;
  } catch { return null; }
}

/** Take the code out of the address, so that it stays neither in the address bar nor in the history. */
function takeCode(): boolean {
  const found = location.hash.slice(1);
  if (!found) return false;
  code = found;
  history.replaceState(null, '', location.pathname);
  return true;
}
/** A second scan can open in the same tab, which changes only the part after the #. */
const onHash = (): void => { if (takeCode() && !live) connect(); };

/** Follow the link until the returned function is called. */
export function start(onStatus: Listener, port = PHONE_REMOTE_PORT): () => void {
  listener = onStatus;
  url = `ws://${location.hostname}:${port}`;
  takeCode();
  window.addEventListener('hashchange', onHash);
  connect();
  return () => {
    window.removeEventListener('hashchange', onHash);
    listener = null;
    cut();
  };
}

/** Dial now, also after another phone took over. */
export function connect(): void {
  cut();
  dial();
}

function cut(): void {
  if (retry) clearTimeout(retry);
  retry = null;
  const old = ws;
  ws = null;
  live = false;
  failPending();
  old?.close();
}

function failPending(): void {
  for (const p of pending.values()) { clearTimeout(p.timer); p.reject(new Error('Not connected')); }
  pending.clear();
}

function dial(problem = ''): void {
  // A known phone does not need the code; the code is for when the computer forgot it.
  const known = readPairing();
  if (!known && !code) return listener?.('unpaired', problem);
  listener?.('connecting', '');
  const socket = new WebSocket(url);
  ws = socket;
  const nonce = randomHex(16);
  const send = (m: PageMessage): void => { if (ws === socket) socket.send(JSON.stringify(m)); };
  const goLive = (): void => { live = true; listener?.('connected', ''); };
  const refused = (text: string): void => {
    if (known) localStorage.removeItem(STORE_KEY); else code = '';
    cut();
    dial(text);
  };

  let step: (m: HelperMessage) => Promise<void> = async (m) => {
    if (m.t !== 'challenge' || !fromHex(m.nonce, 16)) throw new Error('not DEViLBOX');
    const nonces = `${nonce}|${m.nonce}`;
    if (known) {
      const secret = fromHex(known.secret)!;
      const key = await sha256(secret);
      // The computer proves itself first; anything else gets nothing made from the secret.
      if (!sameHex(String(m.proof), await prove(key, 'helper', nonces))) throw new Error('not DEViLBOX');
      step = async (r) => { if (r.t === 'ready' && ws === socket) goLive(); };
      return send({ t: 'proof', proof: maskHex(secret, await prove(key, 'page', nonces)) });
    }
    const key = await codeKey(code, nonces);
    step = async (r) => {
      if (r.t !== 'paired') return;
      const hidden = fromHex(r.secret);
      if (!hidden || !sameHex(String(r.proof), await prove(key, 'helper', nonces))) throw new Error('not DEViLBOX');
      const secret = maskHex(hidden, await prove(key, 'secret', nonces));
      if (ws !== socket) return;
      localStorage.setItem(STORE_KEY, JSON.stringify({ id: r.id, secret } satisfies Pairing));
      code = '';
      goLive();
    };
    send({ t: 'proof', proof: await prove(key, 'page', nonces) });
  };

  socket.onopen = () => send(known
    ? { t: 'hello', mode: 'auth', nonce, ids: [known.id] }
    : { t: 'hello', mode: 'pair', nonce });
  socket.onmessage = (event) => {
    if (ws !== socket) return;
    if (live) return onAnswer(String(event.data));
    const m = JSON.parse(String(event.data)) as HelperMessage;
    if (m.t === 'refused') return refused(REFUSED_TEXT[m.reason] ?? '');
    step(m).catch(() => { if (ws === socket) socket.close(); });
  };
  socket.onclose = (event) => {
    if (ws !== socket) return;
    ws = null;
    live = false;
    failPending();
    if (event.code === AGENT_LINK_REPLACED) return listener?.('replaced', '');
    listener?.('waiting', '');
    retry = setTimeout(() => dial(), RETRY_MS);
  };
}

function onAnswer(data: string): void {
  const m = JSON.parse(data) as { id: string; type: string; data?: unknown; error?: string };
  const p = pending.get(m.id);
  if (!p) return;
  pending.delete(m.id);
  clearTimeout(p.timer);
  if (m.type === 'error') p.reject(new Error(m.error)); else p.resolve(m.data);
}

/** Run one of the PHONE_CALLS in DEViLBOX. */
export function call(method: string, params: Record<string, unknown> = {}): Promise<unknown> {
  return new Promise((resolve, reject) => {
    if (!ws || !live) return reject(new Error('Not connected'));
    const id = `phone-${++nextId}`;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`Timeout: ${method}`)); }, CALL_TIMEOUT_MS);
    pending.set(id, { resolve, reject, timer });
    ws.send(JSON.stringify({ id, type: 'call', method, params }));
  });
}
