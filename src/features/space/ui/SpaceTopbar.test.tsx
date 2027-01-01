/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render as rtlRender, screen, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SpaceTopbar } from './SpaceTopbar';

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => vi.fn(),
}));

function render(ui: ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return rtlRender(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('SpaceTopbar', () => {
  it('keeps navigation on the left and window creation on the right', () => {
    const onBack = vi.fn();
    const onAddWindow = vi.fn();
    const onFocusWindow = vi.fn();
    render(
      <SpaceTopbar
        windows={[
          { instanceId: 'win-1', title: '聊天' },
          { instanceId: 'win-2', title: '地图' },
          { instanceId: 'win-3', title: '线索' },
        ]}
        focusedWindowId="win-2"
        visibleWindowIds={['win-1']}
        onBack={onBack}
        onAddWindow={onAddWindow}
        onFocusWindow={onFocusWindow}
      />,
    );

    const back = screen.getByRole('button', { name: '返回空间列表' });
    const add = screen.getByRole('button', { name: '添加窗口' });
    const tabs = screen.getByRole('tablist', { name: '窗口' });
    expect(back.compareDocumentPosition(tabs) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(tabs.compareDocumentPosition(add) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const focusedTab = screen.getByRole('tab', { name: '地图' });
    const visibleTab = screen.getByRole('tab', { name: '聊天' });
    expect(focusedTab.getAttribute('aria-selected')).toBe('true');
    expect(focusedTab.className).toContain('bg-accent/15');
    expect(focusedTab.className).toContain('text-accent');
    expect(focusedTab.textContent).toContain('地图');
    expect(visibleTab.className).toContain('text-text');
    expect(visibleTab.textContent).toContain('聊天');

    fireEvent.click(visibleTab);
    expect(onFocusWindow).toHaveBeenCalledWith('win-1');

    fireEvent.click(back);
    expect(onBack).toHaveBeenCalledOnce();

    fireEvent.click(add);
    expect(screen.getByRole('menu', { name: '新增窗口' })).toBeDefined();
    fireEvent.click(screen.getByRole('menuitem', { name: '规则窗口' }));
    expect(onAddWindow).toHaveBeenCalledWith('rule');
    expect(screen.queryByRole('menu', { name: '新增窗口' })).toBeNull();
  });

  it('shows desktop window pill tabs whenever windows are open', () => {
    render(
      <SpaceTopbar
        windows={[
          { instanceId: 'win-1', title: '聊天', windowTypeId: 'chat' },
          { instanceId: 'win-2', title: '面具与卡', windowTypeId: 'characters' },
        ]}
        focusedWindowId="win-1"
        visibleWindowIds={['win-1', 'win-2']}
        onBack={vi.fn()}
        onAddWindow={vi.fn()}
        onFocusWindow={vi.fn()}
      />,
    );

    expect(screen.getByRole('tablist', { name: '窗口' })).toBeDefined();
    expect(screen.getByRole('tab', { name: '聊天' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tab', { name: '面具与卡' }).getAttribute('aria-selected')).toBe(
      'false',
    );
    expect(screen.getByRole('button', { name: '返回空间列表' })).toBeDefined();
    expect(screen.getByRole('button', { name: '添加窗口' })).toBeDefined();
  });

  it('keeps labeled window buttons available in portrait with only two windows open', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('orientation: portrait'),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    const onFocusWindow = vi.fn();
    render(
      <SpaceTopbar
        windows={[
          { instanceId: 'win-1', title: '聊天' },
          { instanceId: 'win-2', title: '地图' },
        ]}
        focusedWindowId="win-1"
        visibleWindowIds={['win-1']}
        onBack={vi.fn()}
        onAddWindow={vi.fn()}
        onFocusWindow={onFocusWindow}
      />,
    );

    const switcher = within(screen.getByRole('group', { name: '切换窗口' }));
    expect(switcher.getByRole('button', { name: '聊天', pressed: true })).toBeDefined();
    fireEvent.click(switcher.getByRole('button', { name: '地图', pressed: false }));
    expect(onFocusWindow).toHaveBeenCalledWith('win-2');
  });

  it('triggers masks and space settings callbacks when provided', () => {
    const onOpenMasks = vi.fn();
    const onOpenSpaceSettings = vi.fn();
    render(
      <SpaceTopbar
        windows={[{ instanceId: 'win-1', title: '聊天' }]}
        focusedWindowId="win-1"
        visibleWindowIds={['win-1']}
        onBack={vi.fn()}
        onAddWindow={vi.fn()}
        onFocusWindow={vi.fn()}
        onOpenMasks={onOpenMasks}
        onOpenSpaceSettings={onOpenSpaceSettings}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: '面具管理' }));
    expect(onOpenMasks).toHaveBeenCalledOnce();

    fireEvent.click(screen.getByRole('button', { name: '空间设置' }));
    expect(onOpenSpaceSettings).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: '通知' })).toBeDefined();
  });

  it('lists clues, initiative, and grid map windows in the add-window menu', () => {
    const onAddWindow = vi.fn();
    render(
      <SpaceTopbar
        windows={[
          { instanceId: 'win-1', title: '聊天', windowTypeId: 'chat' },
          { instanceId: 'win-2', title: '线索板', windowTypeId: 'clues' },
          { instanceId: 'win-3', title: '先攻表', windowTypeId: 'initiative' },
          { instanceId: 'win-4', title: '格子地图', windowTypeId: 'map' },
        ]}
        focusedWindowId="win-1"
        visibleWindowIds={['win-1']}
        onBack={vi.fn()}
        onAddWindow={onAddWindow}
        onFocusWindow={vi.fn()}
      />,
    );

    const addBtn = screen.getByRole('button', { name: '添加窗口' });
    fireEvent.click(addBtn);
    fireEvent.click(screen.getByRole('menuitem', { name: '线索板' }));
    expect(onAddWindow).toHaveBeenCalledWith('clues');

    fireEvent.click(addBtn);
    fireEvent.click(screen.getByRole('menuitem', { name: '先攻表' }));
    expect(onAddWindow).toHaveBeenCalledWith('initiative');

    fireEvent.click(addBtn);
    fireEvent.click(screen.getByRole('menuitem', { name: '格子地图' }));
    expect(onAddWindow).toHaveBeenCalledWith('map');
  });

  it('supports drag-and-drop reordering of desktop tabs without breaking click-to-focus', () => {
    const onFocusWindow = vi.fn();
    const onReorderWindow = vi.fn();
    render(
      <SpaceTopbar
        windows={[
          { instanceId: 'win-1', title: '聊天', windowTypeId: 'chat' },
          { instanceId: 'win-2', title: '地图', windowTypeId: 'map' },
          { instanceId: 'win-3', title: '线索', windowTypeId: 'clues' },
        ]}
        focusedWindowId="win-1"
        visibleWindowIds={['win-1', 'win-2']}
        onBack={vi.fn()}
        onAddWindow={vi.fn()}
        onFocusWindow={onFocusWindow}
        onReorderWindow={onReorderWindow}
      />,
    );

    const chatTab = screen.getByRole('tab', { name: '聊天' });
    const mapTab = screen.getByRole('tab', { name: '地图' });
    const cluesTab = screen.getByRole('tab', { name: '线索' });

    expect(chatTab.getAttribute('draggable')).toBe('true');
    expect(chatTab.getAttribute('title')).toBeNull();
    expect(chatTab.getAttribute('aria-label')).toBe('聊天');
    expect(chatTab.className).toContain('cursor-grab');
    expect(chatTab.className).toContain('font-medium');
    expect(mapTab.className).toContain('font-medium');

    // Dragging forward shows a right-edge absolute insertion indicator without border width shift.
    fireEvent.dragStart(chatTab);
    expect(chatTab.getAttribute('data-dragging')).toBe('true');
    fireEvent.dragOver(cluesTab);
    expect(cluesTab.getAttribute('data-drop-position')).toBe('after');
    expect(cluesTab.className).not.toContain('border-r-2');
    expect(cluesTab.querySelector('[data-drop-indicator="after"]')?.className).toContain(
      'bg-accent',
    );
    fireEvent.drop(cluesTab);
    expect(onReorderWindow).toHaveBeenCalledWith('win-1', 'win-3');
    expect(cluesTab.getAttribute('data-drop-position')).toBeNull();

    // Dragging backward shows a left-edge absolute insertion indicator without border width shift.
    fireEvent.dragStart(cluesTab);
    fireEvent.dragOver(chatTab);
    expect(chatTab.getAttribute('data-drop-position')).toBe('before');
    expect(chatTab.className).not.toContain('border-l-2');
    expect(chatTab.querySelector('[data-drop-indicator="before"]')?.className).toContain(
      'bg-accent',
    );
    fireEvent.drop(chatTab);
    expect(onReorderWindow).toHaveBeenCalledWith('win-3', 'win-1');

    // Dropping on self or dragging non-window data does nothing.
    onReorderWindow.mockClear();
    fireEvent.dragStart(mapTab);
    fireEvent.dragOver(mapTab);
    expect(mapTab.getAttribute('data-drop-position')).toBeNull();
    fireEvent.drop(mapTab);
    fireEvent.dragEnd(mapTab);
    fireEvent.dragOver(cluesTab);
    expect(cluesTab.getAttribute('data-drop-position')).toBeNull();
    fireEvent.drop(cluesTab);
    expect(onReorderWindow).not.toHaveBeenCalled();

    // Click-to-focus still works normally.
    fireEvent.click(mapTab);
    expect(onFocusWindow).toHaveBeenCalledWith('win-2');
  });

  it('opens a right-click context menu on desktop tabs for quick width presets and close', () => {
    const onResizeWindow = vi.fn();
    const onCloseWindow = vi.fn();
    render(
      <SpaceTopbar
        windows={[
          { instanceId: 'win-1', title: '聊天', windowTypeId: 'chat', width: 1 / 3 },
          { instanceId: 'win-2', title: '地图', windowTypeId: 'map', width: 1 / 2 },
        ]}
        focusedWindowId="win-1"
        visibleWindowIds={['win-1', 'win-2']}
        onBack={vi.fn()}
        onAddWindow={vi.fn()}
        onFocusWindow={vi.fn()}
        onResizeWindow={onResizeWindow}
        onCloseWindow={onCloseWindow}
      />,
    );

    const chatTab = screen.getByRole('tab', { name: '聊天' });
    fireEvent.contextMenu(chatTab, { clientX: 200, clientY: 20 });

    const menu = screen.getByRole('menu', { name: '聊天窗口菜单' });
    expect(within(menu).getByRole('menuitemradio', { name: '1/3', checked: true })).toBeDefined();
    expect(within(menu).getByRole('menuitemradio', { name: '1/4', checked: false })).toBeDefined();
    expect(within(menu).getByRole('menuitemradio', { name: '全宽', checked: false })).toBeDefined();

    fireEvent.click(within(menu).getByRole('menuitemradio', { name: '1/4' }));
    expect(onResizeWindow).toHaveBeenCalledWith('win-1', 1 / 4);
    expect(screen.queryByRole('menu', { name: '聊天窗口菜单' })).toBeNull();

    // Outside pointerdown closes menu.
    fireEvent.contextMenu(chatTab, { clientX: 200, clientY: 20 });
    expect(screen.getByRole('menu', { name: '聊天窗口菜单' })).toBeDefined();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('menu', { name: '聊天窗口菜单' })).toBeNull();

    // Close window action triggers onCloseWindow and closes menu.
    fireEvent.contextMenu(chatTab, { clientX: 200, clientY: 20 });
    fireEvent.click(screen.getByRole('menuitem', { name: '关闭窗口' }));
    expect(onCloseWindow).toHaveBeenCalledWith('win-1');
    expect(screen.queryByRole('menu', { name: '聊天窗口菜单' })).toBeNull();
  });

  it('renders add-window menu in document.body portal with clamping, scroll-thin, and Escape overlay coordination', () => {
    render(
      <SpaceTopbar
        windows={[{ instanceId: 'win-1', title: '聊天', windowTypeId: 'chat' }]}
        focusedWindowId="win-1"
        visibleWindowIds={['win-1']}
        onBack={vi.fn()}
        onAddWindow={vi.fn()}
        onFocusWindow={vi.fn()}
      />,
    );

    const addBtn = screen.getByRole('button', { name: '添加窗口' });
    expect(addBtn.getAttribute('title')).toBeNull();
    Object.defineProperty(addBtn, 'getBoundingClientRect', {
      value: () => ({ left: 10, right: 80, top: 0, bottom: 36, width: 70, height: 36 }),
    });

    fireEvent.click(addBtn);
    const menu = screen.getByRole('menu', { name: '新增窗口' });
    expect(menu.parentElement).toBe(document.body);
    expect(menu.className).toContain('scroll-thin');
    // Clamped inside left viewport margin (>= 8px) when trigger is near left edge.
    expect(Number.parseFloat(menu.style.left)).toBeGreaterThanOrEqual(8);
    expect(Number.parseFloat(menu.style.top)).toBeGreaterThanOrEqual(42);

    // Escape closes menu via top overlay stack and restores focus to trigger.
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('menu', { name: '新增窗口' })).toBeNull();
    expect(document.activeElement).toBe(addBtn);

    // Outside pointerdown closes portal menu.
    fireEvent.click(addBtn);
    expect(screen.getByRole('menu', { name: '新增窗口' })).toBeDefined();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('menu', { name: '新增窗口' })).toBeNull();
  });
});
