/** GTKeyHelp: shortcut sheet generated from gtKeyTable (opened with "?" or the Keys button). */
import { openTutorial } from '@/engine/tour/tutorials';
import React from 'react';
import { Modal } from '@components/ui/Modal';
import { ModalHeader } from '@components/ui/ModalHeader';
import { ModalFooter } from '@components/ui/ModalFooter';
import { Button } from '@components/ui/Button';
import { useGTUltraStore } from '../../stores/useGTUltraStore';
import { gtKeyGroups } from './gtKeyTable';
import { useEffectiveKeyScheme } from '@hooks/useEffectiveKeyScheme';

export const GTKeyHelp: React.FC = () => {
  const open = useGTUltraStore((s) => s.keyHelpOpen);
  const setOpen = useGTUltraStore((s) => s.setKeyHelpOpen);
  const close = () => setOpen(false);
  // Original GoatTracker keys or the global scheme, as the editor acts on them
  const groups = gtKeyGroups(useEffectiveKeyScheme());
  return (
    <Modal isOpen={open} onClose={close} size="lg">
      <ModalHeader title="GoatTracker keys" onClose={close} />
      <div className="p-3 grid grid-cols-2 gap-x-6 gap-y-3 text-[10px] font-mono text-text-primary max-h-[70vh] overflow-auto">
        {groups.map((g) => (
          <section key={g.title}>
            <h3 className="text-text-muted mb-1">{g.title}</h3>
            {g.bindings.map((b) => (
              <div key={b.keys} className="flex gap-2 py-0.5">
                <span className="text-accent-primary w-40 shrink-0">{b.keys}</span>
                <span>{b.action}</span>
              </div>
            ))}
          </section>
        ))}
      </div>
      <ModalFooter>
        <Button size="sm" onClick={() => { close(); openTutorial('gt-ultra', 'pattern'); }}>Open Tutorial for the Pattern Editor</Button>
      </ModalFooter>
    </Modal>
  );
};
