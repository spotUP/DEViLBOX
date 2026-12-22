/**
 * AI Chat Store — shared state for the in-app AI assistant panel.
 * Persisted under a versioned key: the panel's expanded/collapsed flag
 * (isOpen), the chosen provider and the model chosen for each provider. The
 * conversation and the model lists fetched for a vendor key are not.
 */

import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import { persist } from 'zustand/middleware';

// --- Provider + Model definitions ---

export type AIProvider = 'free' | 'anthropic' | 'openai' | 'claude' | 'copilot' | 'pi' | 'opencode';

export interface AIModelDef {
  id: string;
  label: string;
  description: string;
  provider: AIProvider;
}

export const AI_PROVIDERS: { id: AIProvider; label: string }[] = [
  { id: 'free',    label: 'Free' },
  { id: 'anthropic', label: 'Claude (Your Anthropic Key)' },
  { id: 'openai',    label: 'OpenAI (Your Key)' },
  { id: 'claude',  label: 'Claude' },
  { id: 'copilot', label: 'Copilot' },
  { id: 'pi',       label: 'Pi' },
  { id: 'opencode', label: 'OpenCode' },
];

export const AI_MODELS: AIModelDef[] = [
  // Free models via OpenRouter (server picks the model)
  { id: 'auto', label: 'Automatic', description: 'Fastest free model', provider: 'free' },
  // Your own vendor key (the server picks the model the key can use)
  { id: 'auto', label: 'Automatic', description: 'Best model for your key', provider: 'anthropic' },
  { id: 'auto', label: 'Automatic', description: 'Best model for your key', provider: 'openai' },
  // Claude models
  { id: 'haiku',  label: 'Haiku',  description: 'Fast & cheap',   provider: 'claude' },
  { id: 'sonnet', label: 'Sonnet', description: 'Balanced',       provider: 'claude' },
  { id: 'opus',   label: 'Opus',   description: 'Most capable',   provider: 'claude' },
  // Copilot models (Haiku first = default)
  { id: 'claude-haiku-4.5',  label: 'Haiku',  description: 'Fast via Copilot',    provider: 'copilot' },
  { id: 'claude-sonnet-4.6', label: 'Sonnet', description: 'Claude via Copilot',  provider: 'copilot' },
  { id: 'claude-opus-4.6',   label: 'Opus',   description: 'Premium via Copilot', provider: 'copilot' },
  { id: 'gpt-4.1',           label: 'GPT-4.1',    description: 'OpenAI via Copilot',  provider: 'copilot' },
  // Pi models (provider/id as accepted by `pi --model`; Haiku first = default)
  { id: 'anthropic/claude-haiku-4-5',  label: 'Haiku',  description: 'Fast via Pi',       provider: 'pi' },
  { id: 'anthropic/claude-sonnet-4-6', label: 'Sonnet', description: 'Balanced via Pi',   provider: 'pi' },
  { id: 'anthropic/claude-opus-4-8',   label: 'Opus',   description: 'Most capable via Pi', provider: 'pi' },
  // OpenCode models (provider/id as listed by `opencode models`; free model first = default)
  { id: 'opencode/big-pickle',         label: 'Big Pickle', description: 'Free via OpenCode',     provider: 'opencode' },
  { id: 'opencode/claude-haiku-4-5',   label: 'Haiku',      description: 'Fast via OpenCode',     provider: 'opencode' },
  { id: 'opencode/claude-sonnet-4-6',  label: 'Sonnet',     description: 'Balanced via OpenCode', provider: 'opencode' },
  { id: 'opencode/gpt-5',              label: 'GPT-5',      description: 'OpenAI via OpenCode',   provider: 'opencode' },
];

export function getModelsForProvider(provider: AIProvider): AIModelDef[] {
  return AI_MODELS.filter((m) => m.provider === provider);
}

export function getDefaultModel(provider: AIProvider): string {
  const models = getModelsForProvider(provider);
  return models[0]?.id || 'haiku';
}

/** The providers whose model list comes from the visitor's own key. */
export type AIVendorProvider = 'anthropic' | 'openai';

