/**
 * A part of the phone's Instruments page that takes the whole page for a while: the instrument list, the synth
 * browser. A title row with a back arrow, then the content (owner 2027-01-01: "full page with a back arrow, not a
 * sheet"). It lies inside the page's own box, so the bar of the views stays on screen and in use.
 */
import React from 'react';
import { ArrowLeft } from 'lucide-react';
import { Button } from '@components/ui/Button';

export const PhoneSubPage: React.FC<{ title: string; onBack: () => void; children: React.ReactNode }> = ({ title, onBack, children }) => (
  <div data-phone-sub-page={title} role="region" aria-label={title} className="absolute inset-0 z-40 flex flex-col bg-dark-bg">
    <div className="shrink-0 flex items-center gap-1 px-1 py-1 border-b border-dark-border bg-dark-bgSecondary">
      <Button variant="ghost" size="sm" onClick={onBack} title="Back to the sound" aria-label="Back" className="h-11 w-11 !p-0 justify-center shrink-0">
        <ArrowLeft size={20} />
      </Button>
      <h2 className="min-w-0 flex-1 truncate text-xs font-medium text-text-primary">{title}</h2>
    </div>
    <div className="min-h-0 flex-1 overflow-hidden">{children}</div>
  </div>
);
