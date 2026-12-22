/**
 * AgentControlSign - shown while an AI agent controls the app (GF-9). It cannot be closed,
 * only Disconnect ends it.
 *
 * One of two is on screen: the line at the top of the AI side panel (`inPanel`, with Disconnect), or, while no
 * such line is mounted, the sign in the top bar. That sign is small and opens the panel on Agent Control; in a
 * fullscreen view no panel can open, so there it holds Disconnect itself.
 *
 * The top bar holds an invisible stand-in that keeps the room; the sign itself lies over it from <body>, or from
 * the element that is fullscreen, so that no dialog and no fullscreen view can cover it.
 */
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { create } from 'zustand';
import { Bot } from 'lucide-react';
import { Button } from '@components/ui/Button';
import { disconnectAgent } from '@/bridge/agentLinkClient';
import { selectConnectedAgent, useAgentControlStore } from '@stores/useAgentControlStore';
import { useAIStore } from '@stores/useAIStore';

const SHAPE = 'h-6 min-w-0 pl-1.5 pr-0.5 flex items-center gap-1.5 rounded-sm text-[11px]';

/** Panel lines mounted now. Counted from the mounted line itself, not from the panel's open flag: the top bar's
 *  sign leaves only while a line is really there. */
const usePanelLines = create(() => ({ count: 0 }));

/** Only children of the fullscreen element are drawn while there is one. */
const signHost = (): Element => {
  const full = document.fullscreenElement;
  return full && full !== document.documentElement ? full : document.body;
};

/** `ownRow`: a view without the navigation bar gives the sign its own top row. `inPanel`: the side panel's line. */
export const AgentControlSign: React.FC<{ ownRow?: boolean; inPanel?: boolean }> = ({ ownRow = false, inPanel = false }) => {
  const agent = useAgentControlStore(selectConnectedAgent);
  const connected = !!agent;
  const lineShown = usePanelLines((s) => s.count > 0);
  const room = useRef<HTMLSpanElement>(null);
  const [host, setHost] = useState(signHost);
  const [place, setPlace] = useState({ left: 0, top: 0, width: 0 });

  useEffect(() => {
    const onChange = (): void => setHost(signHost());
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  // A layout effect: the top bar's sign leaves and comes back in the same paint as the line.
  useLayoutEffect(() => {
    if (!inPanel || !connected) return;
    usePanelLines.setState((s) => ({ count: s.count + 1 }));
    return () => usePanelLines.setState((s) => ({ count: s.count - 1 }));
  }, [inPanel, connected]);

  // No dependency list: the bar's other parts come and go with its renders, and each of them moves the room.
  useLayoutEffect(() => {
    const el = room.current;
    if (!el) return;
    const measure = (): void => {
      const { left, top, width } = el.getBoundingClientRect();
      setPlace((p) => (p.left === left && p.top === top && p.width === width ? p : { left, top, width }));
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(document.documentElement);
    for (const part of el.parentElement?.children ?? []) watch.observe(part);
    // The panel moves when the bar above it changes height; its own height changes with it.
    const panel = el.closest('[data-testid="ai-panel"]');
    if (panel) watch.observe(panel);
    return () => watch.disconnect();
  });

  if (!agent || (!inPanel && lineShown)) return null;
  const inside = inPanel || host !== document.body ? (
    <>
      <Bot size={13} className="shrink-0" aria-hidden />
      <span className="truncate" title={agent.name}>Agent in control: {agent.name}</span>
      <Button size="sm" variant="default" className="!h-5 ml-auto shrink-0 font-normal" onClick={disconnectAgent}>Disconnect</Button>
    </>
  ) : (
    <Button
      size="sm"
      variant="ghost"
      className="!h-5 !px-0 !pr-1 !bg-transparent !text-text-inverse font-normal"
      title={`Agent in control: ${agent.name}. Show Agent Control`}
      onClick={useAIStore.getState().openAgentControl}
    >
      <Bot size={13} className="shrink-0" aria-hidden />
      Agent
    </Button>
  );
  const sign = (
    <>
      <span ref={room} aria-hidden className={`invisible ${SHAPE}`}>{inside}</span>
      {createPortal(
        <span
          role="status"
          className={`fixed z-[1000000] bg-accent-warning text-text-inverse ${SHAPE}`}
          style={{ left: place.left, top: place.top, width: place.width || undefined }}
        >
          {inside}
        </span>,
        host,
      )}
    </>
  );
  if (inPanel) return <div className="shrink-0 px-2 py-1 bg-dark-bgSecondary border-b border-dark-border">{sign}</div>;
  if (!ownRow) return sign;
  // Room on the right for the phone's fixed menu button.
  return (
    <div className="shrink-0 h-14 pl-3 pr-16 flex items-center bg-dark-bgSecondary border-b border-dark-border" style={{ marginTop: 'env(safe-area-inset-top, 0px)' }}>
      {sign}
    </div>
  );
};
