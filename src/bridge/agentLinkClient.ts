/**
 * The page's end of the agent link (GF-9): dials the local helper while agent control is on.
 * Off, paused or without a pairing it makes no socket. Threats and answers:
 * thoughts/shared/plans/2026-12-22-agent-control-switch.md.
 */
import {
  AGENT_LINK_REPLACED, AGENT_LINK_URL, CODE_LENGTH,
  cleanCode, codeKey, fromHex, maskHex, prove, randomHex, sameHex, sha256,
  type HelperMessage, type PageMessage,
} from '@/lib/agentControl/agentLink';
import { agentCallRefusal } from '@/lib/agentControl/agentTools';
import { useAgentControlStore, type AgentLinkStatus } from '@stores/useAgentControlStore';
import type { BridgeRequest, BridgeResponse } from './protocol';

type Dispatch = (method: string, params: Record<string, unknown>, link: AbortSignal) =>
  Promise<{ ok: true; data: unknown } | { ok: false; error: string }>;

const FIRST_RETRY_MS = 2_000;
const LAST_RETRY_MS = 60_000;

const REFUSED_TEXT: Record<string, string> = {
  'wrong-code': 'That code is not right. Check it and try again.',
  'no-code': 'The code has expired, was used before, or had too many wrong tries. Ask your agent for a new one.',
};
const NO_HELPER_TEXT = 'No helper answers on this computer. Start your agent first, then try again.';
const NOT_HELPER_TEXT = 'The program that answered is not your DEViLBOX helper. Nothing was paired.';

let dispatch: Dispatch | null = null;
let socket: WebSocket | null = null;
let retry: ReturnType<typeof setTimeout> | null = null;
let retryMs = FIRST_RETRY_MS;
/** Ends when the user ends the agent's control, not when the helper goes away: the agent may come back. */
let control = new AbortController();

const store = useAgentControlStore;
const wanted = (): boolean => {
  const { enabled, paused, pairings } = store.getState();
  return !!dispatch && enabled && !paused && pairings.length > 0;
};

/** Follow the switch until the returned function is called. `run` is the page's one dispatch path. */
export function startAgentLink(run: Dispatch): () => void {
  if (dispatch) return () => { /* the first caller ends it */ };
  dispatch = run;
  const unfollow = store.subscribe((now, before) => {
    if (now.enabled !== before.enabled || now.paused !== before.paused || now.pairings !== before.pairings) follow();
  });
  follow();
  return () => {
    unfollow();
    dispatch = null;
    endControl();
  };
}

function follow(): void {
  const { connectedId, pairings, status } = store.getState();
  if (!wanted()) return endControl();
  if (connectedId && !pairings.some((p) => p.id === connectedId)) endControl();
  if (!socket && !retry && status !== 'replaced' && status !== 'refused') dial();
}

/** The user took control back: close the link, drop calls that have not begun, stop what the agent started. */
function endControl(): void {
  cut('idle');
  control.abort();
  control = new AbortController();
}

/** Close the link now. Nothing the old socket still delivers is acted on. */
function cut(status: AgentLinkStatus): void {
  if (retry) clearTimeout(retry);
  retry = null;
  const old = socket;
  socket = null;
  old?.close();
  if (store.getState().status !== status) store.getState().setLink(status);
}

/** The sign's Disconnect. Holds until connectAgent. */
export const disconnectAgent = (): void => store.getState().setPaused(true);

/** Dial now: after Disconnect, in a replaced tab, or to look for the helper again. */
export function connectAgent(): void {
  cut('idle');
  retryMs = FIRST_RETRY_MS;
  store.getState().setPaused(false);
  if (wanted() && !socket) dial();
}

/** Forget a pairing here, and on the helper when this pairing is the connected one. */
export function removePairing(id: string): void {
  if (store.getState().connectedId === id && socket) socket.send(JSON.stringify({ t: 'forget' } satisfies PageMessage));
  store.getState().removePairing(id);
}

/** Pair with the helper that showed `typed`. Resolves to null, or to the text that says why not. */
export function pairAgent(typed: string): Promise<string | null> {
  const code = cleanCode(typed);
  if (!store.getState().enabled) return Promise.resolve('Agent control is off.');
  if (!dispatch) return Promise.resolve('Agent control is still starting. Try again in a moment.');
  if (code.length !== CODE_LENGTH) return Promise.resolve(`The code has ${CODE_LENGTH} letters and digits.`);
  cut('idle');
  return new Promise((resolve) => dial({ code, done: resolve }));
}

