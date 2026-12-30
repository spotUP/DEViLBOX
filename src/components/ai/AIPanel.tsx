/**
 * AIPanel — the in-app AI assistant, docked as a column at the right edge of
 * AppLayout (the same place and style as the tracker's instrument list).
 * Its header is always visible; the body is shown only while the panel is
 * expanded. One flag drives it: useAIStore.isOpen (persisted), which the
 * header, the Ctrl+L command and the toolbar menu all toggle.
 */

import { useEffect, useRef, useCallback, useState, useMemo } from 'react';
import { useAIStore, AI_PROVIDERS, modelOptionsFor, isVendorProvider, type AIProvider, type AIPanelTab } from '@stores/useAIStore';
import { CustomSelect } from '@components/common/CustomSelect';
import { useTrackerStore } from '@stores/useTrackerStore';
import { useTransportStore } from '@stores/useTransportStore';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { sendMessage, stopStreaming, checkAIStatus, refreshVendorModels, type AIStatus } from '@/services/aiChatService';
import { Button } from '@components/ui/Button';
import { AIKeysPanel } from './AIKeysPanel';
import { AgentControlPanel } from './AgentControlPanel';
import { AgentControlSign } from '@components/layout/AgentControlSign';
import { TabStrip } from '@components/ui/TabStrip';
import { AISetupWizard } from './AISetupWizard';
import { useAIKeysStore } from '@stores/useAIKeysStore';
import { useAIWizardStore } from '@stores/useAIWizardStore';
import { AIMessage } from './AIMessage';
import { AIInput } from './AIInput';
import { useResponsiveSafe } from '@/contexts/ResponsiveContext';
import { CollapsedPanelStrip } from '@components/ui/CollapsedPanelStrip';
import { ChevronDown, ChevronRight, Copy } from 'lucide-react';
import { copyAIChatLog } from '@/utils/aiChatLog';
import { notify } from '@stores/useNotificationStore';

const PANEL_TABS: ReadonlyArray<{ id: AIPanelTab; label: string }> = [
  { id: 'chat', label: 'Chat' },
  { id: 'agent', label: 'Agent Control' },
];

