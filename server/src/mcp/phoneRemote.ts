/**
 * The phone remote of the DJ view: a second, narrow socket on the local network, next to the loopback relay.
 *
 * It is open only while a DJ view on this computer holds the relay's control path (wsRelay.ts), so off,
 * a closed tab and a stopped server all mean a closed port. A phone gets in with the agent link's pairing
 * (agentHelper.ts). It never reaches the relay's browser slot: each call is checked here against
 * PHONE_CALLS and handed to that one DJ view under an id of ours. Never log a code or a secret.
 */
import { randomUUID } from 'crypto';
import { homedir, networkInterfaces } from 'os';
import { join } from 'path';
import { WebSocket } from 'ws';
import { PHONE_REMOTE_PORT, phoneCallRefusal, type PhoneControlMessage, type PhoneRemoteMessage } from '../../../src/lib/dj/phoneRemote';
import { AgentHelper } from './agentHelper';
import type { BridgeRequest, BridgeResponse } from './protocol';

const CALL_TIMEOUT_MS = 10_000;
const MAX_PENDING = 64;
const LOCAL_PAGE = /^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\]):(\d+)$/;
const PRIVATE_ADDRESS = /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/;
/** Networks of virtual machines, containers and tunnels: no phone is on them. */
const VIRTUAL = /^(?:utun|tun|tap|bridge|br-|vmnet|vmenet|vnic|veth|virbr|docker|vEthernet|VMware|VirtualBox)/i;

export interface PhoneRemoteOptions {
  /** Folder of the pairing file. */
  dir?: string;
  port?: number;
  address?: string;
  now?: () => number;
}

/** This computer's address on the home network. */
export function lanAddress(all: ReturnType<typeof networkInterfaces> = networkInterfaces()): string | null {
  return Object.entries(all)
    .filter(([name]) => !VIRTUAL.test(name))
    .flatMap(([, list]) => list ?? [])
    .find((i) => i.family === 'IPv4' && !i.internal && PRIVATE_ADDRESS.test(i.address))?.address ?? null;
}

let holder: WebSocket | null = null;

/** Keep the phone's door open for as long as `control`, the DJ view's socket, is open. */
export function servePhoneRemote(control: WebSocket, origin: string | undefined, options: PhoneRemoteOptions = {}): void {
  control.on('error', () => control.terminate());
  const send = (m: PhoneRemoteMessage | BridgeRequest): void => { control.send(JSON.stringify(m)); };
  const fail = (text: string): void => { send({ t: 'problem', text }); control.close(); };

  const pagePort = LOCAL_PAGE.exec(origin ?? '')?.[1];
  if (!pagePort) return fail('The phone remote needs DEViLBOX open at a localhost address on this computer.');
  if (holder) return fail('The phone remote is already on in another DEViLBOX tab.');
  const address = options.address ?? lanAddress();
  if (!address) return fail('This computer is not on a local network. Connect it to the same Wi-Fi as the phone.');

  holder = control;
  const page = `http://${address}:${pagePort}`;
  const pending = new Map<string, (r: BridgeResponse) => void>();

  const callDesk = (call: BridgeRequest): Promise<unknown> => new Promise((resolve, reject) => {
    const refusal = phoneCallRefusal(call.method, call.params);
    if (refusal) return reject(new Error(refusal));
    if (pending.size >= MAX_PENDING) return reject(new Error('Too many calls at once.'));
    const id = randomUUID();
    const timer = setTimeout(() => settle({ id, type: 'error', error: 'DEViLBOX did not answer in time.' }), CALL_TIMEOUT_MS);
    const settle = (r: BridgeResponse): void => {
      clearTimeout(timer);
      pending.delete(id);
      if (r.type === 'result') resolve(r.data);
      else reject(new Error(r.error ?? 'DEViLBOX reported an error.'));
    };
    pending.set(id, settle);
    send({ id, type: 'call', method: call.method, params: call.params });
  });

  const door = new AgentHelper({
    dir: options.dir ?? join(homedir(), '.devilbox'),
    pairingFile: 'phone-pairings.json',
    port: options.port ?? PHONE_REMOTE_PORT,
    host: address,
    origins: [page],
    maxPayload: 4096,
    agentName: () => 'DEViLBOX',
    now: options.now,
    onCall: callDesk,
    onChange: () => report(),
  });
  const report = (): void => {
    if (control.readyState !== WebSocket.OPEN) return;
    const code = door.openCode;
    send({
      t: 'status',
      phones: door.pairedCount,
      connected: door.connected,
      // Behind the #, so the code is never sent over the network.
      url: code ? `${page}/controller.html#${code.value}` : null,
      expires: code?.expires ?? 0,
    });
  };

  control.on('close', () => {
    holder = null;
    door.close();
    for (const [id, settle] of pending) settle({ id, type: 'error', error: 'The phone remote was switched off.' });
  });
  control.on('message', (data) => {
    let m: PhoneControlMessage | BridgeResponse;
    try { m = JSON.parse(String(data)) as PhoneControlMessage | BridgeResponse; } catch { return; }
    if (!m || typeof m !== 'object') return;
    if (!('t' in m)) return pending.get(m.id)?.(m);
    if (m.t === 'pair') { door.startPairing(); report(); }
    if (m.t === 'forget') door.forgetAll();
  });

  door.listen().then(() => {
    // Switched off while the port was opening.
    if (control.readyState !== WebSocket.OPEN) return door.close();
    if (!door.pairedCount) door.startPairing();
    report();
  }, (e: Error) => {
    console.error('[phone-remote] Could not open the port:', e.message);
    fail(`The phone remote could not open port ${options.port ?? PHONE_REMOTE_PORT}. Another program may use it.`);
  });
}
