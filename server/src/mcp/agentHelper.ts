/**
 * The local helper's socket (GF-9): lets one paired DEViLBOX page take an agent's calls.
 * Threats and answers: thoughts/shared/plans/2026-12-22-agent-control-switch.md.
 *
 * Commands never arrive here. They come from the agent over this process's stdin (helper.ts); a client
 * of this socket can only be the page. Never log a code, a secret or a proof.
 *
 * The phone remote (phoneRemote.ts) uses the same pairing for its own socket. There the calls come from
 * the paired page, and `onCall` decides about each one.
 */
import { randomInt, randomUUID } from 'crypto';
import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'fs';
import http from 'http';
import { join } from 'path';
import { WebSocket, WebSocketServer } from 'ws';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
  AGENT_LINK_PORT, AGENT_LINK_REPLACED, CODE_LENGTH, CODE_LETTERS,
  codeKey, fromHex, maskHex, prove, randomHex, sameHex, sha256, toHex,
  type HelperMessage, type PageMessage, type RefusalReason,
} from '../../../src/lib/agentControl/agentLink';
import { AGENT_TOOLS, agentCallRefusal } from '../../../src/lib/agentControl/agentTools';
import type { BridgeRequest, BridgeResponse } from './protocol';

/** The hosted page and the desktop app (Electron loads its page from a file). */
export const PAGE_ORIGINS: readonly string[] = ['https://devilbox.uprough.net', 'file://'];
/** For testing a local build: one extra page origin, and only one on this computer. */
export function extraOrigins(value: string | undefined): string[] {
  return value && /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(value) ? [value] : [];
}

export const CODE_LIFETIME_MS = 5 * 60_000;
export const CODE_TRIES = 5;
const UNUSED_PAIRING_MS = 90 * 24 * 3600_000;
const HANDSHAKE_MS = 10_000;
const MAX_WAITING = 8;
const CALL_TIMEOUT_MS = 120_000;

interface Pairing { id: string; hash: string; pairedAt: number; lastUsedAt: number }
interface Code { value: string; expires: number; triesLeft: number }
interface Pending { resolve: (data: unknown) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }

export interface AgentHelperOptions {
  /** Folder of the pairing file. */
  dir: string;
  port?: number;
  origins?: readonly string[];
  /** Name of the connected agent, shown to the user. */
  agentName?: () => string;
  now?: () => number;
  /** The one address to listen on; this computer only when left out. */
  host?: string;
  /** Name of the pairing file in `dir`. */
  pairingFile?: string;
  maxPayload?: number;
  /** Answer a call from the paired page; a rejection's text goes back to it. Without it such calls are ignored. */
  onCall?: (call: BridgeRequest) => Promise<unknown>;
  /** A page came, went, was paired or forgotten, or a code was tried. */
  onChange?: () => void;
}

export class AgentHelper {
  private server: http.Server | null = null;
  private code: Code | null = null;
  private live: { ws: WebSocket; id: string } | null = null;
  private waiting = new Set<WebSocket>();
  private pending = new Map<string, Pending>();
  private readonly file: string;
  private readonly port: number;
  private readonly host: string;
  private readonly origins: readonly string[];
  private readonly now: () => number;

  constructor(private readonly options: AgentHelperOptions) {
    this.file = join(options.dir, options.pairingFile ?? 'agent-pairings.json');
    this.port = options.port ?? AGENT_LINK_PORT;
    this.host = options.host ?? '127.0.0.1';
    this.origins = options.origins ?? PAGE_ORIGINS;
    this.now = options.now ?? Date.now;
  }

