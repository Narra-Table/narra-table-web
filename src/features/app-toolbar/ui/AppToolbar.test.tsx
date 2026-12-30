/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Dialog } from '@/components/ui/dialog';
import { AppToolbarProvider, useAppToolbar, useAppToolbarContext } from '../hooks/useAppToolbar';
import { AppToolbar, AppToolbarControls, AppToolbarSurface } from './AppToolbar';

vi.mock('@tanstack/react-router', () => ({
  useLocation: () => '/',
  useNavigate: () => vi.fn(),
}));

afterEach(cleanup);

describe('AppToolbarSurface', () => {
  it('omits empty placeholder shells and renders contextual floating or docked content', () => {
    const view = render(<AppToolbarSurface mode="home" />);
    expect(screen.queryByRole('contentinfo', { name: '页面工具栏' })).toBeNull();

    view.rerender(<AppToolbarSurface mode="chat" />);
    expect(screen.queryByRole('contentinfo', { name: '页面工具栏' })).toBeNull();

    view.rerender(
      <AppToolbarSurface mode="home">
        <span>大厅工具</span>
      </AppToolbarSurface>,
    );
    const floatingToolbar = screen.getByRole('contentinfo', { name: '页面工具栏' });
    expect(floatingToolbar.className).toContain('fixed');
    expect(floatingToolbar.classList.contains('hidden')).toBe(true);
    expect(floatingToolbar.classList.contains('lg:flex')).toBe(true);
    expect(screen.getByText('大厅工具')).toBeDefined();

    view.rerender(
      <AppToolbarSurface mode="chat" placement="docked">
        <span>窗口工具</span>
      </AppToolbarSurface>,
    );
    const dockedToolbar = screen.getByRole('contentinfo', { name: '页面工具栏' });
    expect(dockedToolbar.classList.contains('flex')).toBe(true);
    expect(dockedToolbar.classList.contains('hidden')).toBe(false);
    expect(dockedToolbar.classList.contains('bottom-0')).toBe(true);
    expect(screen.getByText('窗口工具')).toBeDefined();
  });

  it('does not render AppToolbar when no concrete controls are registered', () => {
    render(
      <AppToolbarProvider>
        <div id="toolbar-root" />
        <AppToolbar />
      </AppToolbarProvider>,
    );
    expect(screen.queryByRole('contentinfo', { name: '页面工具栏' })).toBeNull();
  });

  it('renders and dispatches declarative contextual controls', () => {
    const onChange = vi.fn();
    const onSelect = vi.fn();
    render(
      <AppToolbarControls
        definition={{
          content: {
            kind: 'search',
            label: '搜索聊天记录',
            placeholder: '搜索「主房间」聊天记录',
            value: '线索',
            onChange,
          },
          menu: {
            label: '添加窗口',
            items: [{ id: 'characters', label: '角色', onSelect }],
          },
        }}
      />,
    );

    const search = screen.getByRole('searchbox', { name: '搜索聊天记录' });
    expect(search.getAttribute('placeholder')).toContain('主房间');
    fireEvent.change(search, { target: { value: '骰子' } });
    expect(onChange).toHaveBeenCalledWith('骰子');

    const clear = screen.getByRole('button', { name: '清空搜索聊天记录' });
    expect(clear.className).toContain('cursor-pointer');
    fireEvent.click(clear);
    expect(onChange).toHaveBeenCalledWith('');

    const addWindow = screen.getByRole('button', { name: '添加窗口' });
    expect(addWindow.className).toContain('cursor-pointer');
    fireEvent.click(addWindow);
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('menu', { name: '添加窗口' })).toBeNull();

    fireEvent.click(addWindow);
    const characterItem = screen.getByRole('menuitem', { name: '角色' });
    expect(characterItem.className).toContain('cursor-pointer');
    fireEvent.click(characterItem);
    expect(onSelect).toHaveBeenCalledOnce();
  });

  it('closes the portal menu on Escape via top overlay stack without closing an underlying dialog', () => {
    const onDialogClose = vi.fn();
    render(
      <Dialog title="背景弹窗" onClose={onDialogClose}>
        <AppToolbarControls
          definition={{
            menu: {
              label: '添加窗口',
              items: [{ id: 'characters', label: '角色', onSelect: vi.fn() }],
            },
          }}
        />
      </Dialog>,
    );

    const addWindow = screen.getByRole('button', { name: '添加窗口' });
    fireEvent.click(addWindow);
    expect(screen.getByRole('menu', { name: '添加窗口' })).toBeDefined();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('menu', { name: '添加窗口' })).toBeNull();
    expect(onDialogClose).not.toHaveBeenCalled();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onDialogClose).toHaveBeenCalledOnce();
  });

  it('switches chat and search inputs without sharing their state', () => {
    const onMessageChange = vi.fn();
    const onSearchChange = vi.fn();
    render(
      <AppToolbarControls
        definition={{
          content: {
            kind: 'chat-switcher',
            message: {
              label: '聊天输入',
              placeholder: '输入消息',
              value: '保留的草稿',
              onChange: onMessageChange,
            },
            search: {
              label: '搜索聊天记录',
              placeholder: '搜索当前房间聊天记录',
              value: '保留的搜索词',
              onChange: onSearchChange,
            },
          },
        }}
      />,
    );

    const initialMessage = screen.getByRole('textbox', { name: '聊天输入' });
    expect(initialMessage.getAttribute('value')).toBe('保留的草稿');
    expect(screen.queryByRole('searchbox', { name: '搜索聊天记录' })).toBeNull();

    fireEvent.change(initialMessage, { target: { value: '新的草稿' } });
    expect(onMessageChange).toHaveBeenCalledWith('新的草稿');

    fireEvent.click(screen.getByRole('button', { name: '搜索聊天记录' }));
    const search = screen.getByRole('searchbox', { name: '搜索聊天记录' });
    expect(search.getAttribute('value')).toBe('保留的搜索词');
    fireEvent.change(search, { target: { value: '新的搜索词' } });
    expect(onSearchChange).toHaveBeenCalledWith('新的搜索词');
    expect(screen.getByDisplayValue('新的草稿')).toBeDefined();
  });

  it('keeps Chinese input composition local until the candidate is committed', () => {
    const onMessageChange = vi.fn();
    const onSearchChange = vi.fn();
    render(
      <AppToolbarControls
        definition={{
          content: {
            kind: 'chat-switcher',
            message: {
              label: '聊天输入',
              placeholder: '输入消息',
              value: '',
              onChange: onMessageChange,
            },
            search: {
              label: '搜索聊天记录',
              placeholder: '搜索聊天记录',
              value: '',
              onChange: onSearchChange,
            },
          },
        }}
      />,
    );

    const message = screen.getByRole('textbox', { name: '聊天输入' });
    fireEvent.compositionStart(message);
    fireEvent.change(message, { target: { value: 'zhong' } });
    expect(onMessageChange).not.toHaveBeenCalled();
    expect(message.getAttribute('value')).toBe('zhong');
    fireEvent.compositionEnd(message, { data: '中', target: { value: '中' } });
    expect(onMessageChange).toHaveBeenCalledOnce();
    expect(onMessageChange).toHaveBeenCalledWith('中');

    fireEvent.click(screen.getByRole('button', { name: '搜索聊天记录' }));
    const search = screen.getByRole('searchbox', { name: '搜索聊天记录' });
    fireEvent.compositionStart(search);
    fireEvent.change(search, { target: { value: 'xian' } });
    expect(onSearchChange).not.toHaveBeenCalled();
    fireEvent.compositionEnd(search, { data: '线', target: { value: '线' } });
    expect(onSearchChange).toHaveBeenCalledOnce();
    expect(onSearchChange).toHaveBeenCalledWith('线');
  });

  it('updates a toolbar definition without reordering its registration', () => {
    function ChangingToolbar() {
      const [value, setValue] = useState('变化前');
      useAppToolbar({
        content: {
          kind: 'search',
          label: '变化中的工具栏',
          placeholder: '变化中的工具栏',
          value,
          onChange: setValue,
        },
      });
      return <button onClick={() => setValue('变化后')}>更新工具栏</button>;
    }

    function StaticToolbar() {
      useAppToolbar({
        content: {
          kind: 'search',
          label: '固定工具栏',
          placeholder: '固定工具栏',
          value: '固定',
          onChange: vi.fn(),
        },
      });
      return null;
    }

    function ActiveToolbarLabel() {
      const { activeEntry } = useAppToolbarContext();
      const content = activeEntry?.definition.content;
      return <output>{content?.kind === 'search' ? content.label : ''}</output>;
    }

    render(
      <AppToolbarProvider>
        <ChangingToolbar />
        <StaticToolbar />
        <ActiveToolbarLabel />
      </AppToolbarProvider>,
    );

    expect(screen.getByText('固定工具栏')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: '更新工具栏' }));
    expect(screen.getByText('固定工具栏')).toBeDefined();
  });
});
