import React, { useState, useEffect } from 'react';
import { Lightbulb, ChevronLeft, ChevronRight, X, Info, Sparkles, History } from 'lucide-react';
import { DEVILBOX_TIPS } from '../../constants/tips';
import { CHANGELOG, CURRENT_VERSION, BUILD_NUMBER, type ChangelogEntry } from '@generated/changelog';
import { useThemeStore } from '@stores';
import { Toggle } from '@components/controls/Toggle';
import { useSettingsStore } from '@stores/useSettingsStore';
import { useModalClose } from '@hooks/useDialogKeyboard';

import { Button } from '../ui/Button';
const SEEN_VERSION_KEY = 'devilbox-seen-version';

interface TipOfTheDayProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: 'tips' | 'changelog';
}

const ChangeTypeLabel: React.FC<{ type: 'feature' | 'fix' | 'improvement' }> = ({ type }) => {
  const labels = {
    feature: 'New',
    fix: 'Fix',
    improvement: 'Improved',
  };
  const colors = {
    feature: 'bg-accent-success/20 text-accent-success',
    fix: 'bg-accent-warning/20 text-accent-warning',
    improvement: 'bg-accent-primary/20 text-accent-primary',
  };
  return (
    <span className={`px-1.5 py-0.5 text-[10px] font-bold rounded ${colors[type]}`}>
      {labels[type]}
    </span>
  );
};

const VersionEntry: React.FC<{ entry: ChangelogEntry; isLatest: boolean }> = ({ entry, isLatest }) => {
  return (
    <div className={`px-5 py-4 border-b border-dark-border last:border-b-0 ${isLatest ? 'bg-accent-primary/5' : ''}`}>
      <div className="flex items-center gap-2 mb-3">
        <span className={`font-bold ${isLatest ? 'text-accent-primary' : 'text-text-primary'}`}>
          v{entry.version}
        </span>
        <span className="text-xs text-text-muted">{entry.date}</span>
        {isLatest && (
          <span className="px-2 py-0.5 text-[10px] font-bold bg-accent-primary text-dark-bg rounded-full">
            LATEST
          </span>
        )}
      </div>
      <ul className="space-y-2">
        {entry.changes.map((change, idx) => (
          <li key={idx} className="flex items-start gap-2 text-sm">
            <ChangeTypeLabel type={change.type} />
            <span className="text-text-secondary">{change.description}</span>
          </li>
        ))}
      </ul>
    </div>
  );
};

