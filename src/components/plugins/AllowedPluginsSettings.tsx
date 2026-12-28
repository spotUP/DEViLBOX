/** Settings: the plugin addresses on other servers this person allowed on this device. */
import React from 'react';
import { Button } from '@components/ui/Button';
import { usePluginPermissionStore } from '@stores/usePluginPermissionStore';

export const AllowedPluginsSettings: React.FC = () => {
  const { allowed, revoke } = usePluginPermissionStore();
  return (
    <div className="space-y-2">
      <p className="text-[10px] text-text-muted">
        Plugins from other servers that you allowed on this device. One that is already running stops when you reload the page.
      </p>
      {allowed.length === 0 && <p className="text-[11px] text-text-secondary">No plugins allowed</p>}
      {allowed.map((href) => (
        <div key={href} className="flex items-start justify-between gap-4">
          <span dir="ltr" className="font-mono text-xs text-text-primary break-all min-w-0">{href}</span>
          <Button variant="default" size="sm" className="shrink-0 [@media(pointer:coarse)]:min-h-[44px] [@media(pointer:coarse)]:px-4" onClick={() => revoke(href)} aria-label={`Remove permission for ${href}`}>Remove</Button>
        </div>
      ))}
    </div>
  );
};
