/**
 * The phone remote of the DJ view: its port, its messages and the only calls a phone may make, spelled once
 * for the server, the DJ view and the phone page. The pairing itself is the agent link's (agentLink.ts).
 *
 * Leaf module: the server bundles it.
 */
/** Open on the local network only while the remote is switched on. */
export const PHONE_REMOTE_PORT = 4014;
/** Path on the loopback relay. The remote is on for as long as the DJ view holds this socket. */
export const PHONE_CONTROL_PATH = '/controller';

/** DJ view to server. Its answers to calls are BridgeResponse. */
export type PhoneControlMessage = { t: 'pair' } | { t: 'forget' };

/** Server to DJ view. Calls from the phone are BridgeRequest. */
export type PhoneRemoteMessage =
  | { t: 'status'; phones: number; connected: boolean; /** Page address with the one-use code. */ url: string | null; expires: number }
  | { t: 'problem'; text: string };
export type PhoneRemoteStatus = Extract<PhoneRemoteMessage, { t: 'status' }>;

type Check = (value: unknown) => boolean;
const oneOf = (...values: unknown[]): Check => (v) => values.includes(v);
const between = (low: number, high: number): Check => (v) => typeof v === 'number' && v >= low && v <= high;
const deckId = oneOf('A', 'B');

/** What the phone page uses, with every parameter it sends. */
export const PHONE_CALLS: ReadonlyMap<string, Readonly<Record<string, Check>>> = new Map<string, Record<string, Check>>([
  ['dj_get_state', {}],
  ['dj_toggle_play', { deckId }],
  ['dj_stop', { deckId }],
  ['dj_sync', { deckId }],
  ['dj_eq_kill', { deckId, band: oneOf('low', 'mid', 'high'), kill: oneOf(true, false) }],
  ['dj_crossfader', { position: between(0, 1) }],
  ['dj_filter', { deckId, position: between(-1, 1) }],
  ['dj_duck', {}],
  ['dj_unduck', {}],
  ['dj_auto_dj_enable', {}],
  ['dj_auto_dj_disable', {}],
  ['dj_auto_dj_skip', {}],
]);

/** Why a phone may not make this call, or null when it may. */
export function phoneCallRefusal(method: unknown, params: unknown): string | null {
  const checks = typeof method === 'string' ? PHONE_CALLS.get(method) : undefined;
  if (!checks) return 'The phone remote cannot do this.';
  if (!params || typeof params !== 'object' || Array.isArray(params)) return 'Wrong parameters.';
  const given = params as Record<string, unknown>;
  const names = Object.keys(checks);
  // As many as expected and every expected one right: nothing extra gets through.
  const right = Object.keys(given).length === names.length && names.every((name) => checks[name](given[name]));
  return right ? null : 'Wrong parameters.';
}
