/**
 * MainMenu - the one Menu of the app: the button with the hamburger icon and the word Menu, its list
 * of items, and the dialogs those items open.
 *
 * It sits in the fixed top bar (NavBar) in every view. Where that bar is hidden (phone, narrow
 * window) the tracker toolbar shows this same component, so there is one list and never two on screen.
 * Beside the side rail (tablet) the rail's Menu shows the same entries instead.
 * Nothing here may depend on the tracker toolbar being mounted: the bar is also shown in the DJ, VJ,
 * drum pad and launcher views.
 */
import React, { useRef, useState } from 'react';
import { Menu, FileUp, FileDown, FilePlus, Trash2 as ClearIcon, Wand2, HelpCircle, Info as InfoIcon, History as HistoryIcon, Gamepad2, Headphones, Tags } from 'lucide-react';
import { DropdownButton, type MenuItemType } from '@components/common/ContextMenu';
import { Button } from '@components/ui/Button';
import { Modal } from '@components/ui/Modal';
import { ModalHeader } from '@components/ui/ModalHeader';
import { DevilboxLogo } from '@components/ui/DevilboxLogo';
import { UpRoughGenerateDialog } from '@components/dialogs/UpRoughGenerateDialog';
import { Fm1DubGenerateDialog } from '@components/dialogs/Fm1DubGenerateDialog';
import { LogoAnimation } from '@components/visualization/LogoAnimation';
import { SineScroller } from '@components/visualization/SineScroller';
import { NibblesGame } from '@components/visualization/NibblesGame';
import { usePanelsMenuItems } from '@components/layout/dock/usePanelsMenuItems';
import { useSongCapabilities } from '@hooks/useSongCapabilities';
import { clearSavedProject } from '@hooks/useProjectPersistence';
import { useTrackerStore, useTransportStore, useProjectStore, useInstrumentStore, useUIStore } from '@stores';
import { useFormatStore } from '@stores/useFormatStore';
import { useGTUltraStore } from '@stores/useGTUltraStore';
import { useHistoryStore } from '@stores/useHistoryStore';
import { useAIStore } from '@stores/useAIStore';
import { useCollaborationStore } from '@stores/useCollaborationStore';
import { useFT2ToolbarActions } from '@stores/useFT2ToolbarActions';
import { useSongLoadStore } from '@/stores/useSongLoadStore';
import { notify } from '@stores/useNotificationStore';
import { editorOfMode } from '@lib/formats/songCapabilities';
import { shareCurrentSong, sendChangesBack, copyAuthorLink, canSendBack } from '@lib/share/shareService';
import { reviewNextReply, useShareInboxStore } from '@lib/share/shareInbox';
import { useOpenedShareStore } from '@lib/share/openedShare';
import { SONG_FILE_ACCEPT, SONG_FILE_EXTENSION } from '@lib/uprough/songFile';
import { renderSong } from '@lib/uprough/generateClient';
import { playAudition, stopAudition } from '@lib/uprough/auditionPlayer';
import { openUpRoughSong } from '@/lib/uprough/openUpRoughSong';
import { saveSong } from '@lib/export/songSave';
import { saveAs } from '@engine/keyboard/commands/file';
import { getToneEngine } from '@engine/ToneEngine';
import { CURRENT_VERSION } from '@generated/changelog';

/** One list for the tracker panel's Share dropdown and the Menu. */
export const shareMenuItems = (): MenuItemType[] => [
  { id: 'share', label: 'Share', title: 'Copy a link that opens this song', onClick: () => void shareCurrentSong() },
  { id: 'send-back', label: 'Send Changes Back', title: "Send this song's edits to the author of the share link it came from", disabled: !canSendBack(), onClick: () => void sendChangesBack() },
  { id: 'author-link', label: 'Copy Author Link', title: 'Copy a private link that opens your inbox of changes sent back on another device', onClick: () => void copyAuthorLink() },
  {
    id: 'collab', label: 'Collab', title: 'Edit this song live together with others',
    checked: useCollaborationStore.getState().status === 'connected' || undefined, onClick: () => useUIStore.getState().openModal('collab'),
  },
];

/**
 * One list for the tracker panel's File button and the Menu: Load, Save, Save As, Export.
 * `load` defaults to the App-level browser (mounted in every view); the tracker panel passes its own.
 */
