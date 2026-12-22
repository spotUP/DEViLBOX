/**
 * AgentControlSign - shown while an AI agent controls the app (GF-9). It cannot be closed,
 * only Disconnect ends it.
 *
 * The top bar holds an invisible stand-in that keeps the room; the sign itself lies over it from <body>, or from
 * the element that is fullscreen, so that no dialog and no fullscreen view can cover it.
 */
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bot } from 'lucide-react';
import { Button } from '@components/ui/Button';
import { disconnectAgent } from '@/bridge/agentLinkClient';
import { selectConnectedAgent, useAgentControlStore } from '@stores/useAgentControlStore';

const SHAPE = 'h-6 min-w-0 pl-1.5 pr-0.5 flex items-center gap-1.5 rounded-sm text-[11px]';

/** Only children of the fullscreen element are drawn while there is one. */
const signHost = (): Element => {
  const full = document.fullscreenElement;
  return full && full !== document.documentElement ? full : document.body;
};

/** `ownRow`: a view without the navigation bar gives the sign its own top row. */
export const AgentControlSign: React.FC<{ ownRow?: boolean }> = ({ ownRow = false }) => {
  const agent = useAgentControlStore(selectConnectedAgent);
  const room = useRef<HTMLSpanElement>(null);
  const [host, setHost] = useState(signHost);
  const [place, setPlace] = useState({ left: 0, top: 0, width: 0 });

  useEffect(() => {
    const onChange = (): void => setHost(signHost());
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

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
    return () => watch.disconnect();
  });

  if (!agent) return null;
  const inside = (
    <>
      <Bot size={13} className="shrink-0" aria-hidden />
      <span className="truncate" title={agent.name}>Agent in control: {agent.name}</span>
      <Button size="sm" variant="default" className="!h-5 shrink-0 font-normal" onClick={disconnectAgent}>Disconnect</Button>
    </>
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
  if (!ownRow) return sign;
  // Room on the right for the phone's fixed menu button.
  return (
    <div className="shrink-0 h-14 pl-3 pr-16 flex items-center bg-dark-bgSecondary border-b border-dark-border" style={{ marginTop: 'env(safe-area-inset-top, 0px)' }}>
      {sign}
    </div>
  );
};
