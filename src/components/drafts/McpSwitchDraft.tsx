/**
 * Draft GF-9: the switch that lets an AI agent control the app. Desktop app, and the hosted page
 * through a local helper. Off by default, pair once and remembered until removed, scripts and
 * file access always blocked on the hosted page.
 * A mock: nothing connects. Switch it on and press "Show a pairing request" to walk through it.
 */
import React, { useState } from 'react';
import { Bot, Check, X as XIcon } from 'lucide-react';
import { Button } from '@components/ui/Button';
import { Modal } from '@components/ui/Modal';
import { ModalHeader } from '@components/ui/ModalHeader';
import { ModalFooter } from '@components/ui/ModalFooter';
import { TabStrip } from '@components/ui/TabStrip';
import { Toggle } from '@components/controls/Toggle';
import { DraftNotes, DraftSection, SolidBadge } from './draftParts';

type Place = 'desktop' | 'hosted';
interface Paired { id: number; name: string; paired: string; lastSeen: string }

const CAN = [
  'Read the open song: patterns, instruments, mixer and settings',
  'Change the open song: write notes, change instruments and effects, move mixer controls',
  'Start and stop playback and play notes, so it can make sound on your speakers',
  'Load songs and samples from the libraries inside the app',
];
const NEVER_HOSTED = [
  'Run scripts or its own code in the page',
  'Read, write or delete files on your computer',
];

const Line: React.FC<{ allowed: boolean; children: React.ReactNode }> = ({ allowed, children }) => (
  <li className="flex items-start gap-1.5 text-[11px] text-text-primary">
    {allowed ? <Check size={12} className="mt-0.5 shrink-0 text-accent-warning" aria-label="Allowed" /> : <XIcon size={12} className="mt-0.5 shrink-0 text-accent-success" aria-label="Blocked" />}
    <span>{children}</span>
  </li>
);

const params = new URLSearchParams(window.location.search);

