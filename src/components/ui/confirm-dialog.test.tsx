/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConfirmDialog } from './confirm-dialog';
import { Dialog } from './dialog';

afterEach(cleanup);

describe('ConfirmDialog', () => {
  it('renders title, description, consequence, and focuses cancel button by default', () => {
    render(
      <ConfirmDialog
        open
        onOpenChange={vi.fn()}
        title="删除空间"
        description="确定要删除「夜幕调查局」吗？"
        consequence="删除后所有房间与记录将无法恢复。"
        variant="destructive"
        confirmLabel="确认删除"
        onConfirm={vi.fn()}
      />,
    );

    expect(screen.getByRole('heading', { name: '删除空间' })).toBeDefined();
    expect(screen.getByText('确定要删除「夜幕调查局」吗？')).toBeDefined();
    expect(screen.getByText('删除后所有房间与记录将无法恢复。')).toBeDefined();

    const cancelButton = screen.getByRole('button', { name: '取消' });
    expect(document.activeElement).toBe(cancelButton);
  });

  it('invokes onConfirm when confirm button is clicked', () => {
    const onConfirm = vi.fn();
    render(
      <ConfirmDialog
        open
        onOpenChange={vi.fn()}
        title="确认归档"
        confirmLabel="归档"
        onConfirm={onConfirm}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: '归档' }));
    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it('closes on Escape and respects nested dialog stack order', () => {
    const onOuterClose = vi.fn();
    const onConfirmOpenChange = vi.fn();

    const view = render(
      <Dialog title="外层弹窗" onClose={onOuterClose}>
        <p>外层内容</p>
        <ConfirmDialog
          open
          onOpenChange={onConfirmOpenChange}
          title="二次确认"
          onConfirm={vi.fn()}
        />
      </Dialog>,
    );

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onConfirmOpenChange).toHaveBeenCalledWith(false);
    expect(onOuterClose).not.toHaveBeenCalled();

    view.rerender(
      <Dialog title="外层弹窗" onClose={onOuterClose}>
        <p>外层内容</p>
        <ConfirmDialog
          open={false}
          onOpenChange={onConfirmOpenChange}
          title="二次确认"
          onConfirm={vi.fn()}
        />
      </Dialog>,
    );

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onOuterClose).toHaveBeenCalledOnce();
  });

  it('disables actions while pending and displays error message', () => {
    render(
      <ConfirmDialog
        open
        onOpenChange={vi.fn()}
        title="解散空间"
        pending
        error="操作失败，请重试"
        onConfirm={vi.fn()}
      />,
    );

    expect(screen.getByRole('alert').textContent).toBe('操作失败，请重试');
    expect((screen.getByRole('button', { name: '取消' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: '确认' }) as HTMLButtonElement).disabled).toBe(true);
  });
});
