/**
 * What the address of a plugin's code is: on our own server, on another server, or not usable at all.
 * Decided on the parsed address, never on its text, because an address can be written in many ways.
 */

/** Folders of our own server that hold plugin code. Everything else there may hold files other people uploaded. */
const OWN_PLUGIN_FOLDERS = ['wam/'];

const MAX_LENGTH = 2048;

export type PluginAddress =
  | { kind: 'own' | 'foreign'; /** The one exact, absolute address that is asked for, stored and loaded. */ href: string; host: string }
  | { kind: 'refused'; reason: string };

const refused = (reason: string): PluginAddress => ({ kind: 'refused', reason });
const bareHost = (hostname: string): string => hostname.replace(/\.+$/, '').toLowerCase();

export function pluginAddress(raw: unknown, page: string = globalThis.location?.href ?? 'http://localhost/'): PluginAddress {
  if (typeof raw !== 'string' || !raw.trim()) return refused('There is no plugin address.');
  if (raw.length > MAX_LENGTH) return refused('The plugin address is too long.');
  const here = new URL(page);
  let url: URL;
  try { url = new URL(raw, here); } catch { return refused('The plugin address is not a valid web address.'); }

  if (url.protocol !== 'https:' && url.protocol !== 'http:') return refused('A plugin address must start with https:// or http://.');
  if (url.username || url.password) return refused('A plugin address must not contain a user name or password.');
  url.hash = '';

  // Our own host under another spelling (a trailing dot, http for https) is still our own host.
  if (bareHost(url.hostname) === bareHost(here.hostname) && url.port === here.port) {
    const base = import.meta.env?.BASE_URL || '/';
    const inFolder = OWN_PLUGIN_FOLDERS.some((folder) => url.pathname.startsWith(new URL(base + folder, here).pathname));
    // A percent sign could hide a slash or dots that the server reads as a way out of the folder.
    if (url.origin !== here.origin || !inFolder || url.pathname.includes('%')) {
      return refused('This address is on the DEViLBOX server, but not in its plugin folder.');
    }
    return { kind: 'own', href: url.href, host: url.host };
  }
  return { kind: 'foreign', href: url.href, host: url.host };
}
