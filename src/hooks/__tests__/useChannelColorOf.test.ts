/** Channel Colors on Meters and Labels: off = meters and labels get no channel colour (theme colours); on = the channel colour, labels theme-fitted. Scopes always take colorOf. */
import { describe, it, expect, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useChannelColorOf } from '../useChannelColorOf';
import { useSettingsStore } from '@stores/useSettingsStore';
import { useThemeStore } from '@stores/useThemeStore';
import { fitColorToTheme } from '@stores/instrumentCategoryColors';
import { channelScopeColor } from '@components/tracker/channelScopeSource';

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

describe('channel scope colour', () => {
  it('a coloured channel scope draws in its header colour with Channel Colors on Meters and Labels off, also under a format look', () => {
    const { result } = renderHook(() => useChannelColorOf());
    expect(useSettingsStore.getState().channelColorAccents).toBe(false);
    expect(channelScopeColor(result.current.colorOf(0, '#ff0000'), '#55aa55', '#0000ff')).toBe('#ff0000');
    expect(channelScopeColor(result.current.colorOf(1, null), '#55aa55', '#0000ff')).toBe('#55aa55'); // uncoloured: format look trace
    expect(channelScopeColor(result.current.colorOf(1, null), undefined, '#0000ff')).toBe('#0000ff'); // else theme accent
  });
});
