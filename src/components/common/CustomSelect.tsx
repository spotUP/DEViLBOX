/**
 * CustomSelect — Drop-in replacement for native <select> using DropdownButton + ContextMenu.
 *
 * Supports flat options, grouped options (optgroups rendered as submenus, nestable),
 * and auto-sizes the trigger button to the selected label.
 */

import React, { useMemo } from 'react';
import { ChevronDown } from 'lucide-react';
import { twMerge } from 'tailwind-merge';
import { DropdownButton, type MenuItemType } from './ContextMenu';

/* ── Public types ───────────────────────────────────────────────────────── */

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectOptionGroup {
  label: string;
  /** Options or nested groups (nested groups render as nested submenus). */
  options: (SelectOption | SelectOptionGroup)[];
}

export type SelectOptions = (SelectOption | SelectOptionGroup)[];

export interface CustomSelectProps {
  /** Currently selected value */
  value: string;
  /** Called with the new value when user picks an option */
  onChange: (value: string) => void;
  /** Flat or grouped options */
  options: SelectOptions;
  /** Placeholder when no value matches */
  placeholder?: string;
  /** Extra classes on the trigger button */
  className?: string;
  /** Inline styles on the trigger button */
  style?: React.CSSProperties;
  /** Disable the selector */
  disabled?: boolean;
  /** Tooltip title */
  title?: string;
  /** Custom z-index for dropdown menu (default: 100) */
  zIndex?: number;
  /** Inline label shown before the value inside the trigger, e.g. "View" renders "View: Full" */
  prefix?: string;
}

/* ── Helpers ────────────────────────────────────────────────────────────── */

function isGroup(opt: SelectOption | SelectOptionGroup): opt is SelectOptionGroup {
  return 'options' in opt;
}

function findLabel(options: SelectOptions, value: string): string | undefined {
  for (const opt of options) {
    if (isGroup(opt)) {
      const found = findLabel(opt.options, value);
      if (found !== undefined) return found;
    } else if (opt.value === value) {
      return opt.label;
    }
  }
  return undefined;
}

/* ── Component ──────────────────────────────────────────────────────────── */

export const CustomSelect: React.FC<CustomSelectProps> = ({
  value,
  onChange,
  options,
  placeholder = 'Select…',
  className,
  style,
  disabled = false,
  title,
  zIndex,
  prefix,
}) => {
  const menuItems = useMemo<MenuItemType[]>(() => {
    const toItems = (opts: SelectOptions, path: string): MenuItemType[] => opts.map((opt, i) => {
      if (isGroup(opt)) {
        const id = `${path}group:${opt.label}:${i}`;
        return { id, label: opt.label, submenu: toItems(opt.options, `${id}/`) };
      }
      return {
        id: opt.value,
        label: opt.label,
        radio: true,
        checked: opt.value === value,
        disabled: opt.disabled,
        onClick: () => onChange(opt.value),
      };
    });
    return toItems(options, '');
  }, [options, value, onChange]);

  const selectedLabel = useMemo(
    () => findLabel(options, value) ?? placeholder,
    [options, value, placeholder],
  );

  const defaultClassName =
    'h-6 pl-2 pr-1.5 whitespace-nowrap bg-dark-bgTertiary text-text-primary text-[11px] border border-dark-borderLight rounded cursor-pointer hover:bg-dark-bgHover transition-colors';

  return (
    <DropdownButton
      dataUi="select"
      items={menuItems}
      // A caller className replaces the look but keeps the inset: native <select> had its own padding, the button has none.
      className={className ? twMerge('pl-2 pr-1.5', className) : defaultClassName}
      style={style}
      disabled={disabled}
      zIndex={zIndex}
    >
      {/* max-w-full + truncate: in a box narrower than the label (bitmap faces are about twice as wide) the label ends
          in an ellipsis inside the box and the arrow stays, instead of running over the edge and the neighbour. */}
      <span className="inline-flex max-w-full items-center gap-1 whitespace-nowrap" title={title}>
        {prefix && <span className="shrink-0 text-text-muted">{prefix}:</span>}
        <span className="truncate">{selectedLabel}</span>
        <ChevronDown size={12} className="text-text-secondary shrink-0" aria-hidden />
      </span>
    </DropdownButton>
  );
};
