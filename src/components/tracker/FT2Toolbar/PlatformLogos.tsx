/**
 * Logos at the right side of the FT2 toolbar, as tall as the panel: the platform logos of the
 * active look (design card `logo`, e.g. Commodore Amiga + tick-mark), or the animated Up Rough logo
 * for every theme and look that has no system logo of its own (owner 2026-12-20). The DEViLBOX logo
 * is not shown here; it lives in the nav bar, about window, tips / changelog dialog and boot screen.
 *
 * Layout lives in index.css (.ft2-logos): the toolbar's controls keep their full width and the logos
 * get only the room left over, so they shrink and then vanish on a narrow toolbar.
 */
import React from 'react';
import { useThemeStore } from '@stores/useThemeStore';
import { systemLogosOf } from '@stores/formatTheme';
import { UpRoughLogo } from '@components/ui/UpRoughLogo';

export interface PlatformLogosProps {
  /** Toolbar rows the logos span (2 in the normal layout, 1 when only one row shows). */
  rows: 1 | 2;
}

const LOGO_CLASS = 'h-full w-auto min-w-0 max-w-full shrink object-contain object-right';

export const PlatformLogos: React.FC<PlatformLogosProps> = ({ rows }) => {
  const logos = useThemeStore((s) => systemLogosOf(s.getCurrentTheme()));
  return (
    <div className="ft2-logos" style={{ gridRow: `1 / span ${rows}` }}>
      {/* Padding sits inside the absolute box, so the logos get an inset without changing the panel height; the box reaches over the toolbar's right padding (index.css), so this inset is the whole right gap. */}
      <div className={`absolute inset-0 ${rows === 2 ? 'p-2' : 'p-1'} flex items-center justify-end gap-3 overflow-hidden pointer-events-none`}>
        {logos
          ? logos.map((logo) => <img key={logo} src={`/images/platform-logos/${logo}`} alt="" className={LOGO_CLASS} />)
          : <UpRoughLogo className={`${LOGO_CLASS} text-text-primary`} />}
      </div>
    </div>
  );
};