export function isVendorProvider(provider: AIProvider): provider is AIVendorProvider {
  return provider === 'anthropic' || provider === 'openai';
}

/** One model a visitor's key can chat with, as the server lists it. */
export interface AIVendorModel {
  id: string;
  label: string;
}

export type AIVendorModelLists = Partial<Record<AIVendorProvider, AIVendorModel[]>>;
export type AIModelChoices = Partial<Record<AIProvider, string>>;

export interface AIModelOption {
  value: string;
  label: string;
}

/**
 * The model picker's options for a provider: its built-in models, then (own
 * key providers) the models the key can use. The chosen model always has an
 * option, so the picker shows it before the key's list has arrived.
 */
export function modelOptionsFor(provider: AIProvider, vendorModels: AIVendorModelLists, chosen: string): AIModelOption[] {
  const options: AIModelOption[] = getModelsForProvider(provider).map((m) => ({ value: m.id, label: `${m.label} (${m.description})` }));
  if (isVendorProvider(provider)) {
    for (const m of vendorModels[provider] ?? []) {
      if (!options.some((o) => o.value === m.id)) options.push({ value: m.id, label: m.label });
    }
  }
  if (chosen && !options.some((o) => o.value === chosen)) options.push({ value: chosen, label: chosen });
  return options;
}

function isProvider(value: unknown): value is AIProvider {
  return typeof value === 'string' && AI_PROVIDERS.some((p) => p.id === value);
}

/** The persisted part of the store, read back from any stored shape. */
export function readPersistedAIPanel(persisted: unknown): { isOpen: boolean; provider: AIProvider; modelByProvider: AIModelChoices } {
  const state = (persisted ?? {}) as { isOpen?: unknown; provider?: unknown; modelByProvider?: unknown };
  const modelByProvider: AIModelChoices = {};
  if (state.modelByProvider && typeof state.modelByProvider === 'object') {
    for (const [provider, model] of Object.entries(state.modelByProvider as Record<string, unknown>)) {
      if (isProvider(provider) && typeof model === 'string' && model) modelByProvider[provider] = model;
    }
  }
  return {
    isOpen: state.isOpen === true,
    provider: isProvider(state.provider) ? state.provider : 'free',
    modelByProvider,
  };
}

// --- Messages ---

export interface AIToolCall {
  tool: string;
  input: Record<string, unknown>;
  /** Absent while the tool runs; an empty string is a finished call that returned nothing. */
  result?: string;
  /** true when the tool reported an error (the model sees it and usually corrects the call). */
  failed?: boolean;
}

export interface AIMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  toolCalls: AIToolCall[];
  timestamp: number;
  isStreaming?: boolean;
}

export type AIPanelTab = 'chat' | 'agent';

interface AIState {
  /** true = panel expanded; false (default) = collapsed to its header. */
  isOpen: boolean;
  /** The part of the panel on show; not persisted. */
  panelTab: AIPanelTab;
  messages: AIMessage[];
  isStreaming: boolean;
  conversationId: string | null;
  error: string | null;
  provider: AIProvider;
  /** The model chosen for the current provider ('auto' = the server picks). */
  model: string;
  /** The model chosen for each provider, so a choice survives a provider switch and a reload. */
  modelByProvider: AIModelChoices;
  /** Models the visitor's own key can use, per vendor; fetched, not persisted. */
  vendorModels: AIVendorModelLists;
  /** Model that answered the current chat (from the `model` SSE event); not persisted. */
  activeModel: string | null;
}

interface AIActions {
  toggle: () => void;
  open: () => void;
  close: () => void;
  setPanelTab: (tab: AIPanelTab) => void;
  /** The header sign's click: expand the panel on Agent Control. */
  openAgentControl: () => void;
  setStreaming: (streaming: boolean) => void;
  setConversationId: (id: string) => void;
  setError: (error: string | null) => void;
  addUserMessage: (content: string) => string;
  addAssistantMessage: () => string;
  appendAssistantText: (messageId: string, text: string) => void;
  addToolCall: (messageId: string, toolCall: AIToolCall) => void;
  addToolResult: (messageId: string, tool: string, result: string, failed?: boolean) => void;
  finalizeAssistantMessage: (messageId: string) => void;
  setProvider: (provider: AIProvider) => void;
  setModel: (model: string) => void;
  setActiveModel: (model: string | null) => void;
  setVendorModels: (provider: AIVendorProvider, models: AIVendorModel[]) => void;
  clearHistory: () => void;
}

