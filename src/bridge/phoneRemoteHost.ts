/**
 * The DJ view's end of the phone remote. The server keeps the phone's port open for exactly as long as
 * this socket is open, and checks every call before it arrives here (server/src/mcp/phoneRemote.ts).
 */
import { PHONE_CONTROL_PATH, type PhoneControlMessage, type PhoneRemoteMessage, type PhoneRemoteStatus } from '@/lib/dj/phoneRemote';
import type { BridgeRequest, BridgeResponse } from './protocol';
import { RELAY_WS_URL } from './relayEndpoint';

type Run = (method: string, params: Record<string, unknown>) => Promise<{ ok: true; data: unknown } | { ok: false; error: string }>;

const ANSWER_MS = 5_000;
const NO_SERVER_TEXT = 'The local DEViLBOX server does not answer. Start it, or restart it if it is an older version.';

export interface PhoneRemoteHost {
  send(m: PhoneControlMessage): void;
  close(): void;
}

/** Switch the remote on. `onEnd` tells why it went off by itself; it is silent after close(). */
export function openPhoneRemote(run: Run, onStatus: (s: PhoneRemoteStatus) => void, onEnd: (problem: string) => void): PhoneRemoteHost {
  const ws = new WebSocket(`${RELAY_WS_URL}${PHONE_CONTROL_PATH}`);
  let problem = NO_SERVER_TEXT;
  let closed = false;
  const giveUp = setTimeout(() => ws.close(), ANSWER_MS);

  const answer = async (call: BridgeRequest): Promise<void> => {
    const outcome = await run(call.method, call.params);
    if (closed || ws.readyState !== WebSocket.OPEN) return;
    ws.send(JSON.stringify((outcome.ok
      ? { id: call.id, type: 'result', data: outcome.data }
      : { id: call.id, type: 'error', error: outcome.error }) satisfies BridgeResponse));
  };

  ws.onmessage = (event) => {
    if (closed) return;
    const m = JSON.parse(String(event.data)) as PhoneRemoteMessage | BridgeRequest;
    if (!('t' in m)) return void answer(m);
    if (m.t === 'problem') { problem = m.text; return; }
    clearTimeout(giveUp);
    problem = 'The local DEViLBOX server stopped, so the phone remote is off.';
    onStatus(m);
  };
  ws.onclose = () => {
    clearTimeout(giveUp);
    if (!closed) onEnd(problem);
  };

  return {
    send: (m) => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m)); },
    close: () => { closed = true; clearTimeout(giveUp); ws.close(); },
  };
}