function dial(pairing?: { code: string; done: (problem: string | null) => void }): void {
  let ws: WebSocket;
  try { ws = new WebSocket(AGENT_LINK_URL); } catch {
    store.getState().setLink('no-helper');
    pairing?.done(NO_HELPER_TEXT);
    return;
  }
  socket = ws;
  store.getState().setLink('connecting');
  const nonce = randomHex(16);
  let problem = NO_HELPER_TEXT;
  let refused = false;
  let live = false;
  let finishChallenge: ((m: HelperMessage) => Promise<void>) | null = null;

  const send = (m: PageMessage | BridgeResponse): void => { if (socket === ws) ws.send(JSON.stringify(m)); };
  const reject = (text: string): void => { problem = text; refused = true; ws.close(); };
  const goLive = (id: string): void => {
    live = true;
    retryMs = FIRST_RETRY_MS;
    store.getState().setLink('connected', id);
  };

  const onChallenge = async (m: HelperMessage): Promise<void> => {
    if (m.t !== 'challenge' || !fromHex(m.nonce, 16)) return reject(NOT_HELPER_TEXT);
    const nonces = `${nonce}|${m.nonce}`;
    if (pairing) {
      const key = await codeKey(pairing.code, nonces);
      finishChallenge = async (r) => {
        if (r.t !== 'paired') return reject(NOT_HELPER_TEXT);
        const [proof, mask] = await Promise.all([prove(key, 'helper', nonces), prove(key, 'secret', nonces)]);
        const hidden = fromHex(r.secret);
        if (socket !== ws) return;
        if (!hidden || typeof r.id !== 'string' || !sameHex(String(r.proof), proof)) return reject(NOT_HELPER_TEXT);
        const at = Date.now();
        goLive(r.id);
        store.getState().addPairing({ id: r.id, secret: maskHex(hidden, mask), name: agentName(r.agent), pairedAt: at, lastUsedAt: at });
        pairing.done(null);
      };
      return send({ t: 'proof', proof: await prove(key, 'page', nonces) });
    }
    const mine = store.getState().pairings.find((p) => p.id === m.id);
    const secret = fromHex(mine?.secret);
    if (!mine || !secret) return reject(NOT_HELPER_TEXT);
    const key = await sha256(secret);
    // The helper proves itself first; anything else gets nothing made from the secret.
    if (!sameHex(String(m.proof), await prove(key, 'helper', nonces))) return reject(NOT_HELPER_TEXT);
    finishChallenge = async (r) => {
      if (r.t !== 'ready') return reject(NOT_HELPER_TEXT);
      goLive(mine.id);
      store.getState().markUsed(mine.id, agentName(r.agent));
    };
    send({ t: 'proof', proof: maskHex(secret, await prove(key, 'page', nonces)) });
  };

  ws.onopen = () => send(pairing
    ? { t: 'hello', mode: 'pair', nonce }
    : { t: 'hello', mode: 'auth', nonce, ids: store.getState().pairings.map((p) => p.id) });

  let step: ((m: HelperMessage) => Promise<void>) | null = onChallenge;
  // One message at a time: a call sent right after "paired" waits until the proof is checked.
  let queue = Promise.resolve();
  ws.onmessage = (event) => {
    if (live) { void answer(ws, String(event.data)); return; }
    queue = queue.then(async () => {
      if (socket !== ws) return;
      if (live) { void answer(ws, String(event.data)); return; }
      const m = JSON.parse(String(event.data)) as HelperMessage;
      if (m.t === 'refused') return reject(REFUSED_TEXT[m.reason] ?? 'The helper does not know this pairing.');
      const next = step ?? finishChallenge;
      if (!step) finishChallenge = null;
      step = null;
      if (!next) return reject(NOT_HELPER_TEXT);
      await next(m);
    }).catch(() => reject(NOT_HELPER_TEXT));
  };

  ws.onclose = (event) => {
    if (!live) pairing?.done(problem);
    if (socket !== ws) return;
    socket = null;
    if (event.code === AGENT_LINK_REPLACED) return store.getState().setLink('replaced');
    // After a failed pairing older pairings may still work, so the link is dialled again.
    if (refused && !pairing) return store.getState().setLink('refused');
    store.getState().setLink(wanted() ? 'no-helper' : 'idle');
    if (!wanted()) return;
    retry = setTimeout(() => { retry = null; if (wanted() && !socket) dial(); }, retryMs);
    retryMs = Math.min(retryMs * 2, LAST_RETRY_MS);
  };
}

const agentName = (name: unknown): string => (typeof name === 'string' && name.trim() ? name.trim().slice(0, 60) : 'Agent');

/** Run one call from the live link, if the list allows it. */
async function answer(ws: WebSocket, data: string): Promise<void> {
  let call: BridgeRequest;
  try { call = JSON.parse(data) as BridgeRequest; } catch { return; }
  if (socket !== ws || call.type !== 'call' || !dispatch) return;
  const params = call.params ?? {};
  const refusal = agentCallRefusal(call.method, params);
  const outcome = refusal ? { ok: false as const, error: refusal } : await dispatch(call.method, params, control.signal);
  if (socket !== ws) return;
  ws.send(JSON.stringify((outcome.ok
    ? { id: call.id, type: 'result', data: outcome.data }
    : { id: call.id, type: 'error', error: outcome.error }) satisfies BridgeResponse));
}
