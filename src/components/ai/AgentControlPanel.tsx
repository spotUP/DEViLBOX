/**
 * AgentControlPanel - the Agent Control part of the AI side panel: the switch that lets an AI agent control the app (GF-9),
 * what an agent can do, pairing, and the paired agents.
 */
import React, { useState } from 'react';
import { Bot, Check, X as XIcon } from 'lucide-react';
import { Button } from '@components/ui/Button';
import { Toggle } from '@components/controls/Toggle';
import { connectAgent, pairAgent, removePairing } from '@/bridge/agentLinkClient';
import { useAgentControlStore, type AgentLinkStatus } from '@stores/useAgentControlStore';

const CAN = [
  'Read the open song: patterns, instruments, mixer and settings',
  'Change the open song: write notes, change instruments and effects, move mixer controls',
  'Start and stop playback and play notes, so it can make sound on your speakers',
  'Load songs from the libraries inside the app',
];
const NEVER = [
  'Run scripts or its own code in the page',
  'Read, write or delete files on your computer',
];

const STATUS: Partial<Record<AgentLinkStatus, string>> = {
  connecting: 'Looking for the helper on this computer.',
  connected: 'Connected. The helper on this computer passes the agent\'s commands to DEViLBOX.',
  'no-helper': 'Helper not found. It starts together with your agent; DEViLBOX keeps looking for it.',
  refused: 'The helper on this computer does not know this pairing. Remove it, then pair again with a new code.',
  replaced: 'Another DEViLBOX window has the agent now.',
};

const day = (at: number): string => new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });

const Line: React.FC<{ allowed: boolean; text: string }> = ({ allowed, text }) => {
  const Icon = allowed ? Check : XIcon;
  return (
    <li className="flex items-start gap-1.5 text-[11px] text-text-primary">
      <Icon size={12} className={`mt-0.5 shrink-0 ${allowed ? 'text-accent-warning' : 'text-accent-success'}`} aria-label={allowed ? 'Allowed' : 'Blocked'} />
      <span>{text}</span>
    </li>
  );
};

const PairForm: React.FC = () => {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const result = await pairAgent(code);
    setBusy(false);
    setProblem(result);
    if (!result) setCode('');
  };

  return (
    <form onSubmit={submit} className="rounded bg-dark-bgTertiary p-2 flex flex-col gap-1.5">
      <label htmlFor="agent-pairing-code" className="text-[11px] text-text-primary">
        Pair an agent: ask it for a pairing code, then type the code here. Use only a code from an agent you started yourself.
      </label>
      <div className="flex items-center gap-2">
        <input
          id="agent-pairing-code"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          autoComplete="off"
          spellCheck={false}
          maxLength={12}
          className="w-32 h-6 px-2 bg-dark-bg border border-dark-borderLight rounded text-text-primary font-mono text-xs focus:outline-none focus:ring-1 focus:ring-accent-primary"
        />
        <Button type="submit" size="sm" variant="primary" className="font-normal" disabled={busy || !code.trim()}>Pair</Button>
      </div>
      {problem && <p role="alert" className="text-[11px] text-accent-error">{problem}</p>}
    </form>
  );
};

export const AgentControlPanel: React.FC = () => {
  const { enabled, paused, pairings, status, connectedId, setEnabled } = useAgentControlStore();
  const statusText = paused ? 'Disconnected. No agent can connect until you press Connect.' : STATUS[status];

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-start gap-3">
        <Toggle label="Let an AI agent control DEViLBOX" hideLabel value={enabled} onChange={setEnabled} />
        <div>
          <div className="text-[11px] font-medium text-text-primary">Let an AI agent control DEViLBOX</div>
          <div className="text-[11px] text-text-secondary">An agent is a program such as Claude on this computer. While this is on, an agent you have paired can work in the app as if it used your mouse and keyboard. Only programs on this computer can connect, never one from the internet.</div>
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <div className="rounded bg-dark-bgTertiary p-2">
          <div className="text-[11px] font-medium text-text-primary mb-1">A paired agent can</div>
          <ul className="flex flex-col gap-1">{CAN.map((t) => <Line key={t} allowed text={t} />)}</ul>
          <div className="mt-1.5 text-[10px] text-text-secondary">It can change or clear your song. Undo works, and a saved copy is the safe side.</div>
        </div>
        <div className="rounded bg-dark-bgTertiary p-2">
          <div className="text-[11px] font-medium text-text-primary mb-1">Always blocked</div>
          <ul className="flex flex-col gap-1">{NEVER.map((t) => <Line key={t} allowed={false} text={t} />)}</ul>
        </div>
      </div>

      {enabled && pairings.length > 0 && statusText && (
        <div className="rounded bg-dark-bgTertiary p-2 flex items-center gap-2">
          <span role="status" className="flex-1 text-[11px] text-text-secondary">{statusText}</span>
          {status !== 'connected' && status !== 'connecting' && (
            <Button size="sm" variant="default" className="font-normal" onClick={connectAgent}>{status === 'no-helper' ? 'Check Again' : 'Connect'}</Button>
          )}
        </div>
      )}

      {enabled && <PairForm />}

      <div>
        <div className="flex items-center gap-2 mb-1">
          <span className="text-[11px] font-medium text-text-primary">Paired agents</span>
          <span className="text-[10px] text-text-secondary">Remembered until you remove them.</span>
        </div>
        <div className="rounded border border-dark-border bg-dark-bg">
          {pairings.map((p) => (
            <div key={p.id} className="px-2 py-1 flex items-center gap-2 border-b border-dark-border last:border-b-0">
              <Bot size={13} className="shrink-0 text-text-secondary" aria-hidden />
              <div className="min-w-0 flex-1">
                <div className="text-[11px] text-text-primary truncate">{p.name}</div>
                <div className="text-[10px] text-text-secondary">Paired {day(p.pairedAt)}. {connectedId === p.id ? 'Connected now' : `Last used ${day(p.lastUsedAt)}`}</div>
              </div>
              <Button size="sm" variant="danger" className="font-normal" aria-label={`Remove ${p.name}`} onClick={() => removePairing(p.id)}>Remove</Button>
            </div>
          ))}
          {pairings.length === 0 && (
            <div className="p-2 text-[11px] text-text-secondary">
              {enabled ? 'No agent is paired.' : 'Agent control is off. No agent can connect or ask to pair.'}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
