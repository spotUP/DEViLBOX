/**
 * DJRemoteControlButton: switches the phone remote on and off, shows its one-use code and the paired phone.
 *
 * The remote is on for as long as this component holds its host socket, so leaving the DJ view
 * switches it off. Only a page on the computer that runs the local server can offer it.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { Button } from '@components/ui/Button';
import { Toggle } from '@components/controls/Toggle';
import { openPhoneRemote, type PhoneRemoteHost } from '@/bridge/phoneRemoteHost';
import { isLocalPage } from '@/bridge/relayEndpoint';
import type { PhoneRemoteStatus } from '@/lib/dj/phoneRemote';
import { QRCode } from './QRCode';

/** Loaded on the first call: the bridge brings every handler with it. */
const run: Parameters<typeof openPhoneRemote>[0] = async (method, params) =>
  (await import('@/bridge/MCPBridge')).dispatchBridgeCall(method, params);

export const DJRemoteControlButton: React.FC = () => {
  const [showPanel, setShowPanel] = useState(false);
  const [on, setOn] = useState(false);
  const [status, setStatus] = useState<PhoneRemoteStatus | null>(null);
  const [problem, setProblem] = useState('');
  const hostRef = useRef<PhoneRemoteHost | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [panelPos, setPanelPos] = useState({ top: 0, right: 0 });

  const switchTo = useCallback((next: boolean) => {
    hostRef.current?.close();
    setStatus(null);
    setProblem('');
    setOn(next);
    hostRef.current = next
      ? openPhoneRemote(run, setStatus, (text) => { hostRef.current = null; setOn(false); setStatus(null); setProblem(text); })
      : null;
  }, []);

  useEffect(() => () => hostRef.current?.close(), []);

  // The server refuses a code after its time; take it off the screen then too.
  const url = status?.url ?? null;
  const expires = status?.expires ?? 0;
  useEffect(() => {
    if (!url) return;
    const timer = setTimeout(() => setStatus((s) => (s?.url === url ? { ...s, url: null } : s)), expires - Date.now());
    return () => clearTimeout(timer);
  }, [url, expires]);

  useEffect(() => {
    if (!showPanel) return;
    const onPointerDown = (e: PointerEvent): void => {
      const target = e.target as Node;
      if (!buttonRef.current?.contains(target) && !panelRef.current?.contains(target)) setShowPanel(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [showPanel]);

  if (!isLocalPage()) return null;

  const togglePanel = (): void => {
    const rect = buttonRef.current?.getBoundingClientRect();
    if (rect) setPanelPos({ top: rect.bottom + 4, right: Math.max(0, window.innerWidth - rect.right) });
    setShowPanel(!showPanel);
  };
  const phones = status?.phones ?? 0;

  return (
    <div className="relative">
      <Button
        ref={buttonRef}
        variant="ghost"
        size="md"
        className={on ? 'btn-on' : ''}
        onClick={togglePanel}
        aria-expanded={showPanel}
        title="Control the decks from a phone"
      >
        Remote
      </Button>

      {showPanel && createPortal(
        <div
          ref={panelRef}
          role="dialog"
          aria-label="Phone remote"
          style={{ position: 'fixed', top: panelPos.top, right: panelPos.right }}
          className="z-[99991] w-72 flex flex-col gap-3 bg-dark-bgSecondary border border-dark-borderLight rounded-lg p-4 shadow-xl text-[11px] text-text-secondary"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs text-text-primary">Phone remote</span>
            <div className="flex items-center gap-2">
              <Toggle label="Phone remote" hideLabel size="sm" value={on} onChange={switchTo} />
              <Button variant="icon" size="icon" aria-label="Close" onClick={() => setShowPanel(false)}><X size={14} /></Button>
            </div>
          </div>

          {problem && <p className="text-accent-error" role="alert">{problem}</p>}
          {!on && <p>Control the decks from a phone on the same Wi-Fi. While this is off, no phone can connect. Leaving the DJ view switches it off.</p>}
          {on && !status && <p>Starting.</p>}

          {status && url && (
            <div className="flex flex-col items-center gap-2 text-center">
              <QRCode url={url} size={200} />
              <p>Scan with the phone camera. The code works once, for 5 minutes.</p>
              <Button size="sm" onClick={() => void navigator.clipboard?.writeText(url)}>Copy Address</Button>
            </div>
          )}
          {status && !url && (
            <Button size="sm" onClick={() => hostRef.current?.send({ t: 'pair' })}>{phones ? 'Pair Another Phone' : 'New Code'}</Button>
          )}

          {status && phones > 0 && (
            <div className="flex items-center justify-between gap-2 border-t border-dark-border pt-3">
              <span role="status" className={status.connected ? 'text-accent-success' : ''}>
                {phones === 1 ? '1 phone paired' : `${phones} phones paired`}{status.connected ? ', connected' : ', not connected'}
              </span>
              <Button variant="danger" size="sm" onClick={() => hostRef.current?.send({ t: 'forget' })}>{phones === 1 ? 'Remove Phone' : 'Remove Phones'}</Button>
            </div>
          )}
        </div>,
        document.body,
      )}
    </div>
  );
};
