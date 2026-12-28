/** Shown in the panel of a WAM instrument or effect whose plugin was not loaded: why, and the button to decide. */
import React from 'react';
import { ShieldAlert } from 'lucide-react';
import { Button } from '@components/ui/Button';
import { usePluginPermissionStore } from '@stores/usePluginPermissionStore';
import { usePluginLoadState } from './usePluginLoadState';

interface PluginPermissionNoticeProps {
  moduleUrl: string;
  /** What is heard while the plugin is not loaded. */
  meanwhile: string;
}

export const PluginPermissionNotice: React.FC<PluginPermissionNoticeProps> = ({ moduleUrl, meanwhile }) => {
  const { address, state } = usePluginLoadState(moduleUrl);
  if (state === 'load') return null;
  return (
    <div role="status" className="bg-accent-warning/10 border border-accent-warning/30 rounded-lg p-3 flex items-start gap-3">
      <ShieldAlert size={16} className="text-accent-warning flex-shrink-0 mt-0.5" />
      <div className="flex-1 min-w-0 space-y-2">
        <p className="text-[11px] text-text-primary">Plugin not loaded</p>
        <p className="text-[11px] text-text-secondary break-words">
          {address.kind === 'refused'
            ? `${address.reason} ${meanwhile}`
            : `This plugin comes from another server and needs your permission first. ${meanwhile}`}
        </p>
        {address.kind !== 'refused' && (
          <Button variant="default" size="sm" className="[@media(pointer:coarse)]:min-h-[44px] [@media(pointer:coarse)]:px-4" onClick={() => usePluginPermissionStore.getState().decide(moduleUrl)}>
            Review Plugin
          </Button>
        )}
      </div>
    </div>
  );
};
