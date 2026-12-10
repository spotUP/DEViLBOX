/**
 * DeepSIDPanel — docked panel in the tracker view for C64 SID songs.
 *
 * Shows what DeepSID knows that the tracker does not: the composer's photo and
 * profile, STIL notes for the current subtune, player (driver) info, CSDb,
 * YouTube, tags, GameBase64, remixes and the composer's discography.
 * Title, author, chip and subsong live in the tracker already and are not repeated.
 *
 * Renders nothing unless a C64 SID is loaded (sidMetadata set). Amiga formats
 * that share the .sid extension never set sidMetadata.
 */

import React, { useState } from 'react';
import { ChevronDown, ChevronRight, ExternalLink, Loader2, Download, Play } from 'lucide-react';
import { ResponsivePanel } from '@components/layout/responsive/ResponsivePanel';
import { Button } from '@components/ui/Button';
import { useFormatStore } from '@stores';
import { getComposerPhotoUrl } from '@/lib/sid/composerApi';
import { useSIDInfoPanel, sidHvscPath } from '@/hooks/useSIDInfoPanel';
import { SIDSTILTab } from './SIDSTILTab';
import { SIDPlayerTab } from './SIDPlayerTab';
import { SIDCSDbTab } from './SIDCSDbTab';
import { SIDGB64Tab } from './SIDGB64Tab';
import { SIDRemixTab } from './SIDRemixTab';
import { SIDTagsTab } from './SIDTagsTab';

const DISCOGRAPHY_PREVIEW = 10;

const Section: React.FC<{ title: string; defaultOpen?: boolean; children: React.ReactNode }> = ({ title, defaultOpen = false, children }) => {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="border-b border-dark-border" data-sid-section={title}>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="flex w-full items-center gap-1 px-2 py-1.5 text-[10px] font-mono uppercase text-text-secondary hover:bg-dark-bgHover"
      >
        {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
        {title}
      </button>
      {open && <div className="px-2 pb-2">{children}</div>}
    </section>
  );
};

