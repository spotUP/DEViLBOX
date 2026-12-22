/**
 * Agent control (GF-9): the switch, the pairings and the state of the link to the local helper.
 * The switch, `paused` and the pairings are kept in this browser; a pairing's secret never leaves it
 * in readable form after pairing. The link itself lives in src/bridge/agentLinkClient.ts.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export const AGENT_CONTROL_KEY = 'devilbox-agent-control';

export interface AgentPairing {
  id: string;
  secret: string;
  /** Name the agent gave itself. */
  name: string;
  pairedAt: number;
  lastUsedAt: number;
}

export type AgentLinkStatus =
  | 'idle'
  | 'connecting'
  | 'connected'
  /** Nothing answers on the helper port; dialled again later. */
  | 'no-helper'
  /** The helper does not know our pairing, or the answer did not come from the helper. */
  | 'refused'
  /** Another DEViLBOX page took the link. */
  | 'replaced';

interface AgentControlState {
  enabled: boolean;
  /** Disconnect was pressed: stay off until the user connects again, also after a reload. */
  paused: boolean;
  pairings: AgentPairing[];
  status: AgentLinkStatus;
  connectedId: string | null;
}

interface AgentControlActions {
  setEnabled: (enabled: boolean) => void;
  setPaused: (paused: boolean) => void;
  setLink: (status: AgentLinkStatus, connectedId?: string | null) => void;
  addPairing: (pairing: AgentPairing) => void;
  markUsed: (id: string, name: string) => void;
  removePairing: (id: string) => void;
}

export const useAgentControlStore = create<AgentControlState & AgentControlActions>()(
  persist(
    (set) => ({
      enabled: false,
      paused: false,
      pairings: [],
      status: 'idle',
      connectedId: null,

      setEnabled: (enabled) => set({ enabled, paused: false }),
      setPaused: (paused) => set({ paused }),
      setLink: (status, connectedId = null) => set({ status, connectedId }),
      addPairing: (pairing) => set((s) => ({ pairings: [...s.pairings, pairing], paused: false })),
      markUsed: (id, name) => set((s) => ({
        pairings: s.pairings.map((p) => (p.id === id ? { ...p, name, lastUsedAt: Date.now() } : p)),
      })),
      removePairing: (id) => set((s) => ({ pairings: s.pairings.filter((p) => p.id !== id) })),
    }),
    {
      name: AGENT_CONTROL_KEY,
      version: 1,
      partialize: ({ enabled, paused, pairings }) => ({ enabled, paused, pairings }),
    },
  ),
);

/** The agent in control now, or undefined. */
export const selectConnectedAgent = (s: AgentControlState): AgentPairing | undefined =>
  s.status === 'connected' ? s.pairings.find((p) => p.id === s.connectedId) : undefined;
