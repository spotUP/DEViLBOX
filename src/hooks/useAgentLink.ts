import { useEffect } from 'react';
import { startAgentLink } from '@/bridge/agentLinkClient';
import { AGENT_CONTROL_KEY, useAgentControlStore } from '@stores/useAgentControlStore';

/** Runs the agent link while the caller is on screen. Only for AppLayout, which shows the sign or the side panel's line with Disconnect. */
export function useAgentLink(): void {
  const enabled = useAgentControlStore((s) => s.enabled);

  // The switch, Disconnect and Remove also reach the other open tabs.
  useEffect(() => {
    const onStorage = (e: StorageEvent): void => {
      if (e.key === AGENT_CONTROL_KEY) void useAgentControlStore.persist.rehydrate();
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  useEffect(() => {
    if (!enabled) return;
    let gone = false;
    let stop: (() => void) | undefined;
    // On demand: the bridge brings every tool handler with it.
    void import('@/bridge/MCPBridge').then(({ dispatchBridgeCall }) => {
      if (!gone) stop = startAgentLink(dispatchBridgeCall);
    });
    return () => { gone = true; stop?.(); };
  }, [enabled]);
}