export const fileMenuItems = (isLoading: boolean, load: () => void = () => useUIStore.getState().setShowFileBrowser(true)): MenuItemType[] => [
  { id: 'load', label: 'Load', icon: <FileDown size={14} />, disabled: isLoading, title: isLoading ? 'A song is opening' : undefined, onClick: load },
  { id: 'save', label: 'Save', icon: <FileUp size={14} />, shortcut: '⌘S', title: "Save to browser & download in the song's own format, or .dbx (Ctrl+S)", onClick: () => saveSong() },
  { id: 'save-as', label: 'Save As...', icon: <FileUp size={14} />, shortcut: '⌘⇧S', onClick: () => { saveAs(); } },
  { id: 'export', label: 'Export', icon: <FileUp size={14} />, shortcut: '⌘⇧E', onClick: () => useUIStore.getState().openModal('export') },
];

/** The label of the Received Changes button and menu item. */
export const waitingRepliesLabel = (newReplies: number): string =>
  newReplies > 0 ? `${newReplies} ${newReplies === 1 ? 'change' : 'changes'} waiting` : 'Received Changes';

const TRACKER_ONLY = 'Switch to the Tracker view to use this';

/**
 * The entries of the Menu and the dialogs they open. One list for the Menu button below and for the touch
 * Menu (MobileMenu). Render `dialogs` where it stays mounted after the list closes.
 */