const DeepSIDPanelBody: React.FC = () => {
  const {
    sidMetadata, composer, composerLoading, fileInfo,
    tunes, tunesTotal, loadingTuneId, handleLoadTune, handleEditAsGoatTracker,
  } = useSIDInfoPanel();
  const [showAllTunes, setShowAllTunes] = useState(false);

  if (!sidMetadata) return null;

  const photoUrl = composer ? getComposerPhotoUrl(composer.photoUrl) : null;
  const birthYear = composer?.born ? parseInt(composer.born.slice(0, 4), 10) : null;
  const deathYear = composer?.died ? parseInt(composer.died.slice(0, 4), 10) : null;
  const hvscPath = composer?.fullname && sidMetadata.title ? sidHvscPath(composer.fullname, sidMetadata.title) : null;
  const youtube = fileInfo?.youtube ?? [];
  const displayTunes = showAllTunes ? tunes : tunes.slice(0, DISCOGRAPHY_PREVIEW);

  return (
    <aside data-sid-panel className="flex h-full w-72 shrink-0 flex-col overflow-y-auto border-l border-dark-border bg-dark-bgSecondary text-xs text-text-primary scrollbar-modern">
      <Section title="Composer" defaultOpen>
        {composerLoading ? (
          <div className="flex items-center gap-2 text-text-muted"><Loader2 size={12} className="animate-spin" />Loading composer profile</div>
        ) : composer ? (
          <div className="space-y-2">
            <div className="flex gap-2">
              {photoUrl && (
                <img
                  src={photoUrl}
                  alt={composer.name}
                  className="h-20 w-20 shrink-0 rounded border border-dark-borderLight object-cover"
                  onError={(e) => { e.currentTarget.style.display = 'none'; }}
                />
              )}
              <div className="min-w-0 space-y-0.5">
                {composer.name && <div className="text-text-primary">{composer.name}</div>}
                {composer.handles.length > 0 && <div className="text-text-muted">Also known as {composer.handles.join(', ')}</div>}
                {composer.country && <div className="text-text-secondary">{composer.country}</div>}
                {(birthYear || deathYear) && (
                  <div className="text-text-secondary">
                    {birthYear ? `Born ${birthYear}` : ''}{deathYear ? `${birthYear ? ', ' : ''}died ${deathYear}` : ''}
                  </div>
                )}
              </div>
            </div>
            {composer.notable && <p className="text-accent-warning">{composer.notable}</p>}
            <div className="text-text-muted">
              {composer.tuneCount} tunes in HVSC
              {composer.activeYears.length > 0 && `, active ${composer.activeYears[0]} to ${composer.activeYears[composer.activeYears.length - 1]}`}
            </div>
            {composer.tags.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {composer.tags.map((t) => (
                  <span key={`${t.type}-${t.name}`} className={`rounded border px-1 text-[9px] font-mono ${t.type === 'GENRE' ? 'border-accent-secondary/50 text-accent-secondary' : 'border-accent-success/50 text-accent-success'}`}>{t.name}</span>
                ))}
              </div>
            )}
            {composer.employment.length > 0 && (
              <div>
                <div className="text-[10px] font-mono text-text-muted">Career</div>
                {composer.employment.map((e, i) => (
                  <div key={i} className="flex justify-between gap-2"><span className="truncate">{e.company}</span><span className="shrink-0 font-mono text-text-muted">{e.years}</span></div>
                ))}
              </div>
            )}
            {composer.players.length > 0 && (
              <div>
                <div className="text-[10px] font-mono text-text-muted">Players Used</div>
                {composer.players.slice(0, 8).map((p) => (
                  <div key={p.player} className="flex justify-between gap-2"><span className="truncate">{p.player}</span><span className="shrink-0 font-mono text-text-muted">{p.cnt}</span></div>
                ))}
              </div>
            )}
            {composer.links.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {composer.links.map((link, i) => (
                  <a key={i} href={link.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 text-accent-primary hover:underline">
                    {link.name}<ExternalLink size={10} />
                  </a>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="text-text-muted">No DeepSID profile for this composer.</div>
        )}
      </Section>

      <Section title="STIL" defaultOpen>
        <SIDSTILTab hvscPath={hvscPath} currentSubsong={sidMetadata.currentSubsong} totalSubsongs={sidMetadata.subsongs} />
      </Section>

      <Section title="Player">
        <SIDPlayerTab playerName={fileInfo?.player || null} />
      </Section>

      <Section title="CSDb">
        <SIDCSDbTab csdbId={composer?.csdbId || null} composerName={composer?.name || null} />
      </Section>

      {youtube.length > 0 && (
        <Section title="YouTube">
          <div className="space-y-0.5">
            {youtube.map((yt, i) => (
              <a key={i} href={`https://www.youtube.com/watch?v=${yt.videoId}`} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 text-accent-primary hover:underline">
                <Play size={10} className="shrink-0" />
                <span className="truncate">{yt.channel || `Performance ${i + 1}`}{yt.subtune > 0 ? ` (subtune ${yt.subtune})` : ''}</span>
              </a>
            ))}
          </div>
        </Section>
      )}

      <Section title="Tags">
        <SIDTagsTab fileId={fileInfo?.id ?? null} />
      </Section>

      <Section title="GameBase64">
        <SIDGB64Tab composerName={composer?.name || null} tuneName={sidMetadata.title || null} />
      </Section>

      <Section title="Remixes">
        <SIDRemixTab composerName={composer?.name || null} tuneName={sidMetadata.title || null} />
      </Section>

      {tunes.length > 0 && (
        <Section title={`Discography (${tunesTotal})`}>
          <div className="space-y-0.5">
            {displayTunes.map((tune) => (
              <Button
                key={tune.id}
                variant="ghost"
                size="sm"
                onClick={() => handleLoadTune(tune)}
                disabled={loadingTuneId !== null}
                className="flex w-full items-center gap-1 text-left"
              >
                {loadingTuneId === tune.id ? <Loader2 size={10} className="shrink-0 animate-spin" /> : <Download size={10} className="shrink-0" />}
                <span className="flex-1 truncate">{tune.filename}</span>
                {tune.player && <span className="shrink-0 text-[9px] font-mono text-text-muted">{tune.player}</span>}
              </Button>
            ))}
            {tunes.length > DISCOGRAPHY_PREVIEW && (
              <Button variant="ghost" size="sm" onClick={() => setShowAllTunes(!showAllTunes)}>
                {showAllTunes ? 'Show Fewer' : `Show All ${tunes.length}`}
              </Button>
            )}
          </div>
        </Section>
      )}

      <div className="p-2">
        <Button variant="default" size="sm" onClick={handleEditAsGoatTracker} className="w-full">Edit as GoatTracker Song</Button>
      </div>
    </aside>
  );
};

export const DeepSIDPanel: React.FC = () => {
  const hasSid = useFormatStore((s) => s.sidMetadata != null);
  if (!hasSid) return null;
  return (
    <ResponsivePanel id="sid-info" title="SID Information" phone="sheet">
      <DeepSIDPanelBody />
    </ResponsivePanel>
  );
};
