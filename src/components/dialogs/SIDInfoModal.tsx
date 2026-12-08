/**
 * SIDInfoModal — Big, rich modal showing all SID metadata + DeepSID composer data.
 * Two-column layout: left = SID file info + subsong selector, right = composer profile.
 * Below: discography, YouTube links, tags, player distribution, career, external links.
 */

import React from 'react';
import {
  X, Loader2, Cpu, Music, Clock, User, Disc, Globe, Calendar,
  Star, ExternalLink, Briefcase, Tag, Play, Youtube, ChevronDown, ChevronUp,
  Zap, Download,
} from 'lucide-react';
import { useModalClose } from '@hooks/useDialogKeyboard';
import { notify } from '@stores/useNotificationStore';
import { getComposerPhotoUrl } from '@/lib/sid/composerApi';
import { SID_ENGINES } from '@engine/deepsid/DeepSIDEngineManager';
import type { SIDEngineType } from '@engine/deepsid/DeepSIDEngineManager';
import { useSIDInfoDialog, SID_TABS } from '@hooks/dialogs/useSIDInfoDialog';
import { SIDScopeTab } from './sid/SIDScopeTab';
import { SIDStereoTab } from './sid/SIDStereoTab';
import { SIDFilterTab } from './sid/SIDFilterTab';
import { SIDVisualsTab } from './sid/SIDVisualsTab';
import { SIDSTILTab } from './sid/SIDSTILTab';
import { SIDPlayerTab } from './sid/SIDPlayerTab';
import { SIDCSDbTab } from './sid/SIDCSDbTab';
import { Button } from '@components/ui/Button';
import { CustomSelect } from '@components/common/CustomSelect';
import { SIDGB64Tab } from './sid/SIDGB64Tab';
import { SIDRemixTab } from './sid/SIDRemixTab';
import { SIDSettingsTab } from './sid/SIDSettingsTab';
import { SIDTagsTab } from './sid/SIDTagsTab';
import { SIDTransportBar } from './sid/SIDTransportBar';

interface SIDInfoModalProps {
  onClose: () => void;
}

