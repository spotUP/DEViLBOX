import React, { useState } from 'react';
import { Modal } from '@components/ui/Modal';
import { ModalHeader } from '@components/ui/ModalHeader';
import { ModalFooter } from '@components/ui/ModalFooter';
import { Button } from '@components/ui/Button';
import { ReadOnlyPatternCanvas } from '@components/tracker/ReadOnlyPatternCanvas';
import { useSongCapabilities } from '@/hooks/useSongCapabilities';
import { applyReview, closeReview, deleteReply, openTheirVersion, pickAll, pickSide, useShareInboxStore } from '@lib/share/shareInbox';
import { cellMarks, changePlace, channelWindow, type MergeChange, type MergeSong, type Side } from '@lib/share/shareMerge';

/** Channels shown next to each other in a pane; a wider song shows the ones around the change in view. */
const PANE_CHANNELS = 8;

interface View { pattern: number; row: number; channel: number }

export interface ShareCompareProps {
  mine: MergeSong;
  /** The song as it will be after Apply, with the sides picked so far. */
  merged: MergeSong;
  changes: readonly MergeChange[];
  picks: ReadonlyMap<string, Side>;
}

/**
 * Glue: the open song on the left and the result of Apply on the right, at the same pattern and row.
 * The right pane is the result and not their version: it is what Apply writes, it holds every reply
 * at once, and picking a side for a clash shows there at once.
 */
export const ShareCompare: React.FC<ShareCompareProps> = ({ mine, merged, changes, picks }) => {
  const caps = useSongCapabilities();
  const [at, setAt] = useState(0);
  /** Set by the wheel; null: the view sits on the change in view. */
  const [scrolled, setScrolled] = useState<View | null>(null);
  const index = Math.min(at, changes.length - 1);
  const change = changes[index];
  const place = change.at;
  const view: View = scrolled ?? ('pattern' in place
    ? { pattern: place.pattern, row: place.kind === 'cell' ? place.row : 0, channel: place.kind === 'cell' ? place.channel : 0 }
    : { pattern: merged.order[0] ?? 0, row: 0, channel: 0 });
  const left = mine.patterns[view.pattern] ?? null;
  const right = merged.patterns[view.pattern] ?? null;
  const channels = Math.max(left?.channels.length ?? 0, right?.channels.length ?? 0);
  const shown = channelWindow(channels, view.channel, PANE_CHANNELS);
  const marks = cellMarks(changes, view.pattern);
  const lastRow = Math.max(left?.length ?? 1, right?.length ?? 1) - 1;
  const step = (by: number) => { setAt((index + by + changes.length) % changes.length); setScrolled(null); };
  const outside = changes.filter((c) => c.at.kind !== 'cell');

  const pane = (title: string, pattern: typeof left, missing: string) => (
    <div className="min-w-0 rounded border border-dark-border bg-dark-bgSecondary">
      <div className="h-6 px-2 flex items-center border-b border-dark-border text-[11px] text-text-secondary">{title}</div>
      <div className="h-40 sm:h-72">
        {pattern
          ? <ReadOnlyPatternCanvas pattern={pattern} currentRow={view.row} numChannels={pattern.channels.length} channelMask={shown.mask} caps={caps} fit marks={marks} />
          : <div className="h-full flex items-center justify-center text-[11px] text-text-muted">{missing}</div>}
      </div>
    </div>
  );

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2 flex-wrap">
        <Button variant="default" size="sm" disabled={changes.length < 2} onClick={() => step(-1)}>Previous Change</Button>
        <Button variant="default" size="sm" disabled={changes.length < 2} onClick={() => step(1)}>Next Change</Button>
        <span className="text-[11px] text-text-primary">
          Change <span className="font-mono">{index + 1}</span> of <span className="font-mono">{changes.length}</span>: {changePlace(change, merged.order)}
          {change.clash ? '. Clash with your own edit' : ''}
        </span>
        {change.clash && (
          <>
            <Button variant={picks.get(change.key) === 'theirs' ? 'ghost' : 'primary'} size="sm" onClick={() => pickSide(change.key, 'mine')}>Mine</Button>
            <Button variant={picks.get(change.key) === 'theirs' ? 'primary' : 'ghost'} size="sm" onClick={() => pickSide(change.key, 'theirs')}>Theirs</Button>
          </>
        )}
      </div>
      <div
        className="grid grid-cols-1 sm:grid-cols-2 gap-2"
        onWheel={(e) => setScrolled({ ...view, row: Math.max(0, Math.min(lastRow, view.row + Math.sign(e.deltaY))) })}
      >
        {pane('Your song now', left, 'This pattern is not in your song yet.')}
        {pane('After applying', right, 'No pattern here.')}
      </div>
      <span className="text-[11px] text-text-secondary">
        Pattern <span className="font-mono">{view.pattern}</span>, row <span className="font-mono">{view.row}</span>
        {channels > 0 && <>, channels <span className="font-mono">{shown.first + 1}</span> to <span className="font-mono">{shown.last + 1}</span> of <span className="font-mono">{channels}</span></>}.
        {' '}A bar on the left edge of a cell: a change from them. Bars on both edges: a clash with your own edit. Scroll to move both sides together.
      </span>
      {outside.length > 0 && (
        <div className="flex flex-col gap-0.5 text-[11px] text-text-primary">
          <span className="text-text-secondary">Changes outside the pattern cells:</span>
          {outside.map((c) => (
            <span key={c.key}>
              {c.label}: {!c.clash ? 'changed by them' : picks.get(c.key) === 'theirs' ? 'clash, theirs taken' : 'clash, yours kept'}
            </span>
          ))}
        </div>
      )}
    </div>
  );
};