export const useAIStore = create<AIState & AIActions>()(
  persist(
  immer((set) => ({
    isOpen: false,
    panelTab: 'chat' as AIPanelTab,
    messages: [],
    isStreaming: false,
    conversationId: null,
    error: null,
    provider: 'free' as AIProvider,
    model: 'auto',
    modelByProvider: {},
    vendorModels: {},
    activeModel: null,

    toggle: () => set((s) => { s.isOpen = !s.isOpen; }),
    open: () => set((s) => { s.isOpen = true; }),
    close: () => set((s) => { s.isOpen = false; }),
    setPanelTab: (tab) => set((s) => { s.panelTab = tab; }),
    openAgentControl: () => set((s) => { s.isOpen = true; s.panelTab = 'agent'; }),

    setStreaming: (streaming) => set((s) => { s.isStreaming = streaming; }),
    setConversationId: (id) => set((s) => { s.conversationId = id; }),
    setError: (error) => set((s) => { s.error = error; }),
    setModel: (model) => set((s) => {
      s.model = model;
      s.modelByProvider[s.provider] = model;
    }),
    setVendorModels: (provider, models) => set((s) => { s.vendorModels[provider] = models; }),
    setActiveModel: (model) => set((s) => { s.activeModel = model; }),

    setProvider: (provider) => set((s) => {
      s.provider = provider;
      // The model last chosen for this provider, else its default
      s.model = s.modelByProvider[provider] ?? getDefaultModel(provider);
      s.activeModel = null;
      // Clear conversation when switching providers
      s.conversationId = null;
    }),

    addUserMessage: (content) => {
      const id = crypto.randomUUID();
      set((s) => {
        s.messages.push({
          id,
          role: 'user',
          content,
          toolCalls: [],
          timestamp: Date.now(),
        });
        s.error = null;
      });
      return id;
    },

    addAssistantMessage: () => {
      const id = crypto.randomUUID();
      set((s) => {
        s.messages.push({
          id,
          role: 'assistant',
          content: '',
          toolCalls: [],
          timestamp: Date.now(),
          isStreaming: true,
        });
      });
      return id;
    },

    appendAssistantText: (messageId, text) =>
      set((s) => {
        const msg = s.messages.find((m) => m.id === messageId);
        if (msg) msg.content += text;
      }),

    addToolCall: (messageId, toolCall) =>
      set((s) => {
        const msg = s.messages.find((m) => m.id === messageId);
        if (msg) msg.toolCalls.push(toolCall);
      }),

    addToolResult: (messageId, tool, result, failed) =>
      set((s) => {
        const msg = s.messages.find((m) => m.id === messageId);
        if (!msg) return;
        // Calls of one tool finish in the order they started.
        const tc = msg.toolCalls.find((t) => t.tool === tool && t.result === undefined);
        if (tc) {
          tc.result = result ?? '';
          if (failed) tc.failed = true;
        }
      }),

    finalizeAssistantMessage: (messageId) =>
      set((s) => {
        const msg = s.messages.find((m) => m.id === messageId);
        if (msg) msg.isStreaming = false;
      }),

    clearHistory: () =>
      set((s) => {
        s.messages = [];
        s.conversationId = null;
        s.error = null;
      }),
  })),
  {
    name: 'devilbox-ai-panel',
    // Version 2 adds provider and modelByProvider; version 1 held isOpen only.
    version: 2,
    partialize: (state) => ({ isOpen: state.isOpen, provider: state.provider, modelByProvider: state.modelByProvider }),
    migrate: (persistedState) => readPersistedAIPanel(persistedState),
    merge: (persistedState, current) => {
      const saved = readPersistedAIPanel(persistedState);
      return { ...current, ...saved, model: saved.modelByProvider[saved.provider] ?? getDefaultModel(saved.provider) };
    },
  },
  ),
);
