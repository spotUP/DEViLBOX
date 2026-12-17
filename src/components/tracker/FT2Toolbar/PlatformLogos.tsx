/**
 * Platform logos of the active format look (design card `logo`, e.g. Commodore Amiga + tick-mark),
 * at the right side of the FT2 toolbar, as tall as the panel.
 *
 * Layout lives in index.css (.ft2-logos): the toolbar's controls keep their full width and the logos
 * get only the room left over, so they shrink and then vanish on a narrow toolbar.
 * Nothing renders in the default look or for a look without a logo.
 */
import React from 'react';
import { useThemeStore, isDefaultLook } from '@stores/useThemeStore';

export interface PlatformLogosProps {
  /** Toolbar rows the logos span (2 in the normal layout, 1 when only one row shows). */
  rows: 1 | 2;
}

export const PlatformLogos: React.FC<PlatformLogosProps> = ({ rows }) => {
  const logos = useThemeStore((s) => (isDefaultLook(s) ? undefined : s.getCurrentTheme().layers?.logos));
  if (!logos?.length) return null;
  return (
    <div className="ft2-logos" style={{ gridRow: `1 / span ${rows}` }}>
      {/* Padding sits inside the absolute box, so the logos get an inset without changing the panel height; the box reaches over the toolbar's right padding (index.css), so this inset is the whole right gap. */}
      <div className={`absolute inset-0 ${rows === 2 ? 'p-2' : 'p-1'} flex items-center justify-end gap-3 overflow-hidden pointer-events-none`}>
        {logos.map((logo) => (
          <img key={logo} src={`/images/platform-logos/${logo}`} alt="" className="h-full w-auto min-w-0 max-w-full shrink object-contain object-right" />
        ))}
      </div>
    </div>
  );
};