export function useMainMenuItems(): { items: MenuItemType[]; dialogs: React.ReactNode } {
  const activeView = useUIStore((s) => s.activeView);
  const isPlaying = useTransportStore((s) => s.isPlaying);
  const editorMode = useFormatStore((s) => s.editorMode);
  const gtPlaying = useGTUltraStore((s) => s.playing);
  // An editor with its own transport (GoatTracker Ultra) plays from its own store.
  const isPlayingSong = editorOfMode(editorMode)?.transport === 'own' ? gtPlaying : isPlaying;
  const canUndo = useHistoryStore((s) => s.canUndo());
  const canRedo = useHistoryStore((s) => s.canRedo());
  // The tracker toolbar registers these and they outlive its unmount; null until the tracker was shown once.
  const playSong = useFT2ToolbarActions((s) => s.playSong);
  const playPattern = useFT2ToolbarActions((s) => s.playPattern);
  const isLoading = useSongLoadStore((s) => s.depth > 0);
  // Re-render triggers for canSendBack(): a song load, and the share id set after the song opened or was restored.
  useOpenedShareStore((s) => s.opened);
  const waitingReplies = useShareInboxStore((s) => s.waiting);
  const inboxBusy = useShareInboxStore((s) => s.busy);
  const aiOpen = useAIStore((s) => s.isOpen);
  const toggleAI = useAIStore((s) => s.toggle);
  const caps = useSongCapabilities();
  const hasUpRoughSong = useTrackerStore((s) => s.upRoughMeta !== null);
  const panelsMenuItems = usePanelsMenuItems(activeView);

  const [showNibbles, setShowNibbles] = useState(false);
  const [showAbout, setShowAbout] = useState(false);
  const [showClearModal, setShowClearModal] = useState(false);
  const [showUpRoughGenerate, setShowUpRoughGenerate] = useState(false);
  const [showFm1DubGenerate, setShowFm1DubGenerate] = useState(false);

  const handleImportUpRoughSong = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = SONG_FILE_ACCEPT;
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      try {
        await openUpRoughSong(await file.text());
        notify.success('Up Rough song imported');
      } catch (e) {
        notify.error(e instanceof Error ? e.message : String(e));
      }
    };
    input.click();
  };

  const handleExportUpRoughSong = () => {
    try {
      const text = useTrackerStore.getState().exportUpRoughSong();
      const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `song${SONG_FILE_EXTENSION}`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (e) {
      notify.error(e instanceof Error ? e.message : String(e));
    }
  };

  // One audition at a time: a new click cancels the render still in flight.
  const previewAbortRef = useRef<AbortController | null>(null);
  const handlePreviewUpRoughSong = async () => {
    previewAbortRef.current?.abort();
    const ac = new AbortController();
    previewAbortRef.current = ac;
    stopAudition();
    try {
      const text = useTrackerStore.getState().exportUpRoughSong();
      notify.info('Rendering with the Up Rough synth, this can take up to a minute...');
      const wav = await renderSong(text, ac.signal);
      if (ac.signal.aborted) return;
      await playAudition(wav);
    } catch (e) {
      if (ac.signal.aborted) return;
      notify.error(e instanceof Error ? e.message : String(e));
    }
  };

  // Reads the stores live: this menu is mounted in every view, the engine is only fetched on the click.
  const clearProject = (instruments: boolean, song: boolean, defaults: boolean, message: string) => {
    const transport = useTransportStore.getState();
    if (transport.isPlaying) { transport.stop(); getToneEngine().releaseAll(); }
    if (instruments) useInstrumentStore.getState().reset();
    if (song) useTrackerStore.getState().reset();
    if (defaults) transport.reset();
    useProjectStore.getState().resetProject();
    if (defaults) void clearSavedProject();
    setShowClearModal(false);
    notify.success(message);
  };

  // Items that act on the pattern editor are disabled outside the tracker view, with the reason as tooltip.
  const offTracker = activeView !== 'tracker';
  const trackerOnly = offTracker ? TRACKER_ONLY : undefined;
  const upRoughReason = hasUpRoughSong ? undefined : 'No Up Rough song is loaded: import one first';
  const noGridReason = trackerOnly ?? caps.reason('pattern-grid') ?? undefined;
  const newReplies = waitingReplies.filter((r) => !r.handled).length;

  // Every tracker panel button, File entry and Share entry is also here, in panel order (owner 2026-12-22: people did not find Load). Undo and Redo are only here.
  // Tap is left out: a tempo needs several taps in a row and the menu closes on each click.
  const items: MenuItemType[] = [
    { id: 'play-song', label: isPlayingSong ? 'Stop Song' : 'Play Song', disabled: offTracker || !playSong, title: trackerOnly, onClick: () => playSong?.() },
    { id: 'play-pattern', label: 'Play Pattern', disabled: offTracker || !playPattern, title: trackerOnly, onClick: () => playPattern?.() },
    ...fileMenuItems(isLoading),
    ...shareMenuItems(),
    ...(waitingReplies.length > 0 ? [{ id: 'review-reply', label: waitingRepliesLabel(newReplies), disabled: inboxBusy, onClick: () => void reviewNextReply() }] : []),
    { id: 'undo', label: 'Undo', shortcut: '⌘Z', disabled: offTracker || !canUndo, title: trackerOnly, onClick: () => useTrackerStore.getState().undoEdit() },
    { id: 'redo', label: 'Redo', shortcut: '⌘⇧Z', disabled: offTracker || !canRedo, title: trackerOnly, onClick: () => useTrackerStore.getState().redoEdit() },
    // Named groups (owner 2026-12-26 could not find things in about 40 flat lines). Still one flat list: nothing hides in a submenu.
    // Render Pattern to Sample is not here: its one entry is in the pattern's right-click menu, where the owner looked for it (CellContextMenu).
    { type: 'divider' as const, label: 'Song' },
    { id: 'new', label: 'New Song', icon: <FilePlus size={14} />, onClick: () => useUIStore.getState().openNewSongWizard() },
    { id: 'revisions', label: 'Revisions', icon: <HistoryIcon size={14} />, onClick: () => useUIStore.getState().openModal('revisions') },
    { id: 'info', label: 'Song Info', icon: <InfoIcon size={14} />, onClick: () => { const s = useUIStore.getState(); if (s.modalOpen === 'moduleInfo') { s.closeModal(); } else { s.openModal('moduleInfo'); } } },
    { id: 'song-metadata', label: 'Song Metadata...', icon: <Tags size={14} />, onClick: () => useUIStore.getState().openModal('songMetadata') },
    { id: 'song-cleanup', label: 'Song Cleanup...', disabled: noGridReason !== undefined, title: noGridReason, onClick: () => useUIStore.getState().openDialogCommand('song-cleanup') },
    { id: 'clear', label: 'Clear All Patterns', icon: <ClearIcon size={14} />, danger: true, disabled: noGridReason !== undefined, title: noGridReason, onClick: () => setShowClearModal(true) },
    { type: 'divider' as const, label: 'Generate and Up Rough' },
    { id: 'generate-uprough-song', label: 'Generate Up Rough Song...', icon: <Wand2 size={14} />, onClick: () => setShowUpRoughGenerate(true) },
    { id: 'generate-dub-techno-song', label: 'Generate Dub Techno Song...', icon: <Wand2 size={14} />, onClick: () => setShowFm1DubGenerate(true) },
    { id: 'import-uprough-song', label: 'Import Up Rough Song...', icon: <FileDown size={14} />, onClick: handleImportUpRoughSong },
    { id: 'export-uprough-song', label: 'Export Up Rough Song...', icon: <FileUp size={14} />, disabled: !hasUpRoughSong, title: upRoughReason, onClick: handleExportUpRoughSong },
    { id: 'preview-uprough-song', label: 'Preview Up Rough Song', icon: <Headphones size={14} />, disabled: !hasUpRoughSong, title: upRoughReason, onClick: handlePreviewUpRoughSong },
    { type: 'divider' as const, label: 'View' },
    // The panels of the view on screen.
    { id: 'panels', label: 'Panels', submenu: panelsMenuItems },
    // Hidden, not disabled: a song format without dispatch chips never has registers to show.
    ...(caps.has('chip-registers') ? [{ id: 'register-view', label: 'Register View', onClick: () => useUIStore.getState().openModal('register-view') }] : []),
    { id: 'log-viewer', label: 'Log Viewer', onClick: () => useUIStore.getState().openModal('log-viewer') },
    { id: 'ai', label: 'AI Assistant', icon: <Wand2 size={14} />, checked: aiOpen, onClick: toggleAI },
    { type: 'divider' as const, label: 'Help and About' },
    { id: 'help', label: 'Help & Shortcuts', icon: <HelpCircle size={14} />, shortcut: '?', onClick: () => useUIStore.getState().openModal('help') },
    { id: 'about', label: 'About DEViLBOX', onClick: () => setShowAbout(true) },
    { id: 'nibbles', label: 'Nibbles', icon: <Gamepad2 size={14} />, onClick: () => setShowNibbles(true) },
  ];

  const dialogs = (
    <>
      <UpRoughGenerateDialog isOpen={showUpRoughGenerate} onClose={() => setShowUpRoughGenerate(false)} />
      <Fm1DubGenerateDialog isOpen={showFm1DubGenerate} onClose={() => setShowFm1DubGenerate(false)} />

      <Modal
        isOpen={showClearModal}
        onClose={() => setShowClearModal(false)}
        closeOnEnter={false}
        closeOnBackdropClick={false}
        size="sm"
        className="!bg-dark-bgSecondary"
      >
        <div className="p-6">
          <h2 className="text-xs font-medium text-text-primary mb-4">Clear Project</h2>
          <p className="text-[11px] text-text-secondary mb-6">What would you like to clear?</p>
          <div className="flex flex-col gap-2">
            <Button variant="default" size="sm" onClick={() => clearProject(true, false, false, 'Instruments cleared')}>Clear Instruments</Button>
            <Button variant="default" size="sm" onClick={() => clearProject(false, true, false, 'Song data cleared')}>Clear Song Data</Button>
            <Button variant="default" size="sm" onClick={() => clearProject(true, true, false, 'Project cleared')}>Clear Both</Button>
            <Button variant="danger" size="sm" onClick={() => clearProject(true, true, true, 'Reset to defaults')}>Reset to Defaults</Button>
            <Button variant="ghost" size="sm" onClick={() => setShowClearModal(false)}>Cancel</Button>
          </div>
        </div>
      </Modal>

      <Modal
        isOpen={showNibbles}
        onClose={() => setShowNibbles(false)}
        closeOnEnter={false}
        size="xl"
        backdropOpacity="dark"
        className="flex flex-col"
      >
        <ModalHeader title="Nibbles" onClose={() => setShowNibbles(false)} />
        <div style={{ aspectRatio: '51 / 23' }}>
          <NibblesGame onExit={() => setShowNibbles(false)} />
        </div>
      </Modal>

      <Modal
        isOpen={showAbout}
        onClose={() => setShowAbout(false)}
        closeOnEnter={false}
        size="lg"
        backdropOpacity="dark"
      >
        <ModalHeader title="About DEViLBOX" onClose={() => setShowAbout(false)} />
        <div className="flex flex-col items-center">
          <div className="w-full h-[200px] flex items-center justify-center">
            <LogoAnimation height={200} onComplete={() => {}} />
          </div>
          <div className="text-center py-3 px-4">
            <DevilboxLogo variant="horizontal" size={32} drawing={512} className="mx-auto mb-1" />
            <div className="text-xs text-text-muted">v{CURRENT_VERSION}</div>
            <div className="text-xs text-text-muted mt-2">Music tracker &amp; chiptune workstation</div>
          </div>
          <div className="w-full border-t border-dark-border">
            <SineScroller height={50} />
          </div>
        </div>
      </Modal>
    </>
  );

  return { items, dialogs };
}

export const MainMenu: React.FC<{ size?: 'sm' | 'md' }> = ({ size = 'md' }) => {
  const { items, dialogs } = useMainMenuItems();
  return (
    <>
      <DropdownButton
        items={items}
        zIndex={200}
        dataUi="main-menu"
        title="Menu: load, save, export and everything else"
        className={`inline-flex items-center justify-center gap-1.5 font-normal transition-colors focus:outline-none btn ${size === 'md' ? 'btn-md h-7 focus-visible:ring-1 focus-visible:ring-accent-primary' : 'btn-sm'}`}
      >
        <Menu size={14} /> Menu
      </DropdownButton>
      {dialogs}
    </>
  );
};
