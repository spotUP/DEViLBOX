/** The knob bank as a row above the status line, and as a column of two by four beside the pads of a phone held sideways. */
import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Knob } from '@/components/controls/Knob';
import { BottomPanelClose } from '@components/ui/BottomPanel';
import { routeParameterToEngine } from '@/midi/performance/parameterRouter';
import { useKnobBank, type KnobBank } from './useKnobBank';

/** A full name that is too long for its place ends in dots. */
const SHORT = '[&_.knob-label]:max-w-[72px] [&_.knob-label]:truncate';

const BankKnobs: React.FC<{ bank: KnobBank }> = ({ bank: { pageKnobs, shownValue, liveKey, setKnobValue, currentInstrument } }) => (
  <>
    {pageKnobs.map((assignment, index: number) => {
      const param = assignment.param || '';
      const currentValue = shownValue(param);
      const isBipolar = param === 'mixer.pan' || param === 'mixer.filterPosition' || param.endsWith('.crossfader');
      return (
        <Knob
          // Another instrument or channel is another knob: it must not start where a lane left this one.
          key={`${param}-${index}-${currentInstrument?.id}-${liveKey(param)}`}
          paramKey={liveKey(param)}
          value={currentValue}
          min={0}
          max={1}
          size="sm"
          label={assignment.label}
          bipolar={isBipolar}
          hideValue
          onChange={(v) => {
            setKnobValue(param, v);
            if (param) routeParameterToEngine(param, v);
          }}
        />
      );
    })}
  </>
);

export const KnobRow: React.FC<{ bank: KnobBank }> = ({ bank }) => {
  const { showPageNav, pageLabel, effectivePage, effectiveTotalPages, handlePrevPage, handleNextPage } = bank;
  return (
    /* Phone (under 640 px): eight 40 px knobs do not fit one row, so four by two between two
       44 px page buttons, the page name on a line above. From 640 px: the one row as before. */
    <div data-knob-row className={`bg-dark-bgTertiary border-t border-dark-border px-1 py-1 grid ${showPageNav ? 'grid-cols-[44px_minmax(0,1fr)_44px]' : 'grid-cols-1'} gap-x-1 gap-y-0.5 sm:px-4 sm:py-2 sm:flex sm:items-center sm:gap-2`}>
      {/* Page nav left */}
      {showPageNav && (
        <button
          onClick={handlePrevPage}
          className="row-span-2 min-w-[44px] min-h-[44px] flex items-center justify-center sm:min-w-0 sm:min-h-0 sm:block sm:p-1 text-text-muted hover:text-accent-primary transition-colors"
          title="Previous page"
        >
          <ChevronLeft size={14} />
        </button>
      )}

      {/* Context label — shows page name for curated banks */}
      <div className={`${showPageNav ? 'col-start-2 ' : ''}row-start-1 text-[10px] text-center truncate sm:text-left sm:text-[9px] sm:font-bold text-text-muted sm:uppercase sm:tracking-widest sm:overflow-visible whitespace-nowrap sm:min-w-[60px]`}>
        {pageLabel}
        {showPageNav && <span className="sm:hidden font-mono"> {effectivePage + 1}/{effectiveTotalPages}</span>}
      </div>

      {/* Knobs */}
      <div className={`${showPageNav ? 'col-start-2 ' : ''}row-start-2 grid grid-cols-4 gap-x-1 gap-y-1 sm:grid-cols-8 sm:gap-3 flex-1 ${SHORT}`}>
        <BankKnobs bank={bank} />
      </div>

      {/* Page nav right + page indicator */}
      {showPageNav && (
        <div className="col-start-3 row-start-1 row-span-2 flex items-stretch sm:items-center gap-1">
          <span className="hidden sm:inline text-[9px] text-text-muted font-mono whitespace-nowrap">
            {effectivePage + 1}/{effectiveTotalPages}
          </span>
          <button
            onClick={handleNextPage}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center sm:min-w-0 sm:min-h-0 sm:block sm:p-1 text-text-muted hover:text-accent-primary transition-colors"
            title="Next page"
          >
            <ChevronRight size={14} />
          </button>
        </div>
      )}
      {/* A phone closes it with the status bar button: the two-row grid has no cell for this. */}
      <BottomPanelClose panel="knobs" title="the knob bank" className="max-sm:hidden" />
    </div>
  );
};

/** Beside the pads. Nothing to turn (no instrument with knobs, no effect): no column, the pads take the width. */
export const KnobColumn: React.FC = () => {
  const bank = useKnobBank();
  if (bank.hasMK2 || bank.contextKnobs.length === 0) return null;
  const page = (label: string, onClick: () => void, icon: React.ReactNode) => (
    <button type="button" data-ui="button" aria-label={label} onClick={onClick}
      className="flex h-11 w-11 shrink-0 items-center justify-center text-text-muted">{icon}</button>
  );
  return (
    <div data-knob-column className="flex w-[148px] shrink-0 flex-col border-l border-dark-border bg-dark-bgSecondary">
      <div className={`flex shrink-0 items-center ${bank.showPageNav ? 'h-11' : 'h-6'}`}>
        {bank.showPageNav && page('Previous knobs', bank.handlePrevPage, <ChevronLeft size={16} />)}
        <span className="min-w-0 flex-1 truncate text-center text-[10px] text-text-muted">{bank.pageLabel}</span>
        {bank.showPageNav && page('Next knobs', bank.handleNextPage, <ChevronRight size={16} />)}
      </div>
      <div className={`grid min-h-0 flex-1 auto-rows-min grid-cols-2 content-evenly justify-items-center ${SHORT}`}>
        <BankKnobs bank={bank} />
      </div>
    </div>
  );
};
