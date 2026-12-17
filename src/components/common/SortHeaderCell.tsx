/**
 * SortHeaderCell - one clickable column header of a sortable file / track list.
 * Click sorts by the column; clicking the active column flips the direction.
 */

import React from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { toggleSort, type SortState } from '@/lib/file/sortEntries';

export interface SortHeaderCellProps<K extends string> {
  column: K;
  label: string;
  sort: SortState<K>;
  onSort: (next: SortState<K>) => void;
  /** Width / alignment classes for the cell, matching the row cells below. */
  className?: string;
  align?: 'left' | 'right';
}

export function SortHeaderCell<K extends string>({ column, label, sort, onSort, className = '', align = 'left' }: SortHeaderCellProps<K>): React.ReactElement {
  const active = sort.key === column;
  const Icon = sort.dir === 'asc' ? ChevronUp : ChevronDown;
  // Plain button, not the design-system Button: a table header needs no padding, height, background
  // or hover block, and every Button size/variant adds those, so it could only be undone with `!` overrides.
  return (
    <button
      type="button"
      onClick={() => onSort(toggleSort(sort, column))}
      aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
      title={`Sort by ${label}`}
      className={`${className} flex-shrink-0 min-w-0 flex items-center gap-0.5 bg-transparent border-0 p-0 text-[10px] font-mono font-normal cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-accent-primary rounded-sm ${
        align === 'right' ? 'justify-end text-right' : 'justify-start text-left'
      } ${active ? 'text-accent-primary' : 'text-text-muted hover:text-text-secondary'}`}
    >
      <span className="truncate">{label}</span>
      {active && <Icon size={10} className="flex-shrink-0" />}
    </button>
  );
}
