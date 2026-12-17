/**
 * TabStrip - one segmented row of tab buttons (role=tablist). Shared by the DJ deck panel
 * tabs and the deck FX pad pages, so a tab looks and behaves one way.
 * Wraps rather than overflows: a long strip never widens its container.
 */

export interface TabStripTab<Id extends string> {
  id: Id;
  label: string;
  title?: string;
}

export interface TabStripProps<Id extends string> {
  tabs: ReadonlyArray<TabStripTab<Id>>;
  active: Id;
  onChange: (id: Id) => void;
  ariaLabel: string;
  className?: string;
  /** Tighter tab padding, for a strip that must stay on one row in a narrow column. */
  dense?: boolean;
  /** Minimum tab height in px (a touch target on a coarse pointer). */
  tabHeight?: number;
}

export function TabStrip<Id extends string>({ tabs, active, onChange, ariaLabel, className = '', dense = false, tabHeight }: TabStripProps<Id>) {
  return (
    <div role="tablist" aria-label={ariaLabel} className={`flex flex-wrap items-stretch min-w-0 rounded border border-dark-borderLight bg-dark-bg overflow-hidden ${className}`}>
      {tabs.map((tab) => {
        const selected = tab.id === active;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={selected}
            onClick={() => onChange(tab.id)}
            title={tab.title}
            style={tabHeight ? { minHeight: tabHeight } : undefined}
            className={`flex-1 whitespace-nowrap ${dense ? 'px-1' : 'px-2.5'} min-h-[22px] text-[11px] border-r border-dark-borderLight last:border-r-0 transition-colors ${
              selected ? 'bg-dark-bgActive text-text-primary' : 'text-text-secondary hover:text-text-primary'
            }`}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}
