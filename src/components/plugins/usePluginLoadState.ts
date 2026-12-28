/** Whether the plugin at an address may load, kept up to date while the person allows or takes back. */
import { usePluginPermissionStore } from '@stores/usePluginPermissionStore';
import { pluginAddress, type PluginAddress } from '@engine/wam/pluginAddress';
import { pluginLoadState, type PluginLoadState } from '@engine/wam/pluginGate';

export function usePluginLoadState(moduleUrl: string | undefined): { address: PluginAddress; state: PluginLoadState } {
  const allowed = usePluginPermissionStore((s) => s.allowed);
  const address = pluginAddress(moduleUrl);
  return { address, state: pluginLoadState(address, allowed) };
}