export const TipOfTheDay: React.FC<TipOfTheDayProps> = ({ isOpen, onClose, initialTab = 'tips' }) => {
  const [activeTab, setActiveTab] = useState<'tips' | 'changelog'>(initialTab);
  const [currentTipIndex, setCurrentTipIndex] = useState(0);

  const { getCurrentTheme } = useThemeStore();

  // Sync activeTab with initialTab when opened
  useEffect(() => {
    if (isOpen) {
      requestAnimationFrame(() => setActiveTab(initialTab));
      // Mark version as seen when opened
      localStorage.setItem(SEEN_VERSION_KEY, BUILD_NUMBER);
    }
  }, [isOpen, initialTab]);

  // Pick a random tip when opened if not already set
  useEffect(() => {
    if (isOpen) {
      requestAnimationFrame(() => setCurrentTipIndex(Math.floor(Math.random() * DEVILBOX_TIPS.length)));
    }
  }, [isOpen]);

  const handleNext = () => {
    setCurrentTipIndex((prev) => (prev + 1) % DEVILBOX_TIPS.length);
  };

  const handlePrev = () => {
    setCurrentTipIndex((prev) => (prev - 1 + DEVILBOX_TIPS.length) % DEVILBOX_TIPS.length);
  };

  // Use standard modal close hook for Enter/Escape
  const welcomeDialogEnabled = useSettingsStore((s) => s.welcomeDialogEnabled);
  const setWelcomeDialogEnabled = useSettingsStore((s) => s.setWelcomeDialogEnabled);

  useModalClose({ isOpen, onClose });
  
  // Arrow keys for tip navigation
  useEffect(() => {
    if (!isOpen) return;
    const handleArrows = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handlePrev();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleNext();
      }
    };
    document.addEventListener('keydown', handleArrows);
    return () => document.removeEventListener('keydown', handleArrows);
  }, [isOpen, handlePrev, handleNext]);

  if (!isOpen) return null;

  const tip = DEVILBOX_TIPS[currentTipIndex];
  const accentColor = getCurrentTheme().colors.accent;

  return (
    <div className="fixed inset-0 bg-dark-bg/80 flex items-center justify-center z-[100] p-4 backdrop-blur-sm">
      <div 
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        className={`max-w-xl w-full rounded-xl border-2 shadow-2xl overflow-hidden transition-all animate-in zoom-in-95 duration-200 outline-none
          bg-dark-bg border-accent-primary/50
        `}
      >
        {/* Header */}
        <div className={`px-6 py-4 flex items-center justify-between
          bg-dark-bgSecondary
        `}>
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-accent-primary/20 text-text-primary">
              {activeTab === 'tips' ? <Lightbulb size={20} /> : <Sparkles size={20} />}
            </div>
            <div>
              <h2 className="font-bold text-lg tracking-tight text-text-primary uppercase">
                {activeTab === 'tips' ? 'Tip of the Day' : "What's New"}
              </h2>
              <p className="text-[10px] text-text-muted uppercase tracking-widest">DEViLBOX v{CURRENT_VERSION}</p>
            </div>
          </div>
          <Button variant="ghost" size="sm" 
            onClick={onClose}
            className="text-text-muted hover:text-text-primary transition-colors p-1"
          >
            <X size={20} />
          </Button>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-dark-border bg-dark-bg/20">
          <Button variant="default" size="sm"
            onClick={() => setActiveTab('tips')}
            className={`flex-1 py-3 text-xs uppercase tracking-wider transition-all flex items-center justify-center gap-2
              ${activeTab === 'tips' 
                ? `bg-dark-bgHover border-b-2` 
                : 'text-text-muted hover:text-text-secondary'
              }
            `}
            style={activeTab === 'tips' ? { color: accentColor, borderColor: accentColor } : undefined}
          >
            <Lightbulb size={14} />
            Tips
          </Button>
          <Button variant="default" size="sm"
            onClick={() => setActiveTab('changelog')}
            className={`flex-1 py-3 text-xs uppercase tracking-wider transition-all flex items-center justify-center gap-2
              ${activeTab === 'changelog' 
                ? `bg-dark-bgHover border-b-2` 
                : 'text-text-muted hover:text-text-secondary'
              }
            `}
            style={activeTab === 'changelog' ? { color: accentColor, borderColor: accentColor } : undefined}
          >
            <History size={14} />
            Changelog
          </Button>
        </div>

        {/* Content — fixed height so tabs don't cause dialog resize on iOS */}
        <div className="h-[300px] overflow-y-auto scrollbar-modern bg-dark-bg/10">
          {activeTab === 'tips' ? (
            <div className="h-full p-8 flex flex-col items-center justify-center text-center space-y-6">
              <div
                className="w-16 h-16 rounded-full flex items-center justify-center mb-2 text-text-primary"
                style={{ backgroundColor: `${accentColor}1a` }}
              >
                <Info size={32} />
              </div>
              
              <div className="space-y-2">
                <h3 className="text-xl font-bold text-text-primary" style={{ color: accentColor }}>
                  {tip.title}
                </h3>
                <p className="text-text-secondary leading-relaxed text-sm">
                  {tip.content}
                </p>
              </div>

              <div className={`text-[10px] font-bold uppercase tracking-[0.2em] px-3 py-1 rounded-full
                bg-accent-primary/10 text-accent-primary
              `}>
                Category: {tip.category}
              </div>
            </div>
          ) : (
            <div className="flex flex-col">
              {CHANGELOG.slice(0, 5).map((entry, idx) => (
                <VersionEntry key={entry.version} entry={entry} isLatest={idx === 0} />
              ))}
            </div>
          )}
        </div>

        {/* Navigation */}
        <div className="px-6 py-4 flex items-center justify-between border-t border-dark-border bg-dark-bg/20">
          {activeTab === 'tips' ? (
            <div className="flex gap-2">
              <Button variant="default" size="sm" 
                onClick={handlePrev}
                className="p-2 rounded-lg bg-dark-bgTertiary hover:bg-dark-bgHover text-text-primary transition-colors"
                title="Previous Tip"
              >
                <ChevronLeft size={20} />
              </Button>
              <Button variant="default" size="sm" 
                onClick={handleNext}
                className="p-2 rounded-lg bg-dark-bgTertiary hover:bg-dark-bgHover text-text-primary transition-colors"
                title="Next Tip"
              >
                <ChevronRight size={20} />
              </Button>
            </div>
          ) : (
            <div className="flex items-center gap-2 text-text-muted italic text-xs">
              Showing recent updates
            </div>
          )}

        </div>

        {/* Footer Action */}
        <div className="p-4 bg-dark-bg/40 flex flex-col items-center gap-3">
          <div className="flex items-center gap-2">
            <span className="text-xs text-text-secondary">Do not show this again</span>
            <Toggle
              label="Do not show this again"
              hideLabel
              value={!welcomeDialogEnabled}
              onChange={(v) => setWelcomeDialogEnabled(!v)}
              size="sm"
            />
          </div>
          <Button variant="primary" size="sm" 
            onClick={onClose}
            className="w-full py-3 rounded-lg text-sm transition-all uppercase tracking-widest bg-accent-primary text-dark-bg hover:opacity-90"
          >
            Start Jamming!
          </Button>
        </div>
      </div>
    </div>
  );
};

