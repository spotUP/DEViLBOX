/** The line under every lemus editor: where the source is offered (AGPL-3.0), and that the maker has no part in it. */
import React from 'react';
import { DEVILBOX_SOURCE_URL, LEMUS_SOURCE_URL } from '@/packages/lemus-shared/source';

const LINK = 'text-accent-primary underline';

export const LemusCredit: React.FC<{ unit: string; maker: string }> = ({ unit, maker }) => (
  <p className="text-[10px] text-text-muted">
    {unit} circuit emulation from the{' '}
    <a className={LINK} href={LEMUS_SOURCE_URL} target="_blank" rel="noreferrer">lemus source</a>, licence AGPL-3.0.
    DEViLBOX runs it unchanged; the source of DEViLBOX is open too:{' '}
    <a className={LINK} href={DEVILBOX_SOURCE_URL} target="_blank" rel="noreferrer">DEViLBOX source</a>.
    Not affiliated with {maker}.
  </p>
);