const McpSwitchDraft: React.FC = () => {
  const [place, setPlace] = useState<Place>(params.get('variant') === 'b' ? 'desktop' : 'hosted');
  const [enabled, setEnabled] = useState(params.has('on'));
  const [helperFound, setHelperFound] = useState(params.has('on'));
  const [scripts, setScripts] = useState(false);
  const [files, setFiles] = useState(false);
  const [paired, setPaired] = useState<Paired[]>(params.has('on') ? [{ id: 1, name: 'Claude Code on this computer', paired: '12 December 2026', lastSeen: 'Connected now' }] : []);
  const [request, setRequest] = useState(params.has('pair'));
  const [connectedId, setConnectedId] = useState<number | null>(params.has('on') ? 1 : null);
  const connected = enabled ? paired.find((p) => p.id === connectedId) : undefined;
  const ready = enabled && (place === 'desktop' || helperFound);

  const allow = () => {
    const id = (paired.at(-1)?.id ?? 0) + 1;
    setPaired([...paired, { id, name: id === 1 ? 'Claude Code on this computer' : `Agent ${id} on this computer`, paired: 'Today', lastSeen: 'Connected now' }]);
    setConnectedId(id);
    setRequest(false);
  };
  const remove = (id: number) => { setPaired(paired.filter((p) => p.id !== id)); if (connectedId === id) setConnectedId(null); };

  const sign = (kind: 'bar' | 'banner') => (
    <div className="w-[560px] rounded border border-dark-border overflow-hidden">
      <div className="h-8 px-2 flex items-center gap-2 bg-dark-bgSecondary border-b border-dark-border">
        <span className="text-[11px] font-medium text-text-primary">DEViLBOX</span>
        <span className="text-[11px] text-text-secondary">Tracker</span>
        <span className="text-[11px] text-text-secondary">DJ</span>
        {kind === 'bar' && connected && (
          <span className="ml-auto h-6 pl-1.5 pr-0.5 flex items-center gap-1.5 rounded-sm bg-accent-warning text-text-inverse text-[11px]">
            <Bot size={13} aria-hidden /> Agent in control: {connected.name}
            <Button size="sm" variant="default" className="!h-5 font-normal" onClick={() => setConnectedId(null)}>Disconnect</Button>
          </span>
        )}
      </div>
      {kind === 'banner' && connected && (
        <div className="h-7 px-2 flex items-center gap-2 bg-accent-warning text-text-inverse text-[11px]">
          <Bot size={13} aria-hidden /> An AI agent is controlling DEViLBOX: {connected.name}
          <Button size="sm" variant="default" className="ml-auto !h-5 font-normal" onClick={() => setConnectedId(null)}>Disconnect</Button>
        </div>
      )}
      <div className="h-14 px-2 flex items-center bg-dark-bg text-[11px] text-text-muted">{connected ? 'The rest of the app, as usual' : 'No agent connected: nothing is shown'}</div>
    </div>
  );

  return (
    <>
      <div className="flex items-center gap-2">
        <span className="text-[11px] text-text-secondary">Show the settings as seen in</span>
        <TabStrip tabs={[{ id: 'hosted', label: 'Hosted page (devilbox.uprough.net)' }, { id: 'desktop', label: 'Desktop app' }]} active={place} onChange={setPlace} ariaLabel="Where the app runs" className="w-[420px]" />
      </div>

      <div className="flex gap-3 items-start flex-wrap">
        <DraftSection title="Settings: AI agent control" tradeOff="One section in Settings. Off until you switch it on.">
          <div className="w-[520px] flex flex-col gap-3">
            <div className="flex items-start gap-3">
              <Toggle label="Let an AI agent control DEViLBOX" hideLabel value={enabled} onChange={(v) => { setEnabled(v); if (!v) setConnectedId(null); }} />
              <div>
                <div className="text-[11px] font-medium text-text-primary">Let an AI agent control DEViLBOX</div>
                <div className="text-[11px] text-text-secondary">An agent is a program such as Claude on this computer. While this is on, an agent you have paired can work in the app as if it used your mouse and keyboard. Only programs on this computer can connect, never one from the internet.</div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="rounded bg-dark-bgTertiary p-2">
                <div className="text-[11px] font-medium text-text-primary mb-1">A paired agent can</div>
                <ul className="flex flex-col gap-1">{CAN.map((t) => <Line key={t} allowed>{t}</Line>)}</ul>
                <div className="mt-1.5 text-[10px] text-text-secondary">It can change or clear your song. Undo works, and a saved copy is the safe side.</div>
              </div>
              <div className="rounded bg-dark-bgTertiary p-2">
                <div className="text-[11px] font-medium text-text-primary mb-1">{place === 'hosted' ? 'Always blocked on the hosted page' : 'Off unless you allow it (desktop app only)'}</div>
                {place === 'hosted' ? (
                  <>
                    <ul className="flex flex-col gap-1">{NEVER_HOSTED.map((t) => <Line key={t} allowed={false}>{t}</Line>)}</ul>
                    <div className="mt-1.5 text-[10px] text-text-secondary">There is no switch for these here. They exist only in the desktop app.</div>
                  </>
                ) : (
                  <div className="flex flex-col gap-2">
                    <div className="flex items-center gap-2 text-[11px] text-text-primary"><Toggle label="Run scripts" hideLabel size="sm" value={scripts} onChange={setScripts} />Run scripts inside the app</div>
                    <div className="flex items-center gap-2 text-[11px] text-text-primary"><Toggle label="File access" hideLabel size="sm" value={files} onChange={setFiles} />Open and save files on this computer</div>
                    <div className="text-[10px] text-text-secondary">With these on, an agent can do what any program on your computer can do. Leave them off if you are not sure.</div>
                  </div>
                )}
              </div>
            </div>

            {place === 'hosted' && enabled && (
              <div className="rounded bg-dark-bgTertiary p-2 flex items-center gap-2">
                <SolidBadge tone={helperFound ? 'success' : 'warning'}>{helperFound ? 'Helper running' : 'Helper not found'}</SolidBadge>
                <span className="flex-1 text-[11px] text-text-secondary">{helperFound ? 'The DEViLBOX helper on this computer passes the agent\'s commands to this page.' : 'The hosted page needs the small DEViLBOX helper program running on this computer. Install it, start it, then check again.'}</span>
                {!helperFound && <Button size="sm" variant="default" className="font-normal">Get the helper</Button>}
                <Button size="sm" variant="default" className="font-normal" onClick={() => setHelperFound((h) => !h)}>{helperFound ? 'Draft: lose helper' : 'Check again'}</Button>
              </div>
            )}

            <div>
              <div className="flex items-center gap-2 mb-1">
                <span className="text-[11px] font-medium text-text-primary">Paired agents</span>
                <span className="text-[10px] text-text-secondary">Remembered until you remove them.</span>
                <Button size="sm" variant="default" className="ml-auto font-normal" disabled={!ready} onClick={() => setRequest(true)}>Draft: show a pairing request</Button>
              </div>
              <div className="rounded border border-dark-border bg-dark-bg">
                {paired.map((p) => (
                  <div key={p.id} className="h-9 px-2 flex items-center gap-2 border-b border-dark-border last:border-b-0">
                    <Bot size={13} className="text-text-secondary" aria-hidden />
                    <div className="min-w-0 flex-1">
                      <div className="text-[11px] text-text-primary truncate">{p.name}</div>
                      <div className="text-[10px] text-text-secondary">Paired {p.paired}. {connected?.id === p.id ? 'Connected now' : 'Not connected'}</div>
                    </div>
                    {connected?.id === p.id && <SolidBadge tone="warning">In control</SolidBadge>}
                    <Button size="sm" variant="danger" className="font-normal" onClick={() => remove(p.id)}>Remove</Button>
                  </div>
                ))}
                {paired.length === 0 && (
                  <div className="p-2 text-[11px] text-text-secondary">
                    {enabled ? 'No agent is paired. Start your agent and ask it to connect to DEViLBOX; a request then appears here for you to allow.' : 'Agent control is off. No agent can connect or ask to pair.'}
                  </div>
                )}
              </div>
            </div>
          </div>
        </DraftSection>

        <div className="flex flex-col gap-3">
          <DraftSection title="A. Sign in the top bar while an agent is connected" recommended tradeOff="Always in view, costs no height. It cannot be closed, only Disconnect ends it.">
            {sign('bar')}
          </DraftSection>
          <DraftSection title="B. Sign as a band under the top bar" tradeOff="Harder to miss. Takes a row of height for as long as the agent is connected.">
            {sign('banner')}
          </DraftSection>
        </div>
      </div>

      <Modal isOpen={request} onClose={() => setRequest(false)} size="md">
        <ModalHeader title="An AI agent asks to control DEViLBOX" onClose={() => setRequest(false)} />
        <div className="p-4 flex flex-col gap-3 text-[11px] text-text-primary">
          <div><span className="font-medium">Claude Code</span>, a program on this computer, asks to control this DEViLBOX {place === 'hosted' ? 'page' : 'window'}.</div>
          <div className="rounded bg-dark-bgTertiary p-3 flex items-center gap-4">
            <span className="font-mono text-sm text-text-primary whitespace-nowrap">482 913</span>
            <span className="text-text-secondary">Your agent shows a code too. Allow only if it shows this same code. If you did not start an agent, choose Do not allow.</span>
          </div>
          <ul className="flex flex-col gap-1">
            {CAN.map((t) => <Line key={t} allowed>{t}</Line>)}
            {(place === 'hosted' || !scripts) && <Line allowed={false}>{NEVER_HOSTED[0]}</Line>}
            {(place === 'hosted' || !files) && <Line allowed={false}>{NEVER_HOSTED[1]}</Line>}
          </ul>
          <div className="text-text-secondary">It is remembered and connects without asking next time, until you remove it in Settings.</div>
        </div>
        <ModalFooter>
          <Button variant="ghost" className="font-normal" onClick={() => setRequest(false)}>Do not allow</Button>
          <Button variant="primary" className="font-normal" onClick={allow}>Allow and remember</Button>
        </ModalFooter>
      </Modal>

      <DraftNotes
        exists={[
          'The agent bridge exists for development: a relay on this computer on port 4003, used by the dev stack.',
          'The relay refuses the hosted page unless a developer sets an environment variable and a browser storage key by hand. There is no setting, no pairing, no list and no sign in the app.',
          'The blocks drawn here (no scripts, no file access on the hosted page) do not exist yet. Not checked for this draft: which of today\'s agent tools fall under them.',
        ]}
        questions={[
          'A or B for the sign?',
          'Desktop app: scripts and file access as two switches that start off (as drawn), or always allowed there?',
          'Pairing by comparing a code (as drawn), or is a plain Allow enough?',
          'Should a paired agent connect without asking every time (as drawn, your decision), with only the sign to tell you?',
          'More than one agent connected at once, or one at a time (as drawn)?',
          'Does switching the main switch off also forget the paired agents, or only disconnect them (as drawn)?',
        ]}
      />
    </>
  );
};

export default McpSwitchDraft;
