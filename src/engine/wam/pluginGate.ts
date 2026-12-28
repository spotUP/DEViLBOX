/**
 * The one door through which plugin code enters the page. A plugin's code can do anything the page can do,
 * so an address outside our own plugin folder is loaded only after the person allowed exactly that address.
 */
import { usePluginPermissionStore } from '@/stores/usePluginPermissionStore';
import { pluginAddress, type PluginAddress } from './pluginAddress';
import { importModule } from './importModule';

/** 'ask': on another server and not allowed yet. 'refused': cannot be allowed. */
export type PluginLoadState = 'load' | 'ask' | 'refused';

export function pluginLoadState(address: PluginAddress, allowed = usePluginPermissionStore.getState().allowed): PluginLoadState {
  if (address.kind === 'refused') return 'refused';
  return address.kind === 'own' || allowed.includes(address.href) ? 'load' : 'ask';
}

const mayLoad = (moduleUrl: unknown): boolean => pluginLoadState(pluginAddress(moduleUrl)) === 'load';

/** An allowed address may not send the browser on to code on a server nobody was asked about. */
async function checkRedirect(href: string): Promise<void> {
  const response = await fetch(href);
  void response.body?.cancel().catch(() => {});
  if (!response.ok) throw new Error(`Failed to fetch the plugin (HTTP ${response.status}): ${href}`);
  if (!response.redirected) return;
  const from = pluginAddress(href);
  const to = pluginAddress(response.url);
  if (from.kind === 'refused' || to.kind !== from.kind || new URL(from.href).origin !== new URL(to.href).origin) {
    throw new Error('The plugin address leads on to another server, so its code was not loaded.');
  }
}

function allowedHref(moduleUrl: unknown): string {
  const address = pluginAddress(moduleUrl);
  if (address.kind === 'refused') throw new Error(address.reason);
  if (pluginLoadState(address) !== 'load') throw new Error('This plugin is on another server and was not allowed.');
  return address.href;
}

/** Import a plugin's entry module. Throws, without contacting the server, when it is not allowed. */
export async function importPlugin(moduleUrl: unknown): Promise<Record<string, unknown>> {
  const href = allowedHref(moduleUrl);
  await checkRedirect(href);
  return importModule(href);
}

/** Import a GUI file that lies next to the entry module of an allowed plugin. */
export async function importPluginGui(moduleUrl: unknown, file: string): Promise<Record<string, unknown>> {
  const href = new URL(file, allowedHref(moduleUrl)).href;
  await checkRedirect(href);
  return importModule(href);
}

/**
 * True when the plugin may load now. Otherwise asks for it and calls `onAllowed` once, at the moment it is
 * allowed; `stopWaiting` ends that wait when the synth or effect is disposed.
 */
export function requestPlugin(moduleUrl: string, onAllowed: () => void): { allowed: boolean; stopWaiting: () => void } {
  if (mayLoad(moduleUrl)) return { allowed: true, stopWaiting: () => {} };
  usePluginPermissionStore.getState().request(moduleUrl);
  const stopWaiting = usePluginPermissionStore.subscribe(() => {
    if (!mayLoad(moduleUrl)) return;
    stopWaiting();
    onAllowed();
  });
  return { allowed: false, stopWaiting };
}
