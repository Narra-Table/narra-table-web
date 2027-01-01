/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppearanceSettings } from './AppearanceSettings';
import { BehaviorSettings } from './BehaviorSettings';
import { SettingsSurface } from './SettingsSurface';

afterEach(cleanup);

describe('BehaviorSettings & AppearanceSettings', () => {
  it('aligns and toggles the edge auto-scroll and auto bracket OOC switches', () => {
    const onEdgeChange = vi.fn();
    const onAutoBracketChange = vi.fn();
    const { rerender } = render(
      <BehaviorSettings
        edgeAutoScroll={false}
        onEdgeAutoScrollChange={onEdgeChange}
        autoBracketOoc
        onAutoBracketOocChange={onAutoBracketChange}
      />,
    );
    expect(screen.getByRole('heading', { name: '交互' })).toBeDefined();

    const control = screen.getByRole('switch', { name: '边缘自动滚动' });
    const thumb = control.firstElementChild;

    expect(thumb?.className).toContain('left-0');
    expect(thumb?.className).toContain('translate-x-1');
    fireEvent.click(control);
    expect(onEdgeChange).toHaveBeenCalledWith(true);

    const oocSwitch = screen.getByRole('switch', { name: '输入括号自动切换场外' });
    expect(oocSwitch.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(oocSwitch);
    expect(onAutoBracketChange).toHaveBeenCalledWith(false);

    rerender(
      <BehaviorSettings
        edgeAutoScroll
        onEdgeAutoScrollChange={onEdgeChange}
        autoBracketOoc={false}
        onAutoBracketOocChange={onAutoBracketChange}
      />,
    );
    expect(control.firstElementChild?.className).toContain('translate-x-6');
    expect(oocSwitch.getAttribute('aria-checked')).toBe('false');
  });

  it('displays visible Chinese theme labels and maps section=behavior into 外观与交互', () => {
    const onThemeChange = vi.fn();
    const onEdgeAutoScrollChange = vi.fn();
    const onAutoBracketOocChange = vi.fn();
    const onSectionChange = vi.fn();

    render(
      <AppearanceSettings
        theme="cinematic"
        onThemeChange={onThemeChange}
        spaceCardLayout="portrait"
        onSpaceCardLayoutChange={vi.fn()}
        edgeAutoScroll={false}
        onEdgeAutoScrollChange={onEdgeAutoScrollChange}
        autoBracketOoc
        onAutoBracketOocChange={onAutoBracketOocChange}
      />,
    );

    expect(screen.getByText('黑色主题')).toBeDefined();
    expect(screen.getByText('白色主题')).toBeDefined();
    expect(screen.getByRole('switch', { name: '边缘自动滚动' })).toBeDefined();
    expect(screen.getByRole('switch', { name: '输入括号自动切换场外' })).toBeDefined();

    cleanup();

    render(
      <SettingsSurface
        theme="cinematic"
        onThemeChange={onThemeChange}
        spaceCardLayout="portrait"
        onSpaceCardLayoutChange={vi.fn()}
        edgeAutoScroll={false}
        onEdgeAutoScrollChange={onEdgeAutoScrollChange}
        autoBracketOoc
        onAutoBracketOocChange={onAutoBracketOocChange}
        section="behavior"
        onSectionChange={onSectionChange}
      />,
    );

    expect(screen.getAllByRole('switch', { name: '边缘自动滚动' }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('switch', { name: '输入括号自动切换场外' }).length).toBeGreaterThan(
      0,
    );
    expect(screen.getAllByText('外观与交互').length).toBeGreaterThan(0);
  });
});
