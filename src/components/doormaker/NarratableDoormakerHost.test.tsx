/** @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { HostTransport } from 'doormaker/host';
import { createRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  NarratableDoormakerHost,
  mapStyleTokensToTailwind,
  type NarratableDoormakerHostHandle,
} from './NarratableDoormakerHost';

type HostToGuestMsg = Parameters<HostTransport['send']>[0];
type GuestToHostMsg = Parameters<Parameters<HostTransport['subscribe']>[0]>[0];
type MutationBatchMsg = Extract<GuestToHostMsg, { kind: 'mutations' }>;

interface TestMemoryTransportPair {
  host: HostTransport;
  sendFromGuest: (message: GuestToHostMsg) => void;
  sentByHost: HostToGuestMsg[];
}

function createTestMemoryTransportPair(): TestMemoryTransportPair {
  const hostListeners = new Set<(message: GuestToHostMsg) => void>();
  const sentByHost: HostToGuestMsg[] = [];
  let closed = false;

  const host: HostTransport = {
    send(message) {
      if (closed) return;
      sentByHost.push(message);
    },
    subscribe(listener) {
      hostListeners.add(listener);
      return () => {
        hostListeners.delete(listener);
      };
    },
    close() {
      closed = true;
      hostListeners.clear();
    },
  };

  return {
    host,
    sentByHost,
    sendFromGuest(message) {
      if (closed) return;
      for (const listener of Array.from(hostListeners)) {
        listener(message);
      }
    },
  };
}

function buildShowcaseBatch(): MutationBatchMsg {
  return {
    kind: 'mutations',
    seq: 1,
    ops: [
      {
        op: 'createElement',
        id: 1,
        type: 'Panel',
        props: {
          title: '工作面板',
          padding: 'md',
          bordered: true,
          styleTokens: {
            gap: 3,
            bg: 'surface',
            rounded: 'card',
            border: true,
            borderColor: 'subtle',
          },
        },
        events: [],
      },
      { op: 'appendChild', parentId: 0, childId: 1 },

      {
        op: 'createElement',
        id: 2,
        type: 'Text',
        props: { variant: 'body', tone: 'muted' },
        events: [],
      },
      { op: 'createText', id: 3, text: '沙箱渲染内容' },
      { op: 'appendChild', parentId: 2, childId: 3 },
      { op: 'appendChild', parentId: 1, childId: 2 },

      {
        op: 'createElement',
        id: 4,
        type: 'Button',
        props: {
          label: '执行操作',
          variant: 'danger',
          size: 'sm',
          active: true,
        },
        events: ['onClick'],
      },
      { op: 'appendChild', parentId: 1, childId: 4 },

      {
        op: 'createElement',
        id: 5,
        type: 'Select',
        props: {
          value: 'alpha',
          placeholder: '选择模式',
          ariaLabel: '运行模式',
          options: [
            { value: 'alpha', label: '标准模式' },
            { value: 'beta', label: '紧凑模式' },
          ],
        },
        events: ['onChange'],
      },
      { op: 'appendChild', parentId: 1, childId: 5 },

      {
        op: 'createElement',
        id: 6,
        type: 'Input',
        props: {
          value: '初始文本',
          type: 'text',
          placeholder: '输入指令',
          ariaLabel: '指令输入框',
        },
        events: ['onChange', 'onSubmit'],
      },
      { op: 'appendChild', parentId: 1, childId: 6 },

      {
        op: 'createElement',
        id: 7,
        type: 'Tabs',
        props: {
          value: 'overview',
          options: [
            { value: 'overview', label: '概览', badge: '3' },
            { value: 'details', label: '详情' },
            { value: 'locked', label: '禁用项', disabled: true },
          ],
        },
        events: ['onChange'],
      },
      { op: 'appendChild', parentId: 1, childId: 7 },

      {
        op: 'createElement',
        id: 8,
        type: 'Meter',
        props: {
          label: '进度指标',
          value: 42,
          max: 100,
          tone: 'danger',
          unit: 'pt',
        },
        events: [],
      },
      { op: 'appendChild', parentId: 1, childId: 8 },

      {
        op: 'createElement',
        id: 9,
        type: 'Checkbox',
        props: {
          checked: false,
          label: '启用自动同步',
        },
        events: ['onChange'],
      },
      { op: 'appendChild', parentId: 1, childId: 9 },

      {
        op: 'createElement',
        id: 10,
        type: 'Textarea',
        props: {
          value: '备注信息',
          placeholder: '填写备注',
          rows: 3,
          ariaLabel: '备注框',
        },
        events: ['onChange'],
      },
      { op: 'appendChild', parentId: 1, childId: 10 },

      {
        op: 'createElement',
        id: 11,
        type: 'Badge',
        props: {
          label: '运行中',
          tone: 'accent',
          dot: true,
        },
        events: [],
      },
      { op: 'appendChild', parentId: 1, childId: 11 },
    ],
  };
}

beforeEach(() => {
  document.documentElement.setAttribute('data-theme', 'cinematic');
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  document.documentElement.removeAttribute('data-theme');
});

describe('NarratableDoormakerHost', () => {
  it('renders Narratable UI primitives with zero native <select> and transitions loadingFallback', () => {
    const pair = createTestMemoryTransportPair();

    const { container } = render(
      <NarratableDoormakerHost
        transport={pair.host}
        loadingFallback={<div data-testid="loading-fallback">正在加载沙箱</div>}
      />,
    );

    expect(screen.getByTestId('loading-fallback')).toBeDefined();

    act(() => {
      pair.sendFromGuest({ kind: 'ready', version: '0.1.0' });
      pair.sendFromGuest(buildShowcaseBatch());
    });

    expect(screen.queryByTestId('loading-fallback')).toBeNull();

    // Zero native <select> elements
    expect(container.querySelectorAll('select')).toHaveLength(0);

    // Panel & Text
    expect(screen.getByText('工作面板')).toBeDefined();
    expect(screen.getByText('沙箱渲染内容')).toBeDefined();

    // Select renders Narratable combobox
    const combobox = screen.getByRole('combobox', { name: '运行模式' });
    expect(combobox.textContent).toContain('标准模式');

    // Tabs renders role="tablist" & role="tab"
    const tablist = screen.getByRole('tablist');
    expect(tablist).toBeDefined();
    const overviewTab = screen.getByRole('tab', { name: /概览/ });
    expect(overviewTab.getAttribute('aria-selected')).toBe('true');

    // Meter renders role="meter" with tabular-nums value
    const meter = screen.getByRole('meter', { name: '进度指标' });
    expect(meter.getAttribute('aria-valuenow')).toBe('42');
    expect(meter.getAttribute('aria-valuemax')).toBe('100');
    expect(meter.textContent).toContain('42 / 100 pt');

    // Button maps active & danger styling
    const actionBtn = screen.getByRole('button', { name: '执行操作' });
    expect(actionBtn.getAttribute('aria-pressed')).toBe('true');
    expect(actionBtn.className).toContain('border-accent/40');
    expect(actionBtn.className).toContain('bg-accent/15');
    expect(actionBtn.className).toContain('text-accent');

    // Checkbox, Input, Textarea, Badge
    const checkbox = screen.getByRole('checkbox', { name: '启用自动同步' }) as HTMLInputElement;
    expect(checkbox.checked).toBe(false);
    expect(screen.getByRole('textbox', { name: '指令输入框' })).toBeDefined();
    expect(screen.getByRole('textbox', { name: '备注框' }).className).toContain('scroll-thin');
    expect(screen.getByText('运行中')).toBeDefined();

    // StyleTokens mapped to real Narratable Tailwind classes
    const panelEl = container.querySelector('.dm-panel');
    expect(panelEl?.className).toContain('gap-3');
    expect(panelEl?.className).toContain('bg-surface');
    expect(panelEl?.className).toContain('rounded-card');
    expect(panelEl?.className).toContain('border-border-subtle');
  });

  it('delivers initialProps via init handshake and supports imperative ref.push()', () => {
    const pair = createTestMemoryTransportPair();
    const onReady = vi.fn();
    const hostRef = createRef<NarratableDoormakerHostHandle>();
    const initialProps = { entityId: 'item-42', mode: 'edit' };

    render(
      <NarratableDoormakerHost
        ref={hostRef}
        transport={pair.host}
        initialProps={initialProps}
        onReady={onReady}
      />,
    );

    act(() => {
      pair.sendFromGuest({ kind: 'ready', version: '0.1.0' });
    });

    expect(onReady).toHaveBeenCalledOnce();

    const initMessages = pair.sentByHost.filter((msg) => msg.kind === 'init');
    expect(initMessages.length).toBeGreaterThanOrEqual(1);
    const lastInit = initMessages[initMessages.length - 1];
    expect(lastInit).toEqual({
      kind: 'init',
      theme: 'dark',
      initialProps,
    });

    act(() => {
      hostRef.current?.push('state.patch', { version: 7 });
    });

    expect(pair.sentByHost).toContainEqual({
      kind: 'hostPush',
      topic: 'state.patch',
      payload: { version: 7 },
    });
  });

  it('dispatches onRpcRequest and returns rpcResponse for both success and error', async () => {
    const pair = createTestMemoryTransportPair();
    const onRpcRequest = vi.fn(async (method: string, input: unknown) => {
      if (method === 'echo') {
        return { ok: true, echoed: input };
      }
      throw new Error(`unsupported method: ${method}`);
    });

    render(<NarratableDoormakerHost transport={pair.host} onRpcRequest={onRpcRequest} />);

    act(() => {
      pair.sendFromGuest({
        kind: 'rpcRequest',
        reqId: 101,
        method: 'echo',
        input: { count: 3 },
      });
      pair.sendFromGuest({
        kind: 'rpcRequest',
        reqId: 102,
        method: 'boom',
      });
    });

    await waitFor(() => {
      const responses = pair.sentByHost.filter((msg) => msg.kind === 'rpcResponse');
      expect(responses).toHaveLength(2);
    });

    expect(onRpcRequest).toHaveBeenCalledWith('echo', { count: 3 });
    expect(onRpcRequest).toHaveBeenCalledWith('boom', undefined);

    expect(pair.sentByHost).toContainEqual({
      kind: 'rpcResponse',
      reqId: 101,
      result: { ok: true, echoed: { count: 3 } },
    });
    expect(pair.sentByHost).toContainEqual({
      kind: 'rpcResponse',
      reqId: 102,
      error: 'unsupported method: boom',
    });
  });

  it('forwards Button, Tabs, Checkbox, Select, Textarea, and Input Enter events without submitting outer forms', () => {
    const pair = createTestMemoryTransportPair();
    const onOuterFormSubmit = vi.fn((event: { preventDefault: () => void }) => {
      event.preventDefault();
    });

    render(
      <form onSubmit={onOuterFormSubmit}>
        <NarratableDoormakerHost transport={pair.host} />
      </form>,
    );

    act(() => {
      pair.sendFromGuest({ kind: 'ready', version: '0.1.0' });
      pair.sendFromGuest(buildShowcaseBatch());
    });

    // Button click -> onClick event
    fireEvent.click(screen.getByRole('button', { name: '执行操作' }));

    // Tabs click -> onChange event
    fireEvent.click(screen.getByRole('tab', { name: '详情' }));

    // Tabs keyboard ArrowRight (wraps over disabled tab) -> onChange event
    fireEvent.keyDown(screen.getByRole('tablist'), { key: 'ArrowRight' });

    // Checkbox toggle -> onChange event
    fireEvent.click(screen.getByRole('checkbox', { name: '启用自动同步' }));

    // Input change + Enter -> onChange & onSubmit without triggering outer form submit
    const input = screen.getByRole('textbox', { name: '指令输入框' });
    fireEvent.change(input, { target: { value: '测试提交' } });
    const enterNotCanceled = fireEvent.keyDown(input, { key: 'Enter' });
    expect(enterNotCanceled).toBe(false);
    expect(onOuterFormSubmit).not.toHaveBeenCalled();

    // Select option pick -> onChange event
    fireEvent.click(screen.getByRole('combobox', { name: '运行模式' }));
    fireEvent.click(screen.getByRole('option', { name: '紧凑模式' }));

    // Textarea change -> onChange event
    fireEvent.change(screen.getByRole('textbox', { name: '备注框' }), {
      target: { value: '更新后的备注' },
    });

    const events = pair.sentByHost.filter((msg) => msg.kind === 'event');
    expect(events).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'event', nodeId: 4, eventName: 'onClick' }),
        expect.objectContaining({
          kind: 'event',
          nodeId: 7,
          eventName: 'onChange',
          payload: 'details',
        }),
        expect.objectContaining({
          kind: 'event',
          nodeId: 9,
          eventName: 'onChange',
          payload: true,
        }),
        expect.objectContaining({
          kind: 'event',
          nodeId: 6,
          eventName: 'onChange',
          payload: '测试提交',
        }),
        expect.objectContaining({
          kind: 'event',
          nodeId: 6,
          eventName: 'onSubmit',
          payload: '测试提交',
        }),
        expect.objectContaining({
          kind: 'event',
          nodeId: 5,
          eventName: 'onChange',
          payload: 'beta',
        }),
        expect.objectContaining({
          kind: 'event',
          nodeId: 10,
          eventName: 'onChange',
          payload: '更新后的备注',
        }),
      ]),
    );
  });

  it('syncs theme messages when document data-theme changes between cinematic and pure-white', async () => {
    const pair = createTestMemoryTransportPair();

    render(<NarratableDoormakerHost transport={pair.host} />);

    act(() => {
      pair.sendFromGuest({ kind: 'ready', version: '0.1.0' });
    });

    act(() => {
      document.documentElement.setAttribute('data-theme', 'pure-white');
    });

    await waitFor(() => {
      expect(pair.sentByHost).toContainEqual({ kind: 'theme', theme: 'light' });
    });

    act(() => {
      document.documentElement.setAttribute('data-theme', 'cinematic');
    });

    await waitFor(() => {
      expect(pair.sentByHost).toContainEqual({ kind: 'theme', theme: 'dark' });
    });
  });

  it('maps StyleTokens statically to canonical Narratable Tailwind classes', () => {
    expect(
      mapStyleTokensToTailwind({
        display: 'grid',
        gridCols: 3,
        gap: 2,
        px: 3,
        py: 2,
        rounded: 'control',
        bg: 'surface-muted',
        textSize: 'xs',
        fontWeight: 'medium',
        textColor: 'text-muted',
        overflowY: 'auto',
        border: true,
        borderColor: 'default',
      }),
    ).toBe(
      'grid grid-cols-3 gap-2 px-3 py-2 rounded-control bg-surface-muted text-xs font-medium text-text-muted overflow-y-auto scroll-thin border border-border',
    );
    expect(mapStyleTokensToTailwind(undefined)).toBe('');
  });

  it('creates and terminates a Blob Worker transport when scriptCode is provided, and reports startup errors', () => {
    const terminate = vi.fn();
    const postMessage = vi.fn();
    const addEventListener = vi.fn();
    const removeEventListener = vi.fn();
    const createObjectURLSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-worker');
    const revokeObjectURLSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

    const originalWorker = globalThis.Worker;

    class MockWorker {
      postMessage = postMessage;
      addEventListener = addEventListener;
      removeEventListener = removeEventListener;
      terminate = terminate;
    }

    Object.defineProperty(globalThis, 'Worker', {
      configurable: true,
      writable: true,
      value: MockWorker,
    });

    try {
      const { unmount } = render(<NarratableDoormakerHost scriptCode="export {};" />);
      expect(createObjectURLSpy).toHaveBeenCalledOnce();
      expect(postMessage).toHaveBeenCalledWith({ kind: 'init', theme: 'dark' });

      unmount();
      expect(terminate).toHaveBeenCalledOnce();
      expect(revokeObjectURLSpy).toHaveBeenCalledWith('blob:mock-worker');

      const onError = vi.fn();
      class ThrowingWorker {
        constructor() {
          throw new Error('worker blocked');
        }
      }
      Object.defineProperty(globalThis, 'Worker', {
        configurable: true,
        writable: true,
        value: ThrowingWorker,
      });

      render(<NarratableDoormakerHost scriptCode="export {};" onError={onError} />);
      expect(onError).toHaveBeenCalledTimes(1);
      expect(onError.mock.calls[0]?.[0]).toBeInstanceOf(Error);
      expect(onError.mock.calls[0]?.[0]?.message).toBe('worker blocked');
    } finally {
      createObjectURLSpy.mockRestore();
      revokeObjectURLSpy.mockRestore();
      Object.defineProperty(globalThis, 'Worker', {
        configurable: true,
        writable: true,
        value: originalWorker,
      });
    }
  });
});
