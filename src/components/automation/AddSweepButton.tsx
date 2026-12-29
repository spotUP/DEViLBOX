/**
 * AddSweepButton — "Add Sweep" on a master effect card. Renders nothing for
 * effect types that have no Global-lane parameters yet.
 */

import React, { useState } from 'react';
import { Activity } from 'lucide-react';
import { Button } from '@components/ui/Button';
import { getMasterFxParamDefs } from '@engine/automation/MasterFxAutomationParams';
import type { EffectConfig } from '@typedefs/instrument';
import { SweepDialog } from './SweepDialog';

export interface AddSweepButtonProps {
  effect: EffectConfig;
  /** Phone sheet: a full-width row with the icon first, like the rows around it. */
  row?: boolean;
}

export const AddSweepButton: React.FC<AddSweepButtonProps> = ({ effect, row = false }) => {
  const [open, setOpen] = useState(false);
  if (getMasterFxParamDefs(effect.type).length === 0) return null;
  if (row) {
    return (
      <>
        <Button variant="ghost" size="sm" onClick={() => setOpen(true)} className="w-full min-h-[44px] !justify-start gap-3 px-3 text-[13px] font-normal">
          <Activity size={16} className="text-accent-primary" /> Add a sweep on the automation lane
        </Button>
        {open && <SweepDialog isOpen={open} onClose={() => setOpen(false)} effectId={effect.id} />}
      </>
    );
  }
  return (
    <div className="mx-2 mt-1 flex justify-end">
      <Button variant="ghost" size="sm" onClick={() => setOpen(true)}
        title="Write a sweep for this effect onto the Global automation lane">
        Add Sweep
      </Button>
      {open && <SweepDialog isOpen={open} onClose={() => setOpen(false)} effectId={effect.id} />}
    </div>
  );
};
