import { create } from 'zustand';
import type { FormatDocEntry } from '@/lib/formatDocs/convert';

/** Bundled user manuals (tools/bundle-format-docs.ts): the index loads once, each doc text on first view. */
const BASE = `${import.meta.env.BASE_URL}data/format-docs/`;

interface FormatDocsState {
  index: Record<string, FormatDocEntry[]> | null;
  texts: Record<string, string>;
  loadIndex: () => Promise<void>;
  loadText: (file: string) => Promise<void>;
}

let indexRequested = false;
const textsRequested = new Set<string>();

export const useFormatDocsStore = create<FormatDocsState>((set) => ({
  index: null,
  texts: {},
  loadIndex: async () => {
    if (indexRequested) return;
    indexRequested = true;
    try {
      const r = await fetch(`${BASE}index.json`);
      set({ index: r.ok ? await r.json() : {} });
    } catch {
      set({ index: {} });
    }
  },
  loadText: async (file) => {
    if (textsRequested.has(file)) return;
    textsRequested.add(file);
    let text: string;
    try {
      const r = await fetch(BASE + file.split('/').map(encodeURIComponent).join('/'));
      text = r.ok ? await r.text() : `Could not load this document (${r.status}).`;
    } catch {
      text = 'Could not load this document.';
    }
    set((s) => ({ texts: { ...s.texts, [file]: text } }));
  },
}));