export const AIPanel: React.FC = () => {
  const panelTab = useAIStore((s) => s.panelTab);
  const setPanelTab = useAIStore((s) => s.setPanelTab);
  const isOpen = useAIStore((s) => s.isOpen);
  const messages = useAIStore((s) => s.messages);
  const isStreaming = useAIStore((s) => s.isStreaming);
  const error = useAIStore((s) => s.error);
  const toggle = useAIStore((s) => s.toggle);
  const clearHistory = useAIStore((s) => s.clearHistory);
  const provider = useAIStore((s) => s.provider);
  const activeModel = useAIStore((s) => s.activeModel);
  const model = useAIStore((s) => s.model);
  const setProvider = useAIStore((s) => s.setProvider);
  const setModel = useAIStore((s) => s.setModel);

  const { isPhone } = useResponsiveSafe();
  const anyKeySaved = useAIKeysStore((s) => Object.values(s.keys).some(Boolean));
  /** The phone's fold of the key fields: as the visitor left it, else open only while no key is saved. */
  const [keysOpen, setKeysOpen] = useState<boolean | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const [authStatus, setAuthStatus] = useState<AIStatus | null>(null);

  // Context badge
  const bpm = useTransportStore((s) => s.bpm);
  const currentPatternIndex = useTrackerStore((s) => s.currentPatternIndex);
  const numChannels = useTrackerStore((s) => s.patterns[s.currentPatternIndex]?.channels?.length ?? 0);
  const numInstruments = useInstrumentStore((s) => s.instruments?.length ?? 0);
  const contextBadge = useMemo(() => {
    const parts: string[] = [];
    if (bpm) parts.push(`${bpm}bpm`);
    if (numChannels) parts.push(`${numChannels}ch`);
    if (numInstruments) parts.push(`${numInstruments} inst`);
    parts.push(`pat ${currentPatternIndex}`);
    return parts.join(', ');
  }, [bpm, numChannels, numInstruments, currentPatternIndex]);

  // Check auth on open
  useEffect(() => {
    if (isOpen && !authStatus) {
      checkAIStatus().then(setAuthStatus);
    }
  }, [isOpen, authStatus]);

  // First time the panel is expanded with no key and no working Free fallback: offer the setup wizard once.
  const hasKey = useAIKeysStore((s) => Object.keys(s.keys).length > 0);
  const wizardSettled = useAIWizardStore((s) => s.settled);
  const openWizard = useAIWizardStore((s) => s.open);
  useEffect(() => {
    if (isOpen && authStatus?.free?.available === false && !hasKey && !wizardSettled) openWizard();
  }, [isOpen, authStatus, hasKey, wizardSettled, openWizard]);

  // A visitor's own key decides which models exist: read the list when the
  // provider or its key changes, so the Model picker offers what the key can use.
  const vendorModels = useAIStore((s) => s.vendorModels);
  const vendorKey = useAIKeysStore((s) => (isVendorProvider(provider) ? s.keys[provider] : undefined));
  useEffect(() => {
    if (isOpen && isVendorProvider(provider)) void refreshVendorModels(provider);
  }, [isOpen, provider, vendorKey]);

  // Opening (header click, Ctrl+L, toolbar menu) puts the cursor in the prompt.
  // Not on first mount: a panel restored as expanded must not steal focus.
  const wasOpen = useRef(isOpen);
  useEffect(() => {
    if (isOpen && !wasOpen.current) rootRef.current?.querySelector('textarea')?.focus();
    wasOpen.current = isOpen;
  }, [isOpen]);

  // Auto-scroll to bottom
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const handleSend = useCallback((text: string) => {
    sendMessage(text);
  }, []);

  // Reads the store at click time, so the log holds the turn that is still running too.
  const handleCopyLog = async () => {
    const copied = await copyAIChatLog(useAIStore.getState());
    if (copied) notify.success('AI chat log copied');
    else notify.error('Could not copy the AI chat log');
  };

  const handleStop = useCallback(() => {
    stopStreaming();
  }, []);

  // Stop propagation of keyboard events so tracker shortcuts don't fire
  const stopPropagation = useCallback((e: React.KeyboardEvent) => {
    e.stopPropagation();
  }, []);

  // Collapsed: a narrow strip whose header stays visible. On a phone a
  // collapsed strip would cost width, so only the expanded overlay shows.
  if (!isOpen && isPhone) return <AISetupWizard />;

  // Collapsed: the same strip as the synth editor's instrument list.
  if (!isOpen) {
    return (
      <div data-testid="ai-panel" className="w-8 shrink-0 bg-dark-bgSecondary border-l border-dark-border">
        <AISetupWizard />
        <CollapsedPanelStrip
          side="right"
          label="AI Assistant"
          data-testid="ai-panel-header"
          aria-expanded={false}
          onClick={toggle}
          title="Show AI Assistant (Ctrl+L)"
        />
      </div>
    );
  }

  const keysShown = !isPhone || (keysOpen ?? !anyKeySaved);

  const frame = isPhone
    ? 'above-bottom-bar phone-touch fixed right-0 top-0 bottom-0 w-[440px] max-w-full z-[45] shadow-xl'
    : 'w-[440px] shrink-0';

  return (
    <div
      ref={rootRef}
      data-testid="ai-panel"
      className={`${frame} flex flex-col bg-dark-bg border-l border-dark-border overflow-hidden`}
      onKeyDown={stopPropagation}
    >
      <AISetupWizard />

      {/* Header, same as the synth editor's instrument list header */}
      <div className="flex items-center justify-between gap-2 px-2 py-1 bg-dark-bgSecondary border-b border-dark-border shrink-0">
        <span className="text-xs font-medium text-text-muted">AI Assistant</span>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            data-testid="ai-copy-log"
            onClick={handleCopyLog}
            disabled={messages.length === 0}
            title="Copy the whole chat log, with tool calls, to the clipboard"
            className="text-[10px]"
          >
            <Copy size={12} />
            Copy Log
          </Button>
          <Button variant="ghost" size="sm" onClick={clearHistory} title="Clear chat history" className="text-[10px]">
            Clear
          </Button>
          <Button
            variant="icon"
            size="icon"
            data-testid="ai-panel-header"
            aria-expanded={true}
            onClick={toggle}
            title="Hide AI Assistant (Ctrl+L)"
          >
            <ChevronRight size={14} />
          </Button>
        </div>
      </div>

      {/* While an agent is connected: who it is, with Disconnect. Above both parts. */}
      <AgentControlSign inPanel />

      <TabStrip tabs={PANEL_TABS} active={panelTab} onChange={setPanelTab} ariaLabel="AI Assistant parts" className="m-2 shrink-0" tabHeight={isPhone ? 44 : undefined} />

      {panelTab === 'agent' ? (
        <div className="flex-1 overflow-y-auto p-3">
          <AgentControlPanel />
        </div>
      ) : (
      <>
      {/* Provider and model pickers: dropdowns, so any number of providers and models fits the panel width */}
      <div className="flex items-center gap-2 px-2 py-1 bg-dark-bgSecondary border-b border-dark-border shrink-0">
        <label className="flex items-center gap-1 flex-1 min-w-0 text-[10px] text-text-muted">
          Provider
          <CustomSelect
            value={provider}
            onChange={(v) => setProvider(v as AIProvider)}
            options={AI_PROVIDERS.map((p) => ({ value: p.id, label: p.label }))}
            title="AI provider"
            className="flex-1 min-w-0 px-2 py-0.5 text-[10px] bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary"
          />
        </label>
        <label className="flex items-center gap-1 flex-1 min-w-0 text-[10px] text-text-muted">
          Model
          <CustomSelect
            value={model}
            onChange={setModel}
            options={modelOptionsFor(provider, vendorModels, model)}
            title="AI model"
            className="flex-1 min-w-0 px-2 py-0.5 text-[10px] bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary"
          />
        </label>
      </div>

      {(provider === 'free' || activeModel) && (
        <div className="px-3 py-1 bg-dark-bgSecondary border-b border-dark-border text-[10px] text-text-muted">
          {provider === 'free' && <div>Free models via OpenRouter. Answers may be slower.</div>}
          {activeModel && <div data-testid="ai-active-model">Answered by {activeModel}</div>}
        </div>
      )}

      {/* The keys panel has no padding of its own (Settings pads it); pad it here like the rows above */}
      {(provider === 'free' || provider === 'anthropic' || provider === 'openai') && (
        <div data-testid="ai-keys-section" className={`px-3 py-2 border-b border-dark-border ${isPhone ? 'min-h-[60px] overflow-y-auto' : 'shrink-0'}`}>
          {/* A phone: three key fields fill the screen before the chat. Once a key is saved they fold to one row. */}
          {isPhone && (
            <Button variant="ghost" size="sm" data-testid="ai-keys-fold" aria-expanded={keysShown} className="w-full justify-between font-normal"
              onClick={() => setKeysOpen(!keysShown)}>
              API keys
              {keysShown ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            </Button>
          )}
          {keysShown && <AIKeysPanel />}
        </div>
      )}

      {/* Auth error */}
      {authStatus && !authStatus.available && (
        <div className="px-3 py-2 bg-accent-error/10 border-b border-accent-error/20 text-[10px] text-accent-error">
          {authStatus.error}
        </div>
      )}

      {/* Error banner */}
      {error && (
        <div className="px-3 py-2 bg-accent-error/10 border-b border-accent-error/20 text-[10px] text-accent-error">
          {error}
        </div>
      )}

      {/* Messages */}
      <div className={`flex-1 ${isPhone ? 'min-h-[72px] ' : ''}overflow-y-auto px-3 py-2 space-y-1`}>
        {messages.length === 0 && (
          <div className="text-center text-text-muted text-xs mt-8">
            <p>Ask the AI to edit patterns, mix,</p>
            <p>search music archives, and more.</p>
            {/* A phone has no Ctrl key. */}
            {!isPhone && <p className="mt-2 text-text-muted/50">Press Ctrl+L to expand or collapse this panel</p>}
          </div>
        )}
        {messages.map((msg) => (
          <AIMessage key={msg.id} message={msg} />
        ))}
        <div ref={messagesEndRef} />
      </div>

      {/* Context badge */}
      {contextBadge && (
        <div className="px-3 py-1 border-t border-dark-border text-[10px] text-text-muted/60 truncate">
          {contextBadge}
        </div>
      )}

      {/* Input */}
      <AIInput
        onSend={handleSend}
        onStop={handleStop}
        isStreaming={isStreaming}
        disabled={authStatus !== null && !authStatus.available}
      />
      </>
      )}
    </div>
  );
};
