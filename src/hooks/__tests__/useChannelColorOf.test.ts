/** Channel Colors on Scopes, Meters and Labels: off = scopes, meters and labels get no channel colour (theme colours); on = the channel colour, labels theme-fitted. */
import { describe, it, expect, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useChannelColorOf } from '../useChannelColorOf';
import { useSettingsStore } from '@stores/useSettingsStore';
import { useThemeStore } from '@stores/useThemeStore';
import { fitColorToTheme } from '@stores/instrumentCategoryColors';

describe('useChannelColorOf', () => {
  afterEach(() => { act(() => useSettingsStore.getState().setChannelColorAccents(false)); });

  it('off by default: header colour stays, scopes/meters/labels get none', () => {
    const { result } = renderHook(() => useChannelColorOf());
    expect(useSettingsStore.getState().channelColorAccents).toBe(false);
    expect(result.current.colorOf(0, '#ff0000')).toBe('#ff0000');
    expect(result.current.accentOf(0, '#ff0000')).toBeUndefined();
    expect(result.current.labelOf(0, '#ff0000')).toBeUndefined();
  });

  it('on: accent is the channel colour, label is it fitted to the theme', () => {
    const { result } = renderHook(() => useChannelColorOf());
    act(() => useSettingsStore.getState().setChannelColorAccents(true));
    expect(result.current.accentOf(0, '#ff0000')).toBe('#ff0000');
    expect(result.current.labelOf(0, '#ff0000')).toBe(fitColorToTheme('#ff0000', useThemeStore.getState().getCurrentTheme())[0]);
    expect(result.current.accentOf(1, null)).toBeUndefined(); // no own colour, roles off: theme colours
  });
});
