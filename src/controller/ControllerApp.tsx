/**
 * The phone remote page of the DJ view (controller.html): decks, crossfader, filters, Auto DJ and duck.
 *
 * A light page: no audio engine and no store. It can make only the calls in PHONE_CALLS; the server refuses
 * every other. There is no microphone here: browsers give one only to a secure page, and this page
 * comes over plain http from the computer on the local network.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pause, Play, Square } from 'lucide-react';
import { Button } from '@components/ui/Button';
import * as link from './ControllerWebSocket';

const POLL_MS = 200;

interface DeckState {
  isPlaying: boolean;
  trackName: string;
  effectiveBPM: number;
  elapsedMs: number;
  eqLowKill: boolean;
  eqMidKill: boolean;
  eqHighKill: boolean;
  musicalKey: string | null;
}

interface DJState {
  decks: { A: DeckState; B: DeckState };
  crossfaderPosition: number;
  autoDJEnabled: boolean;
}

const EMPTY_DECK: DeckState = {
  isPlaying: false, trackName: '', effectiveBPM: 0, elapsedMs: 0,
  eqLowKill: false, eqMidKill: false, eqHighKill: false, musicalKey: null,
};

/** A lost tap shows by itself: the next poll brings the old state back. */
const send = (method: string, params?: Record<string, unknown>): Promise<unknown> => link.call(method, params).catch(() => undefined);

function formatTime(ms: number): string {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

const Tap: React.FC<{ on?: boolean; label?: string; onTap: () => void; children: React.ReactNode }> = ({ on, label, onTap, children }) => (
  <Button size="lg" className={`flex-1 min-w-0 ${on ? 'btn-on' : ''}`} aria-label={label} aria-pressed={on} onClick={onTap}>{children}</Button>
);

/** Acts while the finger is down. The captured pointer always brings the release. */
const Hold: React.FC<{ onDown: () => void; onUp: () => void; children: React.ReactNode }> = ({ onDown, onUp, children }) => {
  const [held, setHeld] = useState(false);
  return (
    <Button
      size="lg"
      className={`w-full touch-none ${held ? 'btn-on' : ''}`}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setHeld(true); onDown(); }}
      onLostPointerCapture={() => { setHeld(false); onUp(); }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {children}
    </Button>
  );
};

const DeckPanel: React.FC<{ deck: DeckState; id: 'A' | 'B' }> = ({ deck, id }) => {
  const kill = (band: 'low' | 'mid' | 'high', killed: boolean): void => { void send('dj_eq_kill', { deckId: id, band, kill: !killed }); };
  return (
    <section className="flex-1 min-w-0 p-2 flex flex-col gap-2" aria-label={`Deck ${id}`}>
      <div>
        <div className="text-[11px] text-text-muted">Deck {id}</div>
        <div className="text-sm truncate">{deck.trackName || 'No track'}</div>
        <div className="flex gap-2 text-[11px] font-mono text-text-secondary">
          <span>{deck.effectiveBPM > 0 ? `${deck.effectiveBPM.toFixed(1)} BPM` : ''}</span>
          <span>{deck.musicalKey ?? ''}</span>
          <span className="ml-auto">{formatTime(deck.elapsedMs)}</span>
        </div>
      </div>
      <div className="flex gap-1">
        <Tap on={deck.isPlaying} label={deck.isPlaying ? `Pause deck ${id}` : `Play deck ${id}`} onTap={() => void send('dj_toggle_play', { deckId: id })}>
          {deck.isPlaying ? <Pause size={18} /> : <Play size={18} />}
        </Tap>
        <Tap label={`Stop deck ${id}`} onTap={() => void send('dj_stop', { deckId: id })}><Square size={18} /></Tap>
        <Tap label={`Sync deck ${id}`} onTap={() => void send('dj_sync', { deckId: id })}>Sync</Tap>
      </div>
      <div className="text-[11px] text-text-muted">Cut</div>
      <div className="flex gap-1">
        <Tap on={deck.eqLowKill} onTap={() => kill('low', deck.eqLowKill)}>Low</Tap>
        <Tap on={deck.eqMidKill} onTap={() => kill('mid', deck.eqMidKill)}>Mid</Tap>
        <Tap on={deck.eqHighKill} onTap={() => kill('high', deck.eqHighKill)}>High</Tap>
      </div>
    </section>
  );
};

