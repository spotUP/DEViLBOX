/**
 * Asks before a plugin from another server is loaded. Opens by itself for a loaded song, but never during
 * playback, outside the tracker view or in a shared session: there the panel's notice stands alone.
 */
import React, { useEffect, useState } from 'react';
import { Modal } from '@components/ui/Modal';
import { ModalHeader } from '@components/ui/ModalHeader';
import { ModalFooter } from '@components/ui/ModalFooter';
import { Button } from '@components/ui/Button';
import { usePluginPermissionStore } from '@stores/usePluginPermissionStore';
import { useTransportStore } from '@stores/useTransportStore';
import { useUIStore } from '@stores/useUIStore';
import { useCollaborationStore } from '@stores/useCollaborationStore';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { pluginAddress } from '@engine/wam/pluginAddress';
import { WAM_SYNTH_PLUGINS, WAM_SYNTH_URLS } from '@constants/wamPlugins';

/** A name out of a song, as one short line without control, direction or line-break characters. */
const plainName = (name: string): string => {
  const text = name.replace(/[\p{C}\p{Z}]+/gu, ' ').trim();
  return text.length > 40 ? `${text.slice(0, 40)}...` : text;
};

function useUsers(href: string | null): string {
  const instruments = useInstrumentStore((s) => s.instruments);
  if (!href) return '';
  const names = instruments
    .filter((i) => {
      if (!i.synthType?.startsWith('WAM')) return false;
      const a = pluginAddress(WAM_SYNTH_URLS[i.synthType] ?? i.wam?.moduleUrl);
      return a.kind !== 'refused' && a.href === href;
    })
    .map((i) => `Instrument ${i.id}, "${plainName(i.name)}"`);
  if (names.length > 3) return `${names.slice(0, 3).join('; ')} and ${names.length - 3} more`;
  if (names.length) return names.join('; ');
  const listed = WAM_SYNTH_PLUGINS.find((p) => p.url === href);
  return listed ? `The ${listed.name} ${listed.type}` : 'A part of this song';
}

/** On a touch screen the two answers are finger sized and stand apart, so a thumb cannot answer Load by a near miss. */
const FINGER = '[@media(pointer:coarse)]:min-h-[44px] [@media(pointer:coarse)]:px-4 [@media(pointer:coarse)]:ml-2';

/** Dead for a moment, so the second click of a double click cannot answer a question that has just appeared. */
const LoadButton: React.FC<{ onClick: () => void }> = ({ onClick }) => {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setReady(true), 600);
    return () => clearTimeout(timer);
  }, []);
  return <Button variant="default" size="sm" className={FINGER} disabled={!ready} onClick={onClick}>Load Plugin</Button>;
};

export const PluginPermissionDialog: React.FC = () => {
  const { waiting, deciding, allow, decline, dropWaiting } = usePluginPermissionStore();
  const playing = useTransportStore((s) => s.isPlaying);
  const inTracker = useUIStore((s) => s.activeView === 'tracker');
  const alone = useCollaborationStore((s) => s.status === 'idle' || s.status === 'error');
  const mayInterrupt = !playing && inTracker && alone;

  useEffect(() => { if (!mayInterrupt && waiting.length) dropWaiting(); }, [mayInterrupt, waiting, dropWaiting]);

  const href = deciding ?? (mayInterrupt ? waiting[0] ?? null : null);
  const users = useUsers(href);
  if (!href) return null;
  const refuse = () => decline(href);

  return (
    // The key gives every question its own dialog, so the focus starts on Do Not Load each time.
    <Modal key={href} isOpen onClose={refuse} size="md">
      <ModalHeader title="Load a Plugin from Another Server?" />
      <div className="p-3 space-y-3 overflow-y-auto text-[11px] text-text-secondary">
        <p className="break-words"><bdi>{users}</bdi> wants to load a plugin from this server:</p>
        <p dir="ltr" data-testid="plugin-host" className="font-mono text-xs text-text-primary break-all">{new URL(href).host}</p>
        <p>Full address:</p>
        <p dir="ltr" data-testid="plugin-address" className="font-mono text-xs text-text-primary break-all max-h-32 overflow-y-auto bg-dark-bgTertiary border border-dark-borderLight rounded p-2 select-text">{href}</p>
        <p>
          The plugin&apos;s code can do anything this page can do: read and change your songs and settings, and send them
          elsewhere. Load it only if you trust this server and whoever gave you the song.
        </p>
        <p>
          Without it the song still plays; only this plugin is missing. Your permission stays on this device, and you can
          take it back in Settings, General, Plugins.
        </p>
      </div>
      <ModalFooter>
        <Button variant="primary" size="sm" className={FINGER} onClick={refuse}>Do Not Load</Button>
        <LoadButton onClick={() => allow(href)} />
      </ModalFooter>
    </Modal>
  );
};