const sets = (n: number): string => (n === 1 ? '1 set of changes' : `${n} sets of changes`);

/** Glue: the review of the waiting replies. Merging and applying live in shareInbox. */
export const ShareReview: React.FC = () => {
  const review = useShareInboxStore((s) => s.review);
  if (!review) return null;
  const { conflicts, picks, appliedFromTheirs, merge, replies } = review;
  const only = replies.length === 1 ? replies[0] : null;
  const applied = replies.filter((r) => r.left === null).length;
  const otherSong = replies.filter((r) => r.left === 'other-song').length;
  const unreadable = replies.filter((r) => r.left === 'unreadable').length;
  const compare = merge && merge.changes.length > 0 ? merge : null;
  return (
    <Modal isOpen onClose={closeReview} size={compare ? '2xl' : 'lg'}>
      <ModalHeader title="Changes sent back to you" onClose={closeReview} />
      <div className="p-4 flex flex-col gap-3 text-xs text-text-primary overflow-y-auto">
        <span>
          {merge
            ? `${sets(applied)} for the open song: ${appliedFromTheirs} changes apply without a clash.${applied > 1 ? ' They are applied oldest first; where two of them changed the same place, the later one wins.' : ''}`
            : 'The open song is not the one you shared, so the changes cannot be merged into it. Open your song and review again.'}
        </span>
        {otherSong > 0 && merge && (
          <span className="text-text-secondary">{sets(otherSong)} left waiting: they answer another song than the open one. Open that song and review again.</span>
        )}
        {unreadable > 0 && (
          <span className="text-text-secondary">{sets(unreadable)} left waiting: they could not be read against the open song.</span>
        )}
        {only && (
          <span className="text-text-secondary">
            Open Their Version replaces the open song; the open song is saved as a revision first. The changes stay on the server until you delete them or they expire.
          </span>
        )}
        {merge && merge.changes.length === 0 && <span className="text-text-secondary">Nothing in the patterns, order or instruments differs from your song.</span>}
        {compare && <ShareCompare mine={compare.mine} merged={compare.merged} changes={compare.changes} picks={picks} />}
        {merge && conflicts.length > 0 && (
          <>
            <div className="flex gap-2 items-center flex-wrap">
              <span className="text-text-secondary">{conflicts.length} clashes with your own edits. Pick a side for each; unpicked keeps yours.</span>
              <Button variant="ghost" size="sm" onClick={() => pickAll('mine')}>All Mine</Button>
              <Button variant="ghost" size="sm" onClick={() => pickAll('theirs')}>All Theirs</Button>
            </div>
            <div className="max-h-40 overflow-y-auto flex flex-col gap-1">
              {conflicts.map((c) => (
                <div key={c.key} className="flex items-center gap-2 bg-dark-bgTertiary border border-dark-borderLight rounded px-2 py-1">
                  <span className="flex-1 text-[11px] text-text-primary">{c.label}</span>
                  <Button variant={(picks.get(c.key) ?? 'mine') === 'mine' ? 'primary' : 'ghost'} size="sm" onClick={() => pickSide(c.key, 'mine')}>Mine</Button>
                  <Button variant={picks.get(c.key) === 'theirs' ? 'primary' : 'ghost'} size="sm" onClick={() => pickSide(c.key, 'theirs')}>Theirs</Button>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
      <ModalFooter>
        <Button variant="ghost" onClick={closeReview}>Cancel</Button>
        {only && <Button variant="danger" onClick={() => void deleteReply()}>Delete Changes</Button>}
        {only?.song && <Button variant={merge ? 'default' : 'primary'} onClick={() => void openTheirVersion()}>Open Their Version</Button>}
        {merge && <Button variant="primary" onClick={() => void applyReview()}>{applied > 1 ? `Apply All ${applied}` : 'Apply Changes'}</Button>}
      </ModalFooter>
    </Modal>
  );
};