export const SIDInfoModal: React.FC<SIDInfoModalProps> = ({ onClose }) => {
  useModalClose({ isOpen: true, onClose });

  const {
    sidMetadata,
    songDBInfo,
    sidEngine,
    setSidEngine,
    sidHwMode,
    composer,
    composerLoading,
    fileInfo,
    tunes,
    tunesTotal,
    showAllTunes,
    setShowAllTunes,
    loadingTuneId,
    activeTab,
    setActiveTab,
    handleLoadTune,
    handleSubsongChange,
    handleEditAsGoatTracker,
  } = useSIDInfoDialog({ onClose });

  if (!sidMetadata) return null;

  const chipLabel = sidMetadata.chipModel !== 'Unknown' ? `MOS ${sidMetadata.chipModel}` : 'Unknown';
  const clockLabel = sidMetadata.clockSpeed !== 'Unknown' ? sidMetadata.clockSpeed : 'Unknown';
  const chipCount = 1 + (sidMetadata.secondSID ? 1 : 0) + (sidMetadata.thirdSID ? 1 : 0);

  const durationMs = songDBInfo?.duration_ms;
  const durationStr = durationMs
    ? `${Math.floor(durationMs / 60000)}:${String(Math.floor((durationMs % 60000) / 1000)).padStart(2, '0')}`
    : null;

  const photoUrl = composer ? getComposerPhotoUrl(composer.photoUrl) : null;
  const birthYear = composer?.born ? parseInt(composer.born.slice(0, 4)) : null;
  const deathYear = composer?.died ? parseInt(composer.died.slice(0, 4)) : null;
  const currentAge = birthYear && !deathYear ? new Date().getFullYear() - birthYear : null;
  const deathAge = birthYear && deathYear ? deathYear - birthYear : null;

  const genreTags = composer?.tags.filter(t => t.type === 'GENRE') ?? [];
  const prodTags = composer?.tags.filter(t => t.type === 'PRODUCTION') ?? [];
  const fileTags = fileInfo?.tags ?? [];

  const youtubeLinks = fileInfo?.youtube ?? [];
  const displayTunes = showAllTunes ? tunes : tunes.slice(0, 10);

  return (
    <div className="fixed inset-0 z-[99990] flex items-center justify-center bg-dark-bg/70 backdrop-blur-sm" onClick={onClose}>
      <div
        className="bg-dark-bg border border-accent-primary/50 rounded-xl shadow-2xl shadow-blue-900/20 w-full max-w-4xl mx-4 max-h-[85vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* ═══ Header ═══ */}
        <div className="flex items-center justify-between px-6 py-3 border-b border-accent-primary/30 bg-gradient-to-r from-accent-highlight/40 to-accent-secondary/20 shrink-0">
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2">
              <Cpu className="w-5 h-5 text-accent-primary" />
              <h2 className="text-lg font-bold text-accent-primary">SID File Info</h2>
            </div>
            <span className="text-xs px-2 py-0.5 rounded bg-accent-primary/30 text-accent-primary/80 font-mono">
              {sidMetadata.format}v{sidMetadata.version}
            </span>
          </div>
          <Button variant="default" size="sm" onClick={onClose} className="p-1.5 text-text-muted hover:text-text-primary rounded-lg hover:bg-dark-bgHover transition-colors">
            <X size={18} />
          </Button>
        </div>

        {/* ═══ Transport Bar ═══ */}
        <SIDTransportBar />

        {/* ═══ Tab Bar ═══ */}
        <div className="flex border-b border-dark-border/50 bg-dark-bgSecondary/30 overflow-x-auto shrink-0">
          {SID_TABS.map(tab => (
            <Button variant="ghost" size="sm"
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`px-3 py-2 text-xs whitespace-nowrap border-b-2 transition-colors ${
                activeTab === tab.id
                  ? 'border-accent-primary text-accent-primary'
                  : 'border-transparent text-text-muted hover:text-text-secondary'
              }`}
            >
              {tab.label}
            </Button>
          ))}
        </div>

        {/* ═══ Tab Content ═══ */}
        {activeTab === 'profile' ? (
        <div className="flex-1 overflow-y-auto p-6 space-y-5 scrollbar-modern">

          {/* ─── Top Row: File Info + Composer Card ─── */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">

            {/* Left: SID File Details */}
            <div className="space-y-4">
              {/* Title / Author / Copyright */}
              <div className="bg-accent-primary/30 border border-accent-primary/30 rounded-lg p-4 space-y-2">
                <div className="flex items-start gap-3">
                  <Music className="w-4 h-4 text-accent-primary mt-0.5 shrink-0" />
                  <div className="min-w-0">
                    <h3 className="text-base font-semibold text-accent-primary truncate">{sidMetadata.title || 'Untitled'}</h3>
                    <p className="text-sm text-accent-primary/80 truncate">{sidMetadata.author || 'Unknown'}</p>
                    {sidMetadata.copyright && (
                      <p className="text-xs text-text-muted truncate mt-0.5">{sidMetadata.copyright}</p>
                    )}
                  </div>
                </div>

                {/* Chip / Clock / Duration */}
                <div className="flex flex-wrap items-center gap-3 text-xs text-text-muted border-t border-accent-primary/20 pt-2">
                  <div className="flex items-center gap-1.5">
                    <Cpu className="w-3.5 h-3.5 text-accent-primary/60" />
                    <span className="text-accent-primary/80 font-medium">{chipLabel}{chipCount > 1 ? ` × ${chipCount}` : ''}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-accent-primary/60" />
                    <span className="text-accent-primary/80">{clockLabel}</span>
                  </div>
                  {durationStr && (
                    <span className="text-accent-primary font-mono ml-auto text-sm">{durationStr}</span>
                  )}
                </div>
              </div>

              {/* Subsong Selector */}
              {sidMetadata.subsongs > 1 && (
                <div className="bg-dark-bgSecondary/50 border border-dark-border/50 rounded-lg p-3">
                  <div className="flex items-center gap-3">
                    <label className="text-xs text-text-muted font-medium whitespace-nowrap">Subsong:</label>
                    {sidMetadata.subsongs > 20 ? (
                      <div className="flex items-center gap-2 flex-1">
                        <input
                          type="number"
                          min={1}
                          max={sidMetadata.subsongs}
                          value={sidMetadata.currentSubsong + 1}
                          onChange={(e) => {
                            const v = Math.max(1, Math.min(sidMetadata.subsongs, Number(e.target.value)));
                            handleSubsongChange(v - 1);
                          }}
                          className="w-20 text-sm bg-dark-bg border border-accent-primary/40 rounded px-2 py-1 text-text-primary font-mono"
                        />
                        <span className="text-xs text-text-muted">of {sidMetadata.subsongs}</span>
                      </div>
                    ) : (
                      <CustomSelect
                        value={String(sidMetadata.currentSubsong)}
                        onChange={(v) => handleSubsongChange(Number(v))}
                        options={Array.from({ length: sidMetadata.subsongs }, (_, i) => ({
                          value: String(i),
                          label: `Subsong ${i + 1}${i === sidMetadata.defaultSubsong ? ' (default)' : ''}`,
                        }))}
                        className="flex-1 text-sm bg-dark-bg border border-accent-primary/40 rounded px-2 py-1 text-text-primary"
                      />
                    )}
                  </div>
                </div>
              )}

              <Button variant="default" onClick={handleEditAsGoatTracker}>Edit as GoatTracker song</Button>

              {/* SID Engine Selector */}
              <div className="bg-dark-bgSecondary/50 border border-dark-border/50 rounded-lg p-3">
                <div className="flex items-center gap-2 mb-2">
                  <Zap className="w-3.5 h-3.5 text-accent-primary/60" />
                  <label className="text-xs text-text-muted font-medium">SID Engine</label>
                </div>
                <CustomSelect
                  value={sidEngine}
                  onChange={(v) => {
                    const engine = v as SIDEngineType;
                    setSidEngine(engine);
                    notify.success(`SID engine changed to ${SID_ENGINES[engine].name}`);
                  }}
                  options={Object.values(SID_ENGINES).map(eng => ({
                    value: eng.id,
                    label: `${eng.name} — ${eng.accuracy}, ${eng.speed} (${eng.size})${eng.features.asidHardware ? ' ★ HW' : ''}`,
                  }))}
                  className="w-full text-sm bg-dark-bg border border-accent-primary/40 rounded px-2 py-1.5 text-text-primary mb-2"
                />
                <p className="text-[10px] text-text-muted/60 leading-tight">
                  {SID_ENGINES[sidEngine].description}
                </p>
                {sidHwMode !== 'off' && !SID_ENGINES[sidEngine].features.asidHardware && (
                  <p className="text-[10px] text-accent-warning leading-tight mt-1">
                    ⚠ Hardware SID output requires jsSID engine. Select jsSID ★ HW above.
                  </p>
                )}
                {sidHwMode !== 'off' && SID_ENGINES[sidEngine].features.asidHardware && (
                  <p className="text-[10px] text-accent-success leading-tight mt-1">
                    ✓ Hardware SID output active via {sidHwMode === 'webusb' ? 'USB-SID-Pico' : 'ASID'}
                  </p>
                )}
              </div>

              {/* SongDB Album/Year Info */}
              {songDBInfo && (songDBInfo.album || songDBInfo.year) && (
                <div className="bg-dark-bgSecondary/50 border border-dark-border/50 rounded-lg p-3 space-y-1.5 text-xs">
                  {songDBInfo.album && (
                    <div className="flex justify-between">
                      <span className="text-text-muted">Album</span>
                      <span className="text-text-primary font-medium truncate ml-3">{songDBInfo.album}</span>
                    </div>
                  )}
                  {songDBInfo.year && (
                    <div className="flex justify-between">
                      <span className="text-text-muted">Year</span>
                      <span className="text-text-primary">{songDBInfo.year}</span>
                    </div>
                  )}
                  {songDBInfo.publishers?.length > 0 && (
                    <div className="flex justify-between">
                      <span className="text-text-muted">Group</span>
                      <span className="text-text-primary truncate ml-3">{songDBInfo.publishers.join(', ')}</span>
                    </div>
                  )}
                </div>
              )}

              {/* File-level Tags */}
              {fileTags.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {fileTags.map(t => (
                    <span key={t.name} className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10px] rounded border ${
                      t.type === 'GENRE' ? 'bg-accent-secondary/30 text-accent-secondary/80 border-accent-secondary/30'
                        : 'bg-accent-success/30 text-accent-success/80 border-accent-success/30'
                    }`}>
                      <Tag className="w-2.5 h-2.5" />{t.name}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Right: Composer Profile Card */}
            <div className="space-y-4">
              {composerLoading ? (
                <div className="flex items-center justify-center py-12 text-text-muted bg-accent-primary/20 border border-accent-primary/20 rounded-lg">
                  <Loader2 className="w-5 h-5 animate-spin mr-2" />
                  <span className="text-sm">Loading composer…</span>
                </div>
              ) : composer ? (
                <>
                  {/* Composer Bio Card */}
                  <div className="bg-accent-primary/30 border border-accent-primary/30 rounded-lg p-4">
                    <div className="flex gap-4">
                      {/* Photo — only shown when available */}
                      {photoUrl && (
                        <div className="shrink-0 w-24 h-24 rounded-lg overflow-hidden bg-accent-primary/30 border border-accent-primary/30">
                          <img
                            src={photoUrl}
                            alt={composer.name}
                            className="w-full h-full object-cover"
                            onError={(e) => { (e.target as HTMLImageElement).parentElement!.style.display = 'none'; }}
                          />
                        </div>
                      )}

                      {/* Bio Info */}
                      <div className="flex-1 min-w-0 space-y-1.5">
                        <h3 className="text-base font-bold text-accent-primary">{composer.name}</h3>
                        {composer.handles.length > 0 && (
                          <p className="text-xs text-accent-primary/70 truncate">
                            aka {composer.handles.join(', ')}
                          </p>
                        )}
                        {composer.country && (
                          <div className="flex items-center gap-1.5 text-xs text-accent-primary/60">
                            <Globe className="w-3 h-3" />
                            <span>{composer.country}</span>
                          </div>
                        )}
                        {(birthYear || deathYear) && (
                          <div className="flex items-center gap-1.5 text-xs text-accent-primary/60">
                            <Calendar className="w-3 h-3" />
                            <span>
                              {birthYear ? `b. ${birthYear}` : ''}
                              {deathYear ? ` — d. ${deathYear}` : ''}
                              {currentAge ? ` (age ${currentAge})` : ''}
                              {deathAge ? ` (age ${deathAge})` : ''}
                            </span>
                          </div>
                        )}
                        {composer.notable && (
                          <div className="flex items-start gap-1.5 text-xs text-accent-warning/80">
                            <Star className="w-3 h-3 mt-0.5 shrink-0" />
                            <span>{composer.notable}</span>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Stats Bar */}
                  <div className="flex items-center gap-4 text-xs text-text-muted px-1">
                    <div className="flex items-center gap-1.5">
                      <Music className="w-3.5 h-3.5 text-accent-primary/60" />
                      <span className="font-medium">{composer.tuneCount} tunes</span>
                    </div>
                    {composer.activeYears.length > 0 && (
                      <div className="flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5 text-accent-primary/60" />
                        <span>{composer.activeYears[0]}–{composer.activeYears[composer.activeYears.length - 1]}</span>
                      </div>
                    )}
                    {composer.csdbId && (
                      <a
                        href={`https://csdb.dk/${composer.csdbType}/?id=${composer.csdbId}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-1 text-accent-primary/80 hover:text-accent-primary ml-auto"
                      >
                        CSDb <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>

                  {/* Genre & Production Tags */}
                  {(genreTags.length > 0 || prodTags.length > 0) && (
                    <div className="flex flex-wrap gap-1.5 px-1">
                      {genreTags.map(t => (
                        <span key={t.name} className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] bg-accent-secondary/30 text-accent-secondary/80 border border-accent-secondary/30 rounded">
                          <Tag className="w-2.5 h-2.5" />{t.name}
                        </span>
                      ))}
                      {prodTags.map(t => (
                        <span key={t.name} className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] bg-accent-success/30 text-accent-success/80 border border-accent-success/30 rounded">
                          {t.name}
                        </span>
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <div className="text-center py-12 text-text-muted text-sm bg-dark-bgSecondary/30 border border-dark-border/30 rounded-lg">
                  <User className="w-8 h-8 mx-auto mb-2 text-text-muted/30" />
                  <p>No composer profile found for "{sidMetadata.author}"</p>
                  <p className="text-xs mt-1 text-text-muted/60">
                    Profile data requires the DeepSID database.
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* ─── YouTube Links ─── */}
          {youtubeLinks.length > 0 && (
            <div className="bg-accent-error/5 border border-accent-error/20 rounded-lg p-4">
              <h4 className="text-xs font-medium text-accent-error/80 flex items-center gap-1.5 mb-3">
                <Youtube className="w-4 h-4" /> YouTube Performances
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {youtubeLinks.map((yt, i) => (
                  <a
                    key={i}
                    href={`https://www.youtube.com/watch?v=${yt.videoId}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-2 px-3 py-2 bg-accent-error/5 border border-accent-error/10 rounded hover:bg-accent-error/10 transition-colors group"
                  >
                    <Play className="w-3.5 h-3.5 text-accent-error group-hover:text-accent-error/80" />
                    <span className="text-xs text-text-secondary group-hover:text-text-primary truncate">
                      {yt.channel || `Performance ${i + 1}`}
                      {yt.subtune > 0 ? ` (sub ${yt.subtune})` : ''}
                    </span>
                    <ExternalLink className="w-3 h-3 text-accent-error/40 ml-auto shrink-0" />
                  </a>
                ))}
              </div>
            </div>
          )}

          {/* ─── Bottom Row: Players + Career + Discography ─── */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">

            {/* Players Used */}
            {composer && composer.players.length > 0 && (
              <div className="bg-dark-bgSecondary/50 border border-dark-border/50 rounded-lg p-4">
                <h4 className="text-xs font-medium text-text-muted flex items-center gap-1.5 mb-3">
                  <Cpu className="w-3.5 h-3.5" /> SID Players Used
                </h4>
                <div className="space-y-1">
                  {composer.players.slice(0, 10).map((p) => (
                    <div key={p.player} className="flex items-center justify-between text-xs">
                      <span className="text-text-primary truncate mr-2">{p.player}</span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <div
                          className="h-1.5 bg-accent-primary/60 rounded-full"
                          style={{ width: `${Math.max(8, (p.cnt / composer.players[0].cnt) * 60)}px` }}
                        />
                        <span className="text-text-muted w-6 text-right font-mono">{p.cnt}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Career / Employment */}
            {composer && composer.employment.length > 0 && (
              <div className="bg-dark-bgSecondary/50 border border-dark-border/50 rounded-lg p-4">
                <h4 className="text-xs font-medium text-text-muted flex items-center gap-1.5 mb-3">
                  <Briefcase className="w-3.5 h-3.5" /> Career
                </h4>
                <div className="space-y-1.5">
                  {composer.employment.map((e, i) => (
                    <div key={i} className="flex items-center justify-between text-xs">
                      <span className="text-text-primary truncate mr-2">{e.company}</span>
                      <span className="text-text-muted shrink-0 font-mono">{e.years}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* External Links */}
            {composer && composer.links.length > 0 && (
              <div className="bg-dark-bgSecondary/50 border border-dark-border/50 rounded-lg p-4">
                <h4 className="text-xs font-medium text-text-muted flex items-center gap-1.5 mb-3">
                  <Globe className="w-3.5 h-3.5" /> Links
                </h4>
                <div className="flex flex-wrap gap-1.5">
                  {composer.links.map((link, i) => (
                    <a
                      key={i}
                      href={link.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2 py-1 text-[10px] bg-accent-primary/20 text-accent-primary/80 border border-accent-primary/30 rounded hover:bg-accent-primary/40 transition-colors"
                    >
                      <ExternalLink className="w-2.5 h-2.5" />{link.name}
                    </a>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* ─── Discography ─── */}
          {tunes.length > 0 && (
            <div className="bg-dark-bgSecondary/50 border border-dark-border/50 rounded-lg p-4">
              <h4 className="text-xs font-medium text-text-muted flex items-center gap-1.5 mb-3">
                <Disc className="w-3.5 h-3.5" /> Discography
                <span className="text-text-muted/60 ml-1">({tunesTotal} tunes)</span>
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-0.5">
                {displayTunes.map((tune) => (
                  <Button variant="ghost" size="sm"
                    key={tune.id}
                    onClick={() => handleLoadTune(tune)}
                    disabled={loadingTuneId !== null}
                    className="flex items-center gap-2 py-1 text-xs hover:bg-accent-primary/20 rounded px-1 transition-colors text-left w-full group"
                  >
                    {loadingTuneId === tune.id ? (
                      <Loader2 className="w-3 h-3 animate-spin text-accent-primary shrink-0" />
                    ) : (
                      <Download className="w-3 h-3 text-accent-primary/0 group-hover:text-accent-primary/80 shrink-0 transition-colors" />
                    )}
                    <span className="text-text-primary truncate flex-1">{tune.filename}</span>
                    {tune.player && (
                      <span className="text-text-muted/60 shrink-0 text-[10px]">{tune.player}</span>
                    )}
                  </Button>
                ))}
              </div>
              {tunes.length > 10 && (
                <Button variant="ghost" size="sm"
                  onClick={() => setShowAllTunes(!showAllTunes)}
                  className="flex items-center gap-1 mt-2 text-xs text-accent-primary hover:text-accent-primary transition-colors"
                >
                  {showAllTunes ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                  {showAllTunes ? 'Show less' : `Show all ${tunes.length} tunes`}
                </Button>
              )}
            </div>
          )}

        </div>
        ) : activeTab === 'scope' ? (
          <SIDScopeTab className="flex-1" />
        ) : activeTab === 'stereo' ? (
          <SIDStereoTab className="flex-1 p-4 overflow-y-auto" />
        ) : activeTab === 'filter' ? (
          <SIDFilterTab className="flex-1 p-4 overflow-y-auto" />
        ) : activeTab === 'visuals' ? (
          <SIDVisualsTab className="flex-1" />
        ) : activeTab === 'stil' ? (
          <SIDSTILTab className="flex-1 p-4 overflow-y-auto" hvscPath={composer?.fullname ? `${composer.fullname}/${sidMetadata.title}.sid` : null} currentSubsong={sidMetadata.currentSubsong} totalSubsongs={sidMetadata.subsongs} />
        ) : activeTab === 'player' ? (
          <SIDPlayerTab className="flex-1 p-4 overflow-y-auto" playerName={fileInfo?.player || null} />
        ) : activeTab === 'csdb' ? (
          <SIDCSDbTab className="flex-1 p-4 overflow-y-auto" csdbId={composer?.csdbId || null} composerName={composer?.name || null} />
        ) : activeTab === 'gb64' ? (
          <SIDGB64Tab className="flex-1 p-4 overflow-y-auto" composerName={composer?.name || null} tuneName={sidMetadata.title || null} />
        ) : activeTab === 'remix' ? (
          <SIDRemixTab className="flex-1 p-4 overflow-y-auto" composerName={composer?.name || null} tuneName={sidMetadata.title || null} />
        ) : activeTab === 'settings' ? (
          <SIDSettingsTab className="flex-1 p-4 overflow-y-auto" />
        ) : activeTab === 'tags' ? (
          <SIDTagsTab className="flex-1 p-4 overflow-y-auto" fileId={fileInfo?.id ?? null} />
        ) : null}
      </div>
    </div>
  );
};