const Crossfader: React.FC<{ value: number }> = ({ value }) => {
  const [held, setHeld] = useState<number | null>(null);
  const wanted = useRef<number | null>(null);
  const busy = useRef(false);

  /** One call at a time, always with the newest position. */
  const move = useCallback(async (position: number) => {
    wanted.current = position;
    if (busy.current) return;
    busy.current = true;
    while (wanted.current !== null) {
      const next: number = wanted.current;
      wanted.current = null;
      await send('dj_crossfader', { position: next });
    }
    busy.current = false;
  }, []);

  const follow = (e: React.PointerEvent<HTMLDivElement>): void => {
    const rect = e.currentTarget.getBoundingClientRect();
    const position = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    setHeld(position);
    void move(position);
  };
  const shown = held ?? value;

  return (
    <div className="px-3 py-2">
      <div className="flex justify-between text-[11px] text-text-muted mb-1"><span>A</span><span>Crossfader</span><span>B</span></div>
      <div
        role="slider"
        aria-label="Crossfader"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(shown * 100)}
        className="relative h-12 bg-dark-bgTertiary border border-dark-borderLight rounded touch-none"
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); follow(e); }}
        onPointerMove={(e) => { if (held !== null) follow(e); }}
        onLostPointerCapture={() => setHeld(null)}
      >
        <div className="absolute inset-y-1 w-10 -translate-x-1/2 rounded bg-accent-primary" style={{ left: `calc(20px + ${shown} * (100% - 40px))` }} />
      </div>
    </div>
  );
};

const NOTICE: Record<Exclude<link.PhoneLinkStatus, 'connected'>, string> = {
  connecting: 'Connecting to DEViLBOX.',
  waiting: 'DEViLBOX does not answer. Open the DJ view on the computer and switch the phone remote on.',
  unpaired: 'This phone is not paired. In the DJ view on the computer choose Remote, then scan the code with this phone.',
  replaced: 'Another phone or tab uses the remote now.',
};

export const ControllerApp: React.FC = () => {
  const [status, setStatus] = useState<link.PhoneLinkStatus>('connecting');
  const [problem, setProblem] = useState('');
  const [state, setState] = useState<DJState | null>(null);

  useEffect(() => link.start((s, text) => { setStatus(s); setProblem(text); }), []);

  useEffect(() => {
    if (status !== 'connected') return;
    let busy = false;
    const poll = setInterval(() => {
      if (busy) return;
      busy = true;
      void send('dj_get_state').then((data) => {
        busy = false;
        if (data) setState(data as DJState);
      });
    }, POLL_MS);
    return () => clearInterval(poll);
  }, [status]);

  if (status !== 'connected') {
    return (
      <main className="h-full flex flex-col items-center justify-center gap-4 p-6 text-center bg-dark-bg text-text-primary">
        {/* Icon file, not DevilboxLogo: this bundle stays free of the theme store. */}
        <img src="/icon.svg" alt="" width={72} height={72} />
        <h1 className="text-sm">DEViLBOX phone remote</h1>
        {problem && <p className="text-sm text-accent-error" role="alert">{problem}</p>}
        <p className="text-sm text-text-secondary">{NOTICE[status]}</p>
        {status === 'replaced' && <Button variant="primary" size="lg" onClick={link.connect}>Use This Phone</Button>}
      </main>
    );
  }

  const filter = (deckId: 'A' | 'B', position: number) => () => { void send('dj_filter', { deckId, position }); };
  const autoDJ = state?.autoDJEnabled ?? false;
  return (
    <main className="h-full flex flex-col bg-dark-bg text-text-primary overflow-y-auto">
      <div className="flex border-b border-dark-border">
        <DeckPanel deck={state?.decks.A ?? EMPTY_DECK} id="A" />
        <DeckPanel deck={state?.decks.B ?? EMPTY_DECK} id="B" />
      </div>
      <Crossfader value={state?.crossfaderPosition ?? 0.5} />
      <div className="px-3 py-2">
        <div className="text-[11px] text-text-muted mb-1">Filter while held</div>
        <div className="grid grid-cols-2 gap-1">
          <Hold onDown={filter('A', -0.8)} onUp={filter('A', 0)}>High Pass A</Hold>
          <Hold onDown={filter('B', -0.8)} onUp={filter('B', 0)}>High Pass B</Hold>
          <Hold onDown={filter('A', 0.8)} onUp={filter('A', 0)}>Low Pass A</Hold>
          <Hold onDown={filter('B', 0.8)} onUp={filter('B', 0)}>Low Pass B</Hold>
        </div>
      </div>
      <div className="flex gap-1 px-3 py-2">
        <Tap on={autoDJ} onTap={() => void send(autoDJ ? 'dj_auto_dj_disable' : 'dj_auto_dj_enable')}>Auto DJ</Tap>
        {autoDJ && <Tap onTap={() => void send('dj_auto_dj_skip')}>Skip Track</Tap>}
      </div>
      <div className="mt-auto px-3 pt-2 pb-6">
        <Hold onDown={() => void send('dj_duck')} onUp={() => void send('dj_unduck')}>Lower Music While Held</Hold>
      </div>
    </main>
  );
};
