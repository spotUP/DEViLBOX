/**
 * AddSweepButton — "Add Sweep" on a master effect card. Renders nothing for
 * effect types that have no Global-lane parameters yet.
 */

import React, { useState } from 'react';
import { Button } from '@components/ui/Button';
import { getMasterFxParamDefs } from '@engine/automation/MasterFxAutomationParams';
import type { EffectConfig } from '@typedefs/instrument';
import { SweepDialog } from './SweepDialog';

export interface AddSweepButtonProps {
  effect: EffectConfig;
}

export const AddSweepButton: React.FC<AddSweepButtonProps> = ({ effect }) => {
  const [open, setOpen] = useState(false);
  if (getMasterFxParamDefs(effect.type).length === 0) return null;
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
