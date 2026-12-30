/** @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSequentialIdFactory, createWindowManagerStore } from '../model/store';
import { WindowManager, type WindowManagerHandle } from './WindowManager';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function createOrientationMedia() {
  let portrait = false;
  const listeners = new Set<(event: MediaQueryListEvent) => void>();

  return {
    matchMedia: (query: string) =>
      ({
        get matches() {
          return query.includes('orientation: portrait') ? portrait : false;
        },
        media: query,
        onchange: null,
        addEventListener: (type: string, listener: (event: MediaQueryListEvent) => void) => {
          if (type === 'change') listeners.add(listener);
        },
        removeEventListener: (type: string, listener: (event: MediaQueryListEvent) => void) => {
          if (type === 'change') listeners.delete(listener);
        },
        addListener: () => {},
        removeListener: () => {},
        dispatchEvent: () => true,
      }) as MediaQueryList,
    setPortrait: (value: boolean) => {
      portrait = value;
      const event = { matches: value } as MediaQueryListEvent;
      for (const listener of listeners) listener(event);
    },
  };
}

describe('WindowManager', () => {
  it('renders clean card title bars with overlay and fullscreen/close controls', () => {
    const store = createWindowManagerStore({ createId: createSequentialIdFactory() });
    store.actions.open({ appId: 'app', windowTypeId: 'chat', title: 'Chat' });

    render(
      <WindowManager
        store={store}
        topbar={<span>Topbar</span>}
        renderWindow={(window) => <div>{window.windowTypeId} body</div>}
        renderWindowOverlay={() => <span>Room switcher</span>}
      />,
    );

    expect(screen.getByText('Topbar').parentElement?.tagName).toBe('HEADER');
    expect(screen.getByText('Topbar').parentElement?.className).toContain('h-11');
    expect(screen.getByText('chat body')).toBeDefined();
    expect(screen.getByText('Room switcher')).toBeDefined();
    const article = screen.getByRole('article', { name: 'Chat' });
    expect(article.className).not.toContain('rounded-card');
    expect(article.className).toContain('border-border-subtle');
    expect(article.getAttribute('data-focused')).toBe('true');
    expect(article.querySelector('header')).toBeNull();
    expect(screen.getByText('Chat')).toBeDefined();
    const closeButton = screen.getByRole('button', { name: '关闭Chat' });
    expect(screen.getByRole('button', { name: 'Chat窗口菜单' })).toBeDefined();
    expect(screen.getByRole('button', { name: '进入Chat全屏' })).toBeDefined();
    fireEvent.click(closeButton);
    expect(screen.getByText('工作台是空的，请从顶部打开一个窗口。')).toBeDefined();
  });

  it('toggles fullscreen enter and exit via the title bar control', () => {
    const store = createWindowManagerStore({ createId: createSequentialIdFactory() });
    store.actions.open({ appId: 'app', windowTypeId: 'chat', title: 'Chat' });
    render(<WindowManager store={store} renderWindow={() => <div>body</div>} />);

    const article = screen.getByRole('article', { name: 'Chat' });
    const requestFullscreen = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(article, 'requestFullscreen', { value: requestFullscreen });

    fireEvent.click(screen.getByRole('button', { name: '进入Chat全屏' }));
    expect(requestFullscreen).toHaveBeenCalledOnce();

    const originalFullscreenElement = Object.getOwnPropertyDescriptor(
      document,
      'fullscreenElement',
    );
    const originalExitFullscreen = Object.getOwnPropertyDescriptor(document, 'exitFullscreen');
    const exitFullscreen = vi.fn().mockResolvedValue(undefined);
    try {
      Object.defineProperty(document, 'fullscreenElement', {
        configurable: true,
        value: article,
      });
      Object.defineProperty(document, 'exitFullscreen', {
        configurable: true,
        value: exitFullscreen,
      });
      act(() => {
        document.dispatchEvent(new Event('fullscreenchange'));
      });
      fireEvent.click(screen.getByRole('button', { name: '退出Chat全屏' }));
      expect(exitFullscreen).toHaveBeenCalledOnce();
    } finally {
      if (originalFullscreenElement) {
        Object.defineProperty(document, 'fullscreenElement', originalFullscreenElement);
      } else {
        Reflect.deleteProperty(document, 'fullscreenElement');
      }
      if (originalExitFullscreen) {
        Object.defineProperty(document, 'exitFullscreen', originalExitFullscreen);
      } else {
        Reflect.deleteProperty(document, 'exitFullscreen');
      }
    }
  });

  it('fits fractional flat split panes cleanly without strip gap overflow', () => {
    const store = createWindowManagerStore({ createId: createSequentialIdFactory() });
    store.actions.open({ appId: 'app', windowTypeId: 'chat', title: 'Chat', width: 1 / 2 });
    store.actions.open({ appId: 'app', windowTypeId: 'map', title: 'Map', width: 1 / 2 });

    render(
      <WindowManager store={store} renderWindow={(window) => <div>{window.windowTypeId}</div>} />,
    );

    const firstArticle = screen.getByRole('article', { name: 'Chat' });
    const secondArticle = screen.getByRole('article', { name: 'Map' });
    const firstWindow = firstArticle.parentElement;
    const secondWindow = secondArticle.parentElement;
    const strip = firstWindow?.parentElement;

    expect(strip?.className).not.toContain('gap-1');
    expect(firstWindow?.className).toContain('w-1/2');
    expect(secondWindow?.className).toContain('w-1/2');
    expect(firstArticle.className).not.toContain('rounded-card');
    expect(secondArticle.className).not.toContain('rounded-card');
    expect(firstArticle.className).toContain('border-r');
    expect(firstArticle.className).toContain('border-border-subtle');
    expect(secondArticle.getAttribute('data-focused')).toBe('true');
    expect(firstArticle.getAttribute('data-focused')).toBeNull();
    expect(strip?.lastElementChild?.className).toContain('hidden');
  });

  it('reports the windows currently intersecting the viewport', () => {
    const store = createWindowManagerStore({ createId: createSequentialIdFactory() });
    store.actions.open({ appId: 'app', windowTypeId: 'chat', title: 'Chat', width: 1 / 2 });
    store.actions.open({ appId: 'app', windowTypeId: 'map', title: 'Map', width: 1 / 2 });
    store.actions.open({ appId: 'app', windowTypeId: 'clues', title: 'Clues', width: 1 / 2 });
    const onVisibleWindowsChange = vi.fn();

    render(
      <WindowManager
        store={store}
        onVisibleWindowsChange={onVisibleWindowsChange}
        renderWindow={(window) => <div>{window.windowTypeId}</div>}
      />,
    );

    const windows = ['Chat', 'Map', 'Clues'].map(
      (title) => screen.getByRole('article', { name: title }).parentElement as HTMLDivElement,
    );
    const strip = windows[0].parentElement as HTMLDivElement;
    let positions = [
      { left: 0, right: 500 },
      { left: 500, right: 1000 },
      { left: 1000, right: 1500 },
    ];
    Object.defineProperty(strip, 'getBoundingClientRect', {
      value: () => ({ left: 0, right: 1000, width: 1000 }),
    });
    windows.forEach((window, index) => {
      Object.defineProperty(window, 'getBoundingClientRect', {
        value: () => ({ ...positions[index], width: 500 }),
      });
    });

    fireEvent.scroll(strip);
    expect(onVisibleWindowsChange).toHaveBeenLastCalledWith(['win-1', 'win-2']);

    positions = [
      { left: -500, right: 0 },
      { left: 0, right: 500 },
      { left: 500, right: 1000 },
    ];
    fireEvent.scroll(strip);
    expect(onVisibleWindowsChange).toHaveBeenLastCalledWith(['win-2', 'win-3']);
  });

  it('restores and tracks the exact horizontal scroll position', () => {
    const store = createWindowManagerStore({ createId: createSequentialIdFactory() });
    store.actions.open({ appId: 'app', windowTypeId: 'chat', title: 'Chat', width: 1 / 2 });
    store.actions.open({ appId: 'app', windowTypeId: 'map', title: 'Map', width: 1 / 2 });
    store.actions.open({ appId: 'app', windowTypeId: 'clues', title: 'Clues', width: 1 / 2 });
    store.actions.setScrollLeft(420);

    render(
      <WindowManager store={store} renderWindow={(window) => <div>{window.windowTypeId}</div>} />,
    );

    const firstWindow = screen.getByRole('article', { name: 'Chat' })
      .parentElement as HTMLDivElement;
    const strip = firstWindow.parentElement as HTMLDivElement;
    expect(strip.scrollLeft).toBe(420);

    strip.scrollLeft = 275;
    fireEvent.scroll(strip);
    expect(store.getState().scrollLeft).toBe(275);
  });

  it('moves the focused or newly opened window into view', () => {
    const store = createWindowManagerStore({ createId: createSequentialIdFactory() });
    store.actions.open({ appId: 'app', windowTypeId: 'chat', title: 'Chat', width: 1 / 2 });

    render(
      <WindowManager store={store} renderWindow={(window) => <div>{window.windowTypeId}</div>} />,
    );

    const firstWindow = screen.getByRole('article', { name: 'Chat' })
      .parentElement as HTMLDivElement;
    const strip = firstWindow.parentElement as HTMLDivElement;
    const scrollTo = vi.fn(({ left }: ScrollToOptions) => {
      strip.scrollLeft = Number(left);
    });

    Object.defineProperties(strip, {
      scrollLeft: { value: 0, writable: true },
      scrollTo: { value: scrollTo },
      getBoundingClientRect: {
        value: () => ({ left: 0, right: 1000, width: 1000 }),
      },
    });

    const rectangles = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: HTMLElement) {
        if (this.textContent?.includes('map')) {
          return { left: 1000, right: 1500, width: 500 } as DOMRect;
        }
        return { left: 0, right: 500, width: 500 } as DOMRect;
      });

    act(() => {
      store.actions.open({ appId: 'app', windowTypeId: 'map', title: 'Map', width: 1 / 2 });
    });
    expect(store.getState().focusedWindowId).toBe('win-2');
    expect(scrollTo).toHaveBeenLastCalledWith({ left: 500, behavior: 'smooth' });

    const lastWindow = screen.getByRole('article', { name: 'Map' }).parentElement as HTMLDivElement;
    rectangles.mockRestore();
    Object.defineProperty(firstWindow, 'getBoundingClientRect', {
      value: () => ({ left: -500, right: 0, width: 500 }),
    });
    fireEvent.pointerDown(firstWindow.firstElementChild as HTMLElement);
    expect(store.getState().focusedWindowId).toBe('win-1');
    expect(scrollTo).toHaveBeenLastCalledWith({ left: 0, behavior: 'smooth' });

    fireEvent.pointerDown(lastWindow.firstElementChild as HTMLElement);
    expect(store.getState().focusedWindowId).toBe('win-2');
  });

  it('resizes desktop windows between snapped widths', async () => {
    const store = createWindowManagerStore({ createId: createSequentialIdFactory() });
    store.actions.open({ appId: 'app', windowTypeId: 'chat', title: 'Chat', width: 1 / 2 });

    render(
      <WindowManager store={store} renderWindow={(window) => <div>{window.windowTypeId}</div>} />,
    );

    const handle = screen.getByRole('separator', { name: '调整Chat窗口宽度' });
    const windowElement = handle.parentElement;
    const strip = windowElement?.parentElement;
    Object.defineProperty(strip, 'getBoundingClientRect', {
      value: () => ({ left: 0, right: 1000, width: 1000 }),
    });

    expect(handle.className).not.toContain('translate-x-1/2');
    expect(handle.className).toContain('cursor-col-resize');
    expect(handle.className).toContain('hover:bg-accent/50');
    expect(handle.firstElementChild?.className).toContain('right-0');

    fireEvent(handle, new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 500 }));
    const trailingSpace = strip?.lastElementChild as HTMLElement | null;
    expect(trailingSpace?.className).toContain('hidden');
    expect(trailingSpace?.style.width).toBe('0px');
    fireEvent(handle, new MouseEvent('pointermove', { bubbles: true, clientX: 900 }));
    expect(windowElement?.style.width).toBe('90%');
    expect(trailingSpace?.className).toContain('hidden');
    expect(store.getState().windows[0]?.width).toBe(1 / 2);
    if (strip) strip.scrollLeft = 200;
    fireEvent(handle, new MouseEvent('pointermove', { bubbles: true, clientX: 900 }));
    expect(windowElement?.style.width).toBe('100%');
    fireEvent(handle, new MouseEvent('pointerup', { bubbles: true, clientX: 900 }));
    expect(store.getState().windows[0]?.width).toBe(1);
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    expect(trailingSpace?.style.width).toBe('0px');
    expect(trailingSpace?.className).toContain('hidden');

    fireEvent.keyDown(handle, { key: 'ArrowLeft' });
    expect(store.getState().windows[0]?.width).toBe(2 / 3);
    expect(windowElement?.className).toContain('w-2/3');
    expect(handle.getAttribute('aria-valuetext')).toBe('三分之二');

    fireEvent.keyDown(handle, { key: 'ArrowLeft' });
    expect(store.getState().windows[0]?.width).toBe(1 / 2);

    // Double-clicking the resize handle cycles through snapped widths including 1/4.
    fireEvent.doubleClick(handle);
    expect(store.getState().windows[0]?.width).toBe(2 / 3);
    fireEvent.doubleClick(handle);
    expect(store.getState().windows[0]?.width).toBe(1);
    fireEvent.doubleClick(handle);
    expect(store.getState().windows[0]?.width).toBe(1 / 4);
    expect(windowElement?.className).toContain('w-1/4');
    expect(handle.getAttribute('aria-valuetext')).toBe('四分之一');
    fireEvent.doubleClick(handle);
    expect(store.getState().windows[0]?.width).toBe(1 / 3);
  });

  it('opens a header context menu for quick width presets and closing windows', () => {
    const store = createWindowManagerStore({ createId: createSequentialIdFactory() });
    store.actions.open({ appId: 'app', windowTypeId: 'chat', title: 'Chat', width: 1 / 2 });
    store.actions.open({ appId: 'app', windowTypeId: 'map', title: 'Map', width: 2 / 3 });

    render(
      <WindowManager store={store} renderWindow={(window) => <div>{window.windowTypeId}</div>} />,
    );

    const chatArticle = screen.getByRole('article', { name: 'Chat' });
    const chatHeader = chatArticle.firstElementChild as HTMLElement;

    fireEvent.contextMenu(chatHeader, { clientX: 120, clientY: 40 });
    const menu = screen.getByRole('menu', { name: 'Chat窗口菜单' });
    expect(
      menu.querySelector('[role="menuitemradio"][aria-checked="true"]')?.textContent,
    ).toContain('1/2');

    fireEvent.click(screen.getByRole('menuitemradio', { name: '1/4' }));
    expect(store.getState().windows[0]?.width).toBe(1 / 4);
    expect(store.getState().focusedWindowId).toBe('win-1');
    expect(chatArticle.parentElement?.className).toContain('w-1/4');
    expect(screen.queryByRole('menu', { name: 'Chat窗口菜单' })).toBeNull();

    // Escape closes the context menu cleanly.
    fireEvent.contextMenu(chatHeader, { clientX: 120, clientY: 40 });
    expect(screen.getByRole('menu', { name: 'Chat窗口菜单' })).toBeDefined();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('menu', { name: 'Chat窗口菜单' })).toBeNull();

    // Closing via context menu removes the window.
    fireEvent.contextMenu(chatHeader, { clientX: 120, clientY: 40 });
    fireEvent.click(screen.getByRole('menuitem', { name: '关闭窗口' }));
    expect(store.getState().windows.map((window) => window.instanceId)).toEqual(['win-2']);
    expect(screen.queryByRole('menu', { name: 'Chat窗口菜单' })).toBeNull();
  });

  it('opens the window menu via clickable titlebar trigger for touch-friendly width and reorder controls', () => {
    const store = createWindowManagerStore({ createId: createSequentialIdFactory() });
    store.actions.open({ appId: 'app', windowTypeId: 'chat', title: 'Chat', width: 1 / 2 });
    store.actions.open({ appId: 'app', windowTypeId: 'map', title: 'Map', width: 1 / 2 });

    render(
      <WindowManager store={store} renderWindow={(window) => <div>{window.windowTypeId}</div>} />,
    );

    const chatMenuButton = screen.getByRole('button', { name: 'Chat窗口菜单' });
    fireEvent.click(chatMenuButton);

    const menu = screen.getByRole('menu', { name: 'Chat窗口菜单' });
    expect(menu).toBeDefined();
    expect(screen.getByRole('menuitemradio', { name: '全宽', checked: false })).toBeDefined();
    expect((screen.getByRole('menuitem', { name: '向左移动' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect((screen.getByRole('menuitem', { name: '向右移动' }) as HTMLButtonElement).disabled).toBe(
      false,
    );

    // Move right reorders window without drag-and-drop.
    fireEvent.click(screen.getByRole('menuitem', { name: '向右移动' }));
    expect(store.getState().windows.map((window) => window.instanceId)).toEqual(['win-2', 'win-1']);
    expect(screen.queryByRole('menu', { name: 'Chat窗口菜单' })).toBeNull();

    // Reopen and switch to full width (全宽).
    fireEvent.click(screen.getByRole('button', { name: 'Chat窗口菜单' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: '全宽' }));
    expect(store.getState().windows.find((w) => w.instanceId === 'win-1')?.width).toBe(1);
  });

  it('reorders windows via header drag-and-drop and focuses the moved pane', () => {
    const store = createWindowManagerStore({ createId: createSequentialIdFactory() });
    store.actions.open({ appId: 'app', windowTypeId: 'chat', title: 'Chat', width: 1 / 2 });
    store.actions.open({ appId: 'app', windowTypeId: 'map', title: 'Map', width: 1 / 2 });
    store.actions.open({ appId: 'app', windowTypeId: 'clues', title: 'Clues', width: 1 / 2 });
    store.actions.focus('win-2');

    render(
      <WindowManager store={store} renderWindow={(window) => <div>{window.windowTypeId}</div>} />,
    );

    const chatArticle = screen.getByRole('article', { name: 'Chat' });
    const cluesArticle = screen.getByRole('article', { name: 'Clues' });
    const chatDragHandle = chatArticle.querySelector(
      '[data-window-drag-handle="win-1"]',
    ) as HTMLElement;
    const cluesHeader = cluesArticle.firstElementChild as HTMLElement;

    expect(chatDragHandle.getAttribute('draggable')).toBe('true');
    expect(chatDragHandle.className).toContain('cursor-grab');

    fireEvent.dragStart(chatDragHandle);
    expect(chatArticle.getAttribute('data-dragging')).toBe('true');

    fireEvent.dragOver(cluesHeader);
    expect(cluesArticle.getAttribute('data-drop-position')).toBe('after');

    fireEvent.drop(cluesHeader);
    expect(store.getState().windows.map((window) => window.instanceId)).toEqual([
      'win-2',
      'win-3',
      'win-1',
    ]);
    expect(store.getState().focusedWindowId).toBe('win-1');
    expect(cluesArticle.getAttribute('data-drop-position')).toBeNull();
    expect(chatArticle.getAttribute('data-dragging')).toBeNull();
  });

  it('waits for the last resize handle to stay at the right edge before auto-expanding', async () => {
    vi.useFakeTimers();
    const store = createWindowManagerStore({ createId: createSequentialIdFactory() });
    store.actions.open({ appId: 'app', windowTypeId: 'chat', title: 'Chat', width: 1 / 2 });

    render(
      <WindowManager store={store} renderWindow={(window) => <div>{window.windowTypeId}</div>} />,
    );

    const handle = screen.getByRole('separator', { name: '调整Chat窗口宽度' });
    const windowElement = handle.parentElement as HTMLElement;
    const strip = windowElement.parentElement as HTMLDivElement;
    Object.defineProperties(strip, {
      scrollLeft: { value: 0, writable: true },
      getBoundingClientRect: {
        value: () => ({ left: 0, right: 1000, width: 1000 }),
      },
    });

    fireEvent(handle, new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 1000 }));
    fireEvent(handle, new MouseEvent('pointermove', { bubbles: true, clientX: 990 }));
    expect(windowElement.style.width).toBe('49%');

    await act(() => vi.advanceTimersByTime(180));
    expect(windowElement.style.width).toBe('49%');

    fireEvent(handle, new MouseEvent('pointermove', { bubbles: true, clientX: 980 }));
    expect(windowElement.style.width).toBe('48%');
    await act(() => vi.advanceTimersByTime(180));
    expect(windowElement.style.width).toBe('48%');

    fireEvent(handle, new MouseEvent('pointermove', { bubbles: true, clientX: 1010 }));
    expect(windowElement.style.width).toBe('51%');
    await act(() => vi.advanceTimersByTime(240));
    expect(windowElement.style.width).toBe('51%');

    await act(() => vi.advanceTimersByTime(100));
    expect(Number.parseFloat(windowElement.style.width)).toBeGreaterThan(51);

    fireEvent(handle, new MouseEvent('pointercancel', { bubbles: true, clientX: 1010 }));
  });

  it('keeps edge auto-scroll active while the pointer crosses a resize handle', () => {
    const store = createWindowManagerStore({ createId: createSequentialIdFactory() });
    store.actions.open({ appId: 'app', windowTypeId: 'chat', title: 'Chat' });

    const { container } = render(
      <WindowManager
        edgeAutoScroll
        store={store}
        renderWindow={(window) => <div>{window.windowTypeId}</div>}
      />,
    );

    const handle = screen.getByRole('separator', { name: '调整Chat窗口宽度' });
    const strip = handle.parentElement?.parentElement;
    Object.defineProperties(strip, {
      clientWidth: { value: 1000 },
      scrollWidth: { value: 2000 },
      scrollLeft: { value: 500, writable: true },
      getBoundingClientRect: {
        value: () => ({ left: 0, right: 1000, width: 1000 }),
      },
    });

    fireEvent(handle, new MouseEvent('pointermove', { bubbles: true, buttons: 0, clientX: 999 }));

    const rightIndicator = container.querySelector('[data-edge-indicator="right"]');
    expect(rightIndicator?.className).toContain('opacity-100');
    expect(rightIndicator?.firstElementChild?.className).toContain('w-0.5');
    expect(rightIndicator?.firstElementChild?.className).not.toContain('animate-pulse');
    expect(rightIndicator?.firstElementChild?.className).not.toContain('shadow-lg');
  });

  it('preserves window state and scrolls to the portrait focus on return to landscape', () => {
    const media = createOrientationMedia();
    vi.stubGlobal('matchMedia', media.matchMedia);
    const store = createWindowManagerStore({ createId: createSequentialIdFactory() });
    store.actions.open({ appId: 'app', windowTypeId: 'chat', title: 'Chat' });
    store.actions.open({ appId: 'app', windowTypeId: 'map', title: 'Map' });

    render(
      <WindowManager
        store={store}
        renderWindow={(window) => <input aria-label={`${window.title} input`} defaultValue="" />}
      />,
    );

    const chatWindow = screen.getByRole('article', { name: 'Chat' }).parentElement!;
    const mapWindow = screen.getByRole('article', { name: 'Map' }).parentElement!;
    const strip = chatWindow.parentElement!;
    const scrollTo = vi.fn(({ left }: ScrollToOptions) => {
      strip.scrollLeft = Number(left);
    });
    Object.defineProperties(strip, {
      scrollTo: { value: scrollTo },
      getBoundingClientRect: { value: () => ({ left: 0, right: 1000, width: 1000 }) },
    });
    Object.defineProperty(mapWindow, 'getBoundingClientRect', {
      value: () => ({ left: 1000, right: 1500, width: 500 }),
    });

    act(() => store.actions.focus('win-1'));
    scrollTo.mockClear();
    const chatInput = screen.getByLabelText<HTMLInputElement>('Chat input');
    fireEvent.change(chatInput, { target: { value: '未提交的用户输入' } });

    act(() => media.setPortrait(true));
    expect(screen.getByLabelText('Chat input')).toBe(chatInput);
    expect(chatInput.value).toBe('未提交的用户输入');

    act(() => store.actions.focus('win-2'));
    expect(scrollTo).not.toHaveBeenCalled();

    act(() => media.setPortrait(false));
    expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ left: 500, behavior: 'auto' });
    expect(screen.getByLabelText('Chat input')).toBe(chatInput);
    expect(chatInput.value).toBe('未提交的用户输入');
  });

  it('exposes imperative centerWindow and scrollWindowIntoView with clamping and store sync', () => {
    const store = createWindowManagerStore({ createId: createSequentialIdFactory() });
    store.actions.open({ appId: 'app', windowTypeId: 'chat', title: 'Chat', width: 1 / 2 });
    store.actions.open({ appId: 'app', windowTypeId: 'map', title: 'Map', width: 1 / 2 });
    store.actions.open({ appId: 'app', windowTypeId: 'clues', title: 'Clues', width: 1 / 2 });
    const ref = createRef<WindowManagerHandle>();

    render(
      <WindowManager
        ref={ref}
        store={store}
        renderWindow={(window) => <div>{window.windowTypeId}</div>}
      />,
    );

    const chatEl = screen.getByRole('article', { name: 'Chat' }).parentElement as HTMLDivElement;
    const mapEl = screen.getByRole('article', { name: 'Map' }).parentElement as HTMLDivElement;
    const cluesEl = screen.getByRole('article', { name: 'Clues' }).parentElement as HTMLDivElement;
    const strip = chatEl.parentElement as HTMLDivElement;

    const scrollTo = vi.fn(({ left }: ScrollToOptions) => {
      strip.scrollLeft = Number(left);
    });
    Object.defineProperties(strip, {
      clientWidth: { value: 1000, configurable: true },
      scrollWidth: { value: 1500, configurable: true },
      scrollLeft: { value: 0, writable: true, configurable: true },
      scrollTo: { value: scrollTo, configurable: true },
      getBoundingClientRect: {
        value: () => ({ left: 0, right: 1000, width: 1000 }),
        configurable: true,
      },
    });
    const rectFor = (absLeft: number) => () => ({
      left: absLeft - strip.scrollLeft,
      right: absLeft + 500 - strip.scrollLeft,
      width: 500,
    });
    Object.defineProperty(chatEl, 'getBoundingClientRect', {
      value: rectFor(0),
      configurable: true,
    });
    Object.defineProperty(mapEl, 'getBoundingClientRect', {
      value: rectFor(500),
      configurable: true,
    });
    Object.defineProperty(cluesEl, 'getBoundingClientRect', {
      value: rectFor(1000),
      configurable: true,
    });

    // Centering middle window (500..1000 in 1000px container) scrolls to 250 and syncs store
    act(() => ref.current?.centerWindow('win-2'));
    expect(scrollTo).toHaveBeenLastCalledWith({ left: 250, behavior: 'smooth' });
    expect(store.getState().scrollLeft).toBe(250);

    // Centering rightmost window clamps at maxScrollLeft = 500
    act(() => ref.current?.centerWindow('win-3'));
    expect(scrollTo).toHaveBeenLastCalledWith({ left: 500, behavior: 'smooth' });
    expect(store.getState().scrollLeft).toBe(500);

    // Centering leftmost window clamps at 0
    act(() => ref.current?.centerWindow('win-1'));
    expect(scrollTo).toHaveBeenLastCalledWith({ left: 0, behavior: 'smooth' });
    expect(store.getState().scrollLeft).toBe(0);

    // scrollWindowIntoView does nothing when window is already fully visible
    scrollTo.mockClear();
    act(() => ref.current?.scrollWindowIntoView('win-2'));
    expect(scrollTo).not.toHaveBeenCalled();

    // scrollWindowIntoView aligns right edge when overflowing on the right
    act(() => ref.current?.scrollWindowIntoView('win-3'));
    expect(scrollTo).toHaveBeenLastCalledWith({ left: 500, behavior: 'smooth' });
    expect(store.getState().scrollLeft).toBe(500);

    // scrollWindowIntoView aligns left edge when overflowing on the left
    act(() => ref.current?.scrollWindowIntoView('win-1'));
    expect(scrollTo).toHaveBeenLastCalledWith({ left: 0, behavior: 'smooth' });
    expect(store.getState().scrollLeft).toBe(0);
  });
});
