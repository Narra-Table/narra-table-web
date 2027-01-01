/** @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { forwardRef, useImperativeHandle } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BridgeContext, Room } from '@/api/model';
import type {
  NarratableDoormakerHostHandle,
  NarratableDoormakerHostProps,
} from '@/components/doormaker';
import { ApiError } from '@/lib/apiClient';
import { PluginWindow, type PluginFocusCharacterRequest } from './PluginWindow';

const apiMocks = vi.hoisted(() => ({
  windowContext: vi.fn(),
  capabilities: vi.fn(),
  pluginWindowAsset: vi.fn(),
  runRoomQuery: vi.fn(),
  submitInvocation: vi.fn(),
}));

const realtimeMocks = vi.hoisted(() => ({
  changeVersion: 0,
  trackInvocation: vi.fn(),
}));

const doormakerMocks = vi.hoisted(() => ({
  push: vi.fn(),
  lastProps: null as NarratableDoormakerHostProps | null,
  renderCount: 0,
}));

vi.mock('@/api', () => ({
  windowContext: apiMocks.windowContext,
  capabilities: apiMocks.capabilities,
  pluginWindowAsset: apiMocks.pluginWindowAsset,
  runRoomQuery: apiMocks.runRoomQuery,
  submitInvocation: apiMocks.submitInvocation,
}));

vi.mock('@/lib/realtimeClient', () => ({
  useRoomRealtime: () => ({
    state: {
      changeVersion: realtimeMocks.changeVersion,
    },
  }),
  realtimeCoordinator: {
    trackInvocation: realtimeMocks.trackInvocation,
  },
}));

vi.mock('@/components/doormaker', () => ({
  NarratableDoormakerHost: forwardRef<NarratableDoormakerHostHandle, NarratableDoormakerHostProps>(
    function MockNarratableDoormakerHost(props, ref) {
      doormakerMocks.lastProps = props;
      doormakerMocks.renderCount += 1;

      useImperativeHandle(
        ref,
        () => ({
          push(topic: string, payload?: unknown) {
            doormakerMocks.push(topic, payload);
          },
        }),
        [],
      );

      return (
        <div data-testid="mock-doormaker-host" data-script={props.scriptCode}>
          {props.loadingFallback}
        </div>
      );
    },
  ),
}));

const joinedRoom: Room = {
  roomId: 'room-1',
  spaceId: 'space-1',
  name: '主剧场',
  description: '',
  visibility: 'space',
  unreadCount: 0,
  orderRevision: '1',
  joined: true,
};

function makeContext(overrides?: Partial<BridgeContext['plugin']>): BridgeContext {
  return {
    roomId: 'room-1',
    viewerUserId: 'user-1',
    plugin: {
      pluginId: 'demo.rules',
      implementationVersion: '1.2.0',
      contractVersion: '1',
      schemaVersion: '1',
      contentDigest: 'digest-123',
      entry: 'plugin.js',
      capabilities: ['character.read', 'character.write'],
      actions: [],
      queries: [],
      windows: [
        {
          windowId: 'sheet',
          entry: 'window/sheet.js',
          mode: 'doormaker',
          slot: 'room',
          title: '调查员角色卡',
        },
        {
          windowId: 'character-editor',
          entry: 'window/character-editor.js',
          mode: 'doormaker',
          slot: 'characterEditor',
          title: '角色卡编辑器',
        },
      ],
      dependencies: [],
      ...overrides,
    },
    view: {
      messages: [],
      characters: [],
      members: [],
      roomStates: [],
      orderRevision: '1',
    },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  realtimeMocks.changeVersion = 0;
  doormakerMocks.lastProps = null;
  doormakerMocks.renderCount = 0;
  apiMocks.capabilities.mockResolvedValue({
    status: 200,
    data: {
      bridgeMethods: ['context', 'query', 'invoke', 'subscribe', 'close'],
    },
  });
});

afterEach(() => {
  cleanup();
});

describe('PluginWindow', () => {
  it('loads single JS entry for doormaker mode without iframe, dispatches RPCs, and pushes realtime/focus updates', async () => {
    const ctx = makeContext();
    const onCloseWindow = vi.fn();
    apiMocks.windowContext.mockResolvedValue({ status: 200, data: ctx });
    apiMocks.pluginWindowAsset.mockResolvedValue({
      status: 200,
      data: '/* doormaker bundle */ export {};',
    });
    apiMocks.runRoomQuery.mockResolvedValue({
      status: 200,
      data: { revision: '3', data: { hp: 12 } },
    });
    apiMocks.submitInvocation.mockResolvedValue({
      status: 202,
      data: {
        clientOperationId: 'op-1',
        invocationId: 'inv-42',
        status: 'queued',
      },
    });

    const initialFocus: PluginFocusCharacterRequest = {
      roomCharacterId: 'rc-1',
      requestId: 1,
    };

    const { container, rerender } = render(
      <PluginWindow
        room={joinedRoom}
        focusCharacter={initialFocus}
        onCloseWindow={onCloseWindow}
        onJoinRoom={async () => {}}
      />,
    );

    const host = await screen.findByTestId('mock-doormaker-host');
    expect(host.getAttribute('data-script')).toBe('/* doormaker bundle */ export {};');

    // Only single JS asset fetched; zero iframe and zero native <select> in DOM
    expect(apiMocks.pluginWindowAsset).toHaveBeenCalledTimes(1);
    expect(apiMocks.pluginWindowAsset).toHaveBeenCalledWith('demo.rules', 'sheet', 'sheet.js', {
      roomId: 'room-1',
      digest: 'digest-123',
    });
    expect(container.querySelectorAll('iframe')).toHaveLength(0);
    expect(container.querySelectorAll('select')).toHaveLength(0);

    // Wrapper provides scroll container and header displays window title (not characterEditor)
    expect(host.parentElement?.className).toContain('overflow-y-auto');
    expect(host.parentElement?.className).toContain('scroll-thin');
    expect(screen.getByText('调查员角色卡')).toBeDefined();
    expect(screen.queryByRole('combobox', { name: '切换插件子窗口' })).toBeNull();
    expect(screen.getByText('正在初始化规则面板…')).toBeDefined();

    // Initial props contain focusCharacterId
    expect(doormakerMocks.lastProps?.initialProps).toEqual({ focusCharacterId: 'rc-1' });
    expect(doormakerMocks.push).not.toHaveBeenCalled();

    const onRpcRequest = doormakerMocks.lastProps?.onRpcRequest;
    expect(onRpcRequest).toBeDefined();

    // 1. context RPC
    await expect(onRpcRequest!('context', undefined)).resolves.toEqual(ctx);

    // 2. query RPC
    await expect(
      onRpcRequest!('query', { name: 'demo.character', input: { roomCharacterId: 'rc-1' } }),
    ).resolves.toEqual({ revision: '3', data: { hp: 12 } });
    expect(apiMocks.runRoomQuery).toHaveBeenCalledWith('room-1', {
      name: 'demo.character',
      input: { roomCharacterId: 'rc-1' },
      expectedPluginDigest: 'digest-123',
    });

    // 3. invoke RPC validates fields and tracks invocation
    await expect(
      onRpcRequest!('invoke', {
        clientOperationId: 'op-1',
        targetAction: 'demo.roll',
        structuredInput: { roomCharacterId: 'rc-1' },
        audience: { kind: 'room' },
      }),
    ).resolves.toEqual({
      clientOperationId: 'op-1',
      invocationId: 'inv-42',
      status: 'queued',
    });
    expect(apiMocks.submitInvocation).toHaveBeenCalledWith({
      clientOperationId: 'op-1',
      targetAction: 'demo.roll',
      structuredInput: { roomCharacterId: 'rc-1' },
      audience: { kind: 'room' },
      roomId: 'room-1',
      expectedPluginDigest: 'digest-123',
    });
    expect(realtimeMocks.trackInvocation).toHaveBeenCalledWith('inv-42');

    // Rejects forbidden invoke keys
    await expect(
      onRpcRequest!('invoke', {
        clientOperationId: 'op-2',
        targetAction: 'demo.roll',
        roomId: 'forged-room',
      }),
    ).rejects.toThrow('invalid_bridge_input');

    // Translates ApiError body.code
    apiMocks.runRoomQuery.mockRejectedValueOnce(
      new ApiError('Revision mismatch', 409, {
        code: 'revision_conflict',
        message: 'Revision mismatch',
      }),
    );
    await expect(onRpcRequest!('query', { name: 'demo.character' })).rejects.toThrow(
      'revision_conflict',
    );

    // 4. Realtime changeVersion does NOT push before subscribe RPC
    realtimeMocks.changeVersion = 1;
    rerender(
      <PluginWindow
        room={joinedRoom}
        focusCharacter={initialFocus}
        onCloseWindow={onCloseWindow}
        onJoinRoom={async () => {}}
      />,
    );
    expect(doormakerMocks.push).not.toHaveBeenCalled();

    // After subscribe RPC, advancing changeVersion pushes 'changed'
    await expect(onRpcRequest!('subscribe', undefined)).resolves.toEqual({ ok: true });
    realtimeMocks.changeVersion = 2;
    rerender(
      <PluginWindow
        room={joinedRoom}
        focusCharacter={initialFocus}
        onCloseWindow={onCloseWindow}
        onJoinRoom={async () => {}}
      />,
    );
    expect(doormakerMocks.push).toHaveBeenCalledWith('changed', undefined);

    // 5. focusCharacter update with new requestId pushes 'focusCharacter' once
    doormakerMocks.push.mockClear();
    rerender(
      <PluginWindow
        room={joinedRoom}
        focusCharacter={{ roomCharacterId: 'rc-2', requestId: 2 }}
        onCloseWindow={onCloseWindow}
        onJoinRoom={async () => {}}
      />,
    );
    expect(doormakerMocks.push).toHaveBeenCalledTimes(1);
    expect(doormakerMocks.push).toHaveBeenCalledWith('focusCharacter', {
      roomCharacterId: 'rc-2',
    });

    // Re-rendering with same requestId does not re-push
    rerender(
      <PluginWindow
        room={joinedRoom}
        focusCharacter={{ roomCharacterId: 'rc-2', requestId: 2 }}
        onCloseWindow={onCloseWindow}
        onJoinRoom={async () => {}}
      />,
    );
    expect(doormakerMocks.push).toHaveBeenCalledTimes(1);

    // 6. close RPC triggers host close callback
    await expect(onRpcRequest!('close', undefined)).resolves.toEqual({ ok: true });
    expect(onCloseWindow).toHaveBeenCalledOnce();
  });

  it('filters out slot=characterEditor while keeping slot=room and unspecified slot windows in selector', async () => {
    const ctx = makeContext({
      windows: [
        {
          windowId: 'sheet',
          entry: 'window/sheet.js',
          mode: 'doormaker',
          slot: 'room',
          title: '角色卡面板',
        },
        {
          windowId: 'character-editor',
          entry: 'window/character-editor.js',
          mode: 'doormaker',
          slot: 'characterEditor',
          title: '角色卡编辑器',
        },
        {
          windowId: 'reference',
          entry: 'window/reference.js',
          mode: 'doormaker',
          title: '规则速查表',
        },
      ],
    });
    apiMocks.windowContext.mockResolvedValue({ status: 200, data: ctx });
    apiMocks.pluginWindowAsset.mockResolvedValue({ status: 200, data: 'export {};' });

    render(<PluginWindow room={joinedRoom} onJoinRoom={async () => {}} />);

    await screen.findByTestId('mock-doormaker-host');

    const selector = screen.getByRole('combobox', { name: '切换插件子窗口' });
    fireEvent.click(selector);

    expect(screen.getByRole('option', { name: '角色卡面板' })).toBeDefined();
    expect(screen.getByRole('option', { name: '规则速查表' })).toBeDefined();
    expect(screen.queryByRole('option', { name: '角色卡编辑器' })).toBeNull();
  });

  it('surfaces worker runtime errors via onError and recovers when clicking retry', async () => {
    const ctx = makeContext();
    apiMocks.windowContext.mockResolvedValue({ status: 200, data: ctx });
    apiMocks.pluginWindowAsset.mockResolvedValue({ status: 200, data: 'export {};' });

    render(<PluginWindow room={joinedRoom} onJoinRoom={async () => {}} />);

    await screen.findByTestId('mock-doormaker-host');

    act(() => {
      doormakerMocks.lastProps?.onError?.(new Error('Worker 执行崩溃'));
    });

    expect(screen.getByText('Worker 执行崩溃')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: '重试加载' }));

    await waitFor(() => {
      expect(screen.getByTestId('mock-doormaker-host')).toBeDefined();
    });
    expect(apiMocks.pluginWindowAsset).toHaveBeenCalledTimes(2);
  });

  it('keeps legacy iframe sandbox path for mode=iframe and omitted mode', async () => {
    for (const mode of ['iframe' as const, undefined]) {
      vi.clearAllMocks();
      apiMocks.capabilities.mockResolvedValue({
        status: 200,
        data: { bridgeMethods: ['context', 'query', 'invoke', 'subscribe', 'close'] },
      });
      apiMocks.windowContext.mockResolvedValue({
        status: 200,
        data: makeContext({
          windows: [
            {
              windowId: 'legacy-rule',
              entry: 'window/index.html',
              ...(mode ? { mode } : {}),
              title: '旧版规则窗口',
            },
          ],
        }),
      });
      apiMocks.pluginWindowAsset.mockImplementation(async (_pluginId, _windowId, asset) => {
        if (asset === 'index.html') {
          return {
            status: 200,
            data: '<!doctype html><html><head><link rel="stylesheet" href="panel.css"></head><body><div id="root"></div><script src="panel.js"></script></body></html>',
          };
        }
        if (asset === 'panel.js') return { status: 200, data: 'console.log("legacy");' };
        if (asset === 'panel.css') return { status: 200, data: 'body { margin: 0; }' };
        return { status: 404, data: '' };
      });

      const { container, unmount } = render(
        <PluginWindow room={joinedRoom} onJoinRoom={async () => {}} />,
      );

      await waitFor(() => {
        expect(container.querySelector('iframe')).not.toBeNull();
      });

      const iframe = container.querySelector('iframe');
      expect(iframe?.getAttribute('sandbox')).toBe('allow-scripts');
      expect(iframe?.getAttribute('srcdoc')).toContain('console.log("legacy");');
      expect(iframe?.getAttribute('srcdoc')).toContain('body { margin: 0; }');
      expect(screen.queryByTestId('mock-doormaker-host')).toBeNull();
      expect(apiMocks.pluginWindowAsset).toHaveBeenCalledTimes(3);

      unmount();
    }
  });
});
