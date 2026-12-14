/**
 * FormatDocsHelp - Help button (main tracker toolbar and instrument editor) + modal with the bundled user manuals of the loaded format.
 * Renders nothing when the format has no docs (public/data/format-docs/index.json).
 */
import React, { useEffect, useState } from 'react';
import { BookOpen } from 'lucide-react';
import { Button } from '@components/ui/Button';
import { Modal } from '@components/ui/Modal';
import { ModalHeader } from '@components/ui/ModalHeader';
import { useSongCapabilities } from '@hooks/useSongCapabilities';
import { useFormatDocsStore, formatDocsOf } from '@stores/useFormatDocsStore';
import { formatDisplayName } from '@/lib/formats/EditableFormatRegistry';

const LANGUAGE_NAME = { en: 'English', de: 'German' } as const;

export const FormatDocsHelp: React.FC = () => {
  const { nativeFormatId, formatId, formatName } = useSongCapabilities();
  const index = useFormatDocsStore((s) => s.index);
  const texts = useFormatDocsStore((s) => s.texts);
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);

  useEffect(() => { void useFormatDocsStore.getState().loadIndex(); }, []);

  // Docs are keyed by registry id (tools/bundle-format-docs.ts); a native format without a `ui` block still has its own id.
  const docs = formatDocsOf(index, nativeFormatId);
  const file = docs?.find((d) => d.file === picked)?.file ?? docs?.[0]?.file;
  useEffect(() => {
    if (open && file) void useFormatDocsStore.getState().loadText(file);
  }, [open, file]);

  if (!docs || docs.length === 0) return null;

  return (
    <>
      <Button variant="ghost" size="sm" onClick={() => setOpen(true)} title="Help" aria-label="Help"
        className="h-6 px-2 py-0 flex items-center gap-1 text-[10px] font-mono text-text-secondary hover:text-text-primary">
        <BookOpen size={14} />
        Help
      </Button>
      <Modal isOpen={open} onClose={() => setOpen(false)} size="2xl" className="flex flex-col max-h-[85vh]">
        <ModalHeader title={`${formatName ?? (nativeFormatId ? formatDisplayName(nativeFormatId) : formatId)} manual`} icon={<BookOpen size={16} />} onClose={() => setOpen(false)} />
        <div className="flex flex-1 min-h-0 bg-dark-bg">
          <ul className="w-56 flex-shrink-0 overflow-y-auto border-r border-dark-border bg-dark-bgSecondary" data-testid="format-docs-list">
            {docs.map((d) => (
              <li key={d.file}>
                <button
                  type="button"
                  data-ft-free-height
                  onClick={() => setPicked(d.file)}
                  className={`w-full text-left whitespace-normal px-2 py-1.5 border-b border-dark-border hover:bg-dark-bgHover ${d.file === file ? 'bg-dark-bgActive text-text-primary' : 'text-text-secondary'}`}
                >
                  <span className="block text-[10px] font-mono break-words">{d.title}</span>
                  <span className="block text-[9px] font-mono text-text-muted">{LANGUAGE_NAME[d.language]} / {d.source === 'hdf' ? 'Amiga disk' : d.source === 'derived' ? (d.partial ? 'Partial: derived from player code; some parts unconfirmed' : 'derived from player code') : 'web'}</span>
                </button>
              </li>
            ))}
          </ul>
          <pre data-testid="format-docs-text" className="flex-1 min-w-0 overflow-auto p-3 text-[10px] font-mono text-text-primary whitespace-pre-wrap">
            {file ? texts[file] ?? 'Loading...' : ''}
          </pre>
        </div>
      </Modal>
    </>
  );
};
