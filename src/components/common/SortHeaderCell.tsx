/**
 * SortHeaderCell - one clickable column header of a sortable file / track list.
 * Click sorts by the column; clicking the active column flips the direction.
 */

import React from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { Button } from '@components/ui/Button';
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
  return (
    <Button
      variant="ghost"
      size="icon"
      onClick={() => onSort(toggleSort(sort, column))}
      aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
      title={`Sort by ${label}`}
      className={`${className} !gap-0.5 !p-0 min-w-0 text-[10px] font-mono font-normal ${align === 'right' ? '!justify-end' : '!justify-start'} ${
        active ? 'text-accent-primary' : 'text-text-muted hover:text-text-primary'
      }`}
    >
      <span className="truncate">{label}</span>
      {active && <Icon size={10} className="flex-shrink-0" />}
    </Button>
  );
}
