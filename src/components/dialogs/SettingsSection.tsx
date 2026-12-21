/**
 * SettingsSection - a Settings dialog section that hides itself while the search
 * query excludes it. The set of visible ids is computed once in SettingsModal
 * (filterSettingsEntries) and shared through this context.
 */
import React, { createContext, useContext } from 'react';

/** null = no active query, every section is visible. */
export const SettingsVisibleSectionsContext = createContext<ReadonlySet<string> | null>(null);

export interface SettingsSectionProps {
  /** Id from SETTINGS_SEARCH_INDEX. */
  id: string;
  /** Section heading. */
  title?: string;
  children: React.ReactNode;
}

export const SettingsSection: React.FC<SettingsSectionProps> = ({ id, title, children }) => {
  const visible = useContext(SettingsVisibleSectionsContext);
  if (visible && !visible.has(id)) return null;
  return (
    <section className="space-y-3">
      {title && <h3 className="text-[11px] font-medium text-text-secondary border-b border-dark-border pb-1">{title}</h3>}
      {children}
    </section>
  );
};

export interface SettingRowProps {
  label: string;
  description?: React.ReactNode;
  /** The control, on the right. */
  children?: React.ReactNode;
}

/** The one row pattern of the Settings dialog: label (and description) left, control right. */
export const SettingRow: React.FC<SettingRowProps> = ({ label, description, children }) => (
  <div className="flex items-center justify-between gap-4">
    <div className="flex flex-col min-w-0">
      <span className="text-[11px] text-text-primary">{label}</span>
      {description && <span className="text-[10px] text-text-muted">{description}</span>}
    </div>
    <div className="flex items-center gap-2 shrink-0">{children}</div>
  </div>
);
