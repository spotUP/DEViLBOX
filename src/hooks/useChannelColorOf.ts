import { useCallback } from 'react';
import { useMixerStore } from '@stores/useMixerStore';
import { useSettingsStore } from '@stores/useSettingsStore';
import { useThemeStore } from '@stores/useThemeStore';
import { useSongAutoRoles } from '@/hooks/dub/useSongAutoRoles';
import { effectiveChannelColor, fitColorToTheme } from '@stores/instrumentCategoryColors';

export interface ChannelColorLookup {
  /** effectiveChannelColor for (channel index, its own colour): pattern header, grid tint and channel scope trace. */
  colorOf: (idx: number, own?: string | null) => string | undefined;
  /** The same colour for VU meters and labels; undefined while Settings > Channel Colors on Meters and Labels is off. */
  accentOf: (idx: number, own?: string | null) => string | undefined;
  /** accentOf fitted to the theme, for label text that must read on light and dark themes. */
  labelOf: (idx: number, own?: string | null) => string | undefined;
}

/** THE channel colour lookup for components; one resolver (effectiveChannelColor) behind every channel colour. */
export function useChannelColorOf(): ChannelColorLookup {
  const mixerChannels = useMixerStore(s => s.channels);
  const autoRoles = useSongAutoRoles();
  const roleColorsOn = useSettingsStore(s => s.channelRoleColors);
  const accentsOn = useSettingsStore(s => s.channelColorAccents);
  const themeId = useThemeStore(s => s.currentThemeId); // new lookups on a theme switch
  const themeMode = useThemeStore(s => s.themeMode); // and on a dark / light switch
  const getCurrentTheme = useThemeStore(s => s.getCurrentTheme);
  const colorOf = useCallback((idx: number, own?: string | null) =>
    effectiveChannelColor(own, mixerChannels[idx]?.dubRole || autoRoles[idx], roleColorsOn, getCurrentTheme()),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [mixerChannels, autoRoles, roleColorsOn, getCurrentTheme, themeId, themeMode]);
  const accentOf = useCallback((idx: number, own?: string | null) => (accentsOn ? colorOf(idx, own) : undefined), [accentsOn, colorOf]);
  const labelOf = useCallback((idx: number, own?: string | null) => {
    const c = accentOf(idx, own);
    return c ? fitColorToTheme(c, getCurrentTheme())[0] : undefined;
  }, [accentOf, getCurrentTheme]);
  return { colorOf, accentOf, labelOf };
}