  /** Open the socket if it is not open. Rejects when another helper holds the port. */
  async listen(): Promise<void> {
    if (this.server) return;
    const server = http.createServer((_req, res) => { res.writeHead(404).end(); });
    const wss = new WebSocketServer({
      server,
      maxPayload: this.options.maxPayload ?? 32 * 1024 * 1024,
      verifyClient: ({ origin, req }: { origin: string; req: http.IncomingMessage }) =>
        this.origins.includes(origin) && req.headers.host === `${this.host}:${this.port}` && this.waiting.size < MAX_WAITING,
    });
    wss.on('connection', (ws) => this.accept(ws));
    wss.on('error', () => { /* reported by the listen promise */ });
    this.server = server;
    try {
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        server.listen(this.port, this.host, resolve);
      });
    } catch (e) {
      this.server = null;
      throw (e as NodeJS.ErrnoException).code === 'EADDRINUSE'
        ? new Error('Another DEViLBOX helper (another agent session) or another program already uses the helper port. Close it, then try again.')
        : e;
    }
  }

  close(): void {
    this.dropAll();
    this.server?.close();
    this.server?.closeAllConnections();
    this.server = null;
  }

  /** A new one-use code; it replaces the last one. */
  startPairing(): string {
    const value = Array.from({ length: CODE_LENGTH }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join('');
    this.code = { value, expires: this.now() + CODE_LIFETIME_MS, triesLeft: CODE_TRIES };
    return value;
  }

  /** End the open code, so a pairing that is still being checked fails too, and drop every page. */
  private dropAll(): void {
    this.code = null;
    this.live?.ws.terminate();
    for (const ws of this.waiting) ws.terminate();
  }

  /** The code a page can still pair with. */
  get openCode(): { value: string; expires: number } | null {
    const code = this.code;
    return code && code.expires > this.now() && code.triesLeft > 0 ? { value: code.value, expires: code.expires } : null;
  }

  get pairedCount(): number { return this.readPairings().length; }
  get connected(): boolean { return this.live !== null; }

  /** Forget every pairing and drop the connected page. */
  forgetAll(): void {
    this.writePairings([]);
    this.dropAll();
    this.options.onChange?.();
  }

  /** Run one allowed call in the page. */
  async callPage(method: string, params: Record<string, unknown>): Promise<unknown> {
    const refusal = agentCallRefusal(method, params);
    if (refusal) throw new Error(refusal);
    await this.listen();
    const live = this.live;
    if (!live) {
      throw new Error('DEViLBOX is not connected. Ask the user to open DEViLBOX, then Settings, AI Help, and to switch on '
        + '"Let an AI agent control DEViLBOX". A page that was never paired needs a code: call start_pairing.');
    }
    const id = randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`DEViLBOX did not answer ${method} in time.`));
      }, CALL_TIMEOUT_MS);
      this.pending.set(id, { resolve, reject, timer });
      live.ws.send(JSON.stringify({ id, type: 'call', method, params } satisfies BridgeRequest));
    });
  }

  private accept(ws: WebSocket): void {
    this.waiting.add(ws);
    const timeout = setTimeout(() => ws.terminate(), HANDSHAKE_MS);
    const settle = (): void => { clearTimeout(timeout); this.waiting.delete(ws); };
    const send = (m: HelperMessage): void => ws.send(JSON.stringify(m));
    const refuse = (reason: RefusalReason): void => { send({ t: 'refused', reason }); ws.close(); };
    /** The one step a waiting page may take next; taken once. */
    let step: ((m: PageMessage) => Promise<void>) | null = (m) => hello(m);

    const hello = async (m: PageMessage): Promise<void> => {
      if (m.t !== 'hello' || !fromHex(m.nonce, 16)) return refuse('bad-message');
      const nonce = randomHex(16);
      const nonces = `${m.nonce}|${nonce}`;
      if (m.mode === 'pair') {
        step = (p) => pair(p, nonces);
        return send({ t: 'challenge', nonce });
      }
      const pairing = this.readPairings().find((p) => Array.isArray(m.ids) && m.ids.includes(p.id));
      if (!pairing) return refuse('unknown-pairing');
      const key = fromHex(pairing.hash)!;
      const proof = await prove(key, 'helper', nonces);
      step = async (p) => {
        const answer = p.t === 'proof' ? fromHex(p.proof) : null;
        if (!answer) return refuse('bad-message');
        const secret = fromHex(maskHex(answer, await prove(key, 'page', nonces)))!;
        const known = sameHex(toHex(await sha256(secret)), pairing.hash);
        // Read again: the pairing may have been removed while the proof was on its way.
        const all = this.readPairings();
        const stored = all.find((x) => x.id === pairing.id);
        if (!known || !stored) return refuse('unknown-pairing');
        stored.lastUsedAt = this.now();
        this.writePairings(all);
        goLive(pairing.id, { t: 'ready', agent: this.agentName() });
      };
      send({ t: 'challenge', nonce, id: pairing.id, proof });
    };

    const pair = async (m: PageMessage, nonces: string): Promise<void> => {
      if (m.t !== 'proof' || !fromHex(m.proof)) return refuse('bad-message');
      const code = this.code;
      if (!code || code.expires <= this.now() || code.triesLeft <= 0) return refuse('no-code');
      // Counted before the slow check, so tries sent side by side count too.
      code.triesLeft--;
      const key = await codeKey(code.value, nonces);
      if (!sameHex(m.proof, await prove(key, 'page', nonces))) {
        this.options.onChange?.();
        return refuse('wrong-code');
      }
      const secret = fromHex(randomHex(32))!;
      const [hash, proof, mask] = await Promise.all([sha256(secret), prove(key, 'helper', nonces), prove(key, 'secret', nonces)]);
      if (this.code !== code) return refuse('no-code');
      this.code = null;
      const id = randomUUID();
      const at = this.now();
      this.writePairings([...this.readPairings(), { id, hash: toHex(hash), pairedAt: at, lastUsedAt: at }]);
      goLive(id, { t: 'paired', proof, id, secret: maskHex(secret, mask), agent: this.agentName() });
    };

    const goLive = (id: string, message: HelperMessage): void => {
      if (ws.readyState !== WebSocket.OPEN) return;
      settle();
      const old = this.live;
      this.live = { ws, id };
      if (old) { this.failPending(); old.ws.close(AGENT_LINK_REPLACED); }
      send(message);
      this.options.onChange?.();
    };

    ws.on('message', (data) => {
      let m: unknown;
      try { m = JSON.parse(String(data)); } catch { return ws.terminate(); }
      if (!m || typeof m !== 'object') return ws.terminate();
      if (this.live?.ws === ws) return this.onLiveMessage(ws, m as BridgeResponse | BridgeRequest | PageMessage);
      const next = step;
      step = null;
      if (!next) return ws.terminate();
      next(m as PageMessage).catch(() => ws.terminate());
    });
    ws.on('error', () => ws.terminate());
    ws.on('close', () => {
      settle();
      if (this.live?.ws !== ws) return;
      this.live = null;
      this.failPending();
      this.options.onChange?.();
    });
  }

  private onLiveMessage(from: WebSocket, m: BridgeResponse | BridgeRequest | PageMessage): void {
    if ('t' in m) {
      if (m.t !== 'forget' || !this.live) return;
      const { id, ws } = this.live;
      this.writePairings(this.readPairings().filter((p) => p.id !== id));
      ws.close();
      return;
    }
    if (m.type === 'call') {
      const { id } = m;
      const answer = (r: Omit<BridgeResponse, 'id'>): void => {
        if (this.live?.ws === from) from.send(JSON.stringify({ id, ...r } satisfies BridgeResponse));
      };
      this.options.onCall?.(m).then(
        (data) => answer({ type: 'result', data }),
        (e: unknown) => answer({ type: 'error', error: e instanceof Error ? e.message : 'The call failed.' }),
      );
      return;
    }
    const waiting = this.pending.get(m.id);
    if (!waiting) return;
    this.pending.delete(m.id);
    clearTimeout(waiting.timer);
    if (m.type === 'error') waiting.reject(new Error(m.error ?? 'DEViLBOX reported an error'));
    else waiting.resolve(m.data);
  }

  private failPending(): void {
    for (const p of this.pending.values()) {
      clearTimeout(p.timer);
      p.reject(new Error('DEViLBOX disconnected.'));
    }
    this.pending.clear();
  }

  private agentName(): string {
    return (this.options.agentName?.() ?? 'Agent').slice(0, 60);
  }

  private readPairings(): Pairing[] {
    let stored: unknown;
    try { stored = JSON.parse(readFileSync(this.file, 'utf8')); } catch { return []; }
    if (!Array.isArray(stored)) return [];
    return (stored as Pairing[]).filter((p) =>
      typeof p?.id === 'string' && fromHex(p.hash) !== null && this.now() - p.lastUsedAt < UNUSED_PAIRING_MS);
  }

  private writePairings(pairings: Pairing[]): void {
    mkdirSync(this.options.dir, { recursive: true, mode: 0o700 });
    // mkdir leaves the rights of a folder that was there before.
    chmodSync(this.options.dir, 0o700);
    const temp = `${this.file}.${randomUUID()}`;
    writeFileSync(temp, JSON.stringify(pairings), { mode: 0o600 });
    renameSync(temp, this.file);
  }
}

const START_PAIRING = 'start_pairing';

/** What the agent talks to: the allowed tools, and the helper's own tool that makes a pairing code. */
export async function createHelperServer(helper: AgentHelper): Promise<McpServer> {
  // Loaded late: mcpServer reads DEVILBOX_API_BASE when it loads, and helper.ts sets it first.
  const { createMcpServer } = await import('./mcpServer');
  const mcp = createMcpServer({
    callBrowser: (method, params) => helper.callPage(method, params),
    allowTool: (name) => AGENT_TOOLS.has(name) || name === START_PAIRING,
  });
  mcp.tool(
    START_PAIRING,
    'Get a one-use code that pairs a DEViLBOX page with this computer. Show the code to the user, who types it in DEViLBOX under Settings, AI Help. Needed once; the pairing is remembered.',
    {},
    async () => {
      await helper.listen();
      const code = helper.startPairing();
      return { content: [{ type: 'text' as const, text: `Pairing code: ${code.slice(0, 4)} ${code.slice(4)}. It works once, for ${CODE_LIFETIME_MS / 60_000} minutes. Tell the user to type it in DEViLBOX under Settings, AI Help.` }] };
    },
  );
  return mcp;
}
