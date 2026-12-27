/**
 * The Up Rough Ting logo: the Up Rough logo with "ting" in a dry brush script over its lower right (version A, chosen
 * by the owner 2026-12-26). Still, no animation. Works as an element of its own and inside a drawn front (a nested svg:
 * pass x, y, width, height). The logo takes the text colour, "ting" the primary accent; a drawn front that keeps its
 * own print colours passes `ink` and `accent`. Sources: thoughts/shared/design/up-rough-ting-logo/.
 */
import React, { useId } from 'react';
import { UP_ROUGH_TING_LOGO_MARKUP, UP_ROUGH_TING_LOGO_VIEW_BOX } from './upRoughTingLogoSvg';

export interface UpRoughTingLogoProps {
  className?: string;
  x?: number;
  y?: number;
  width?: number | string;
  height?: number | string;
  /** colour of the logo; default: the text colour around it */
  ink?: string;
  /** colour of "ting"; default: the primary accent of the theme */
  accent?: string;
}

/** Width over height of the logo, for a caller that places it by width. */
export const UP_ROUGH_TING_LOGO_RATIO = 596 / 239;

export const UpRoughTingLogo: React.FC<UpRoughTingLogoProps> = ({ className, ink, accent = 'var(--color-accent)', ...place }) => {
  // two logos on one page must not share the ids of the mask and the path
  const id = `urt${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const html = UP_ROUGH_TING_LOGO_MARKUP.replaceAll('@ID@', id).replace('@ACCENT@', accent);
  return (
    <svg
      {...place} viewBox={UP_ROUGH_TING_LOGO_VIEW_BOX} role="img" aria-label="Up Rough Ting" className={className}
      style={ink ? { color: ink } : undefined} dangerouslySetInnerHTML={{ __html: html }}
    />
  );
};
