import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as api from '@/api';
import type { Message, RoomCharacter } from '@/api/model';
import { ApiError } from './apiClient';
import {
  realtimeCoordinator,
  RealtimeCoordinator,
  resolveWsUrl,
  type WebSocketLike,
} from './realtimeClient';

vi.mock('@/api', () => ({
  messages: vi.fn(async () => ({
    status: 200,
    data: { items: [], hasMore: false },
  })),
  invocation: vi.fn(async (id: string) => ({
    status: 200,
    data: { invocationId: id, status: 'completed' },
  })),
  sendMessage: vi.fn(),
}));

const refreshAccessTokenMock = vi.hoisted(() => vi.fn<() => Promise<string | null>>());
const getAccessTokenMock = vi.hoisted(() => vi.fn<() => string | null>(() => 'token-1'));
const getRefreshTokenMock = vi.hoisted(() => vi.fn<() => string | null>(() => 'refresh-1'));
const clearAuthMock = vi.hoisted(() => vi.fn());
const authClearListeners = vi.hoisted(() => new Set<() => void>());

vi.mock('./authSession', () => ({
  getAccessToken: getAccessTokenMock,
  getRefreshToken: getRefreshTokenMock,
  clearAuth: clearAuthMock,
  refreshAccessToken: refreshAccessTokenMock,
  onAuthCleared: (listener: () => void) => {
    authClearListeners.add(listener);
    return () => {
      authClearListeners.delete(listener);
    };
  },
}));

class MockSocket implements WebSocketLike {
  readyState = 0;
  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null;
  onerror: ((event: Event) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  sent: Array<Record<string, unknown>> = [];

  constructor() {
    this.onmessage = null;
  }

  open() {
    this.readyState = 1;
    this.onopen?.(new Event('open'));
  }

  receive(frame: Record<string, unknown>) {
    this.onmessage?.(new MessageEvent('message', { data: JSON.stringify(frame) }));
  }

  send(data: string) {
    this.sent.push(JSON.parse(data) as Record<string, unknown>);
  }

  close() {
    this.readyState = 3;
    this.onclose?.({} as CloseEvent);
  }
}

function sampleMessage(id: string, text: string, extra: Partial<Message> = {}): Message {
  return {
    messageId: id,
    roomId: 'room-1',
    revision: '1',
    createdAt: '2026-01-01T00:00:10Z',
    canEdit: true,
    canDelete: true,
    audience: { kind: 'room' },
    senderSnapshot: { name: 'GM', avatar: '' },
    blocks: [{ type: 'paragraph', children: [{ type: 'text', text }] }],
    ...extra,
  };
}

function sampleCharacter(id: string, name: string): RoomCharacter {
  return {
    roomCharacterId: id,
    roomId: 'room-1',
    sourceCharacterId: 'char-1',
    sourceRevision: '1',
    revision: '1',
    ruleId: 'mvp.test',
    schemaVersion: '1',
    canPresent: true,
    canAct: true,
    presentation: { name, avatar: '' },
    data: {},
  };
}

describe('RealtimeCoordinator', () => {
  let sockets: MockSocket[];
  let coordinator: RealtimeCoordinator;

  beforeEach(() => {
    sockets = [];
    getAccessTokenMock.mockReturnValue('token-1');
    getRefreshTokenMock.mockReturnValue('refresh-1');
    refreshAccessTokenMock.mockReset();
    clearAuthMock.mockReset();
    vi.mocked(api.messages).mockReset();
    vi.mocked(api.messages).mockResolvedValue({
      status: 200,
      data: { items: [], hasMore: false, nextCursor: '' },
      headers: new Headers(),
    });
    vi.mocked(api.invocation).mockReset();
    vi.mocked(api.invocation).mockImplementation(async (id: string) => ({
      status: 200,
      data: { invocationId: id, status: 'completed' },
      headers: new Headers(),
    }));

    coordinator = new RealtimeCoordinator(() => {
      const ws = new MockSocket();
      sockets.push(ws);
      return ws;
    });
  });

  afterEach(() => {
    coordinator.dispose();
    vi.useRealTimers();
  });

  it('authenticates, subscribes, applies snapshot + batch, and throttles rapid checkpoint resubscribes', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));

    const unsub = coordinator.subscribeRoom('room-1', () => {});
    expect(sockets).toHaveLength(1);
    const ws = sockets[0]!;
    ws.open();

    expect(ws.sent[0]).toEqual({ type: 'auth', accessToken: 'token-1' });
    ws.receive({ type: 'auth.accepted', userId: 'u-1' });

    const subFrame = ws.sent[1]!;
    expect(subFrame.type).toBe('subscribe');
    expect(subFrame.roomId).toBe('room-1');
    const syncId = String(subFrame.syncId);

    ws.receive({
      type: 'sync.snapshot',
      syncId,
      checkpoint: '1:10',
      view: {
        messages: [sampleMessage('m-1', '开场')],
        characters: [sampleCharacter('rc-1', '调查员甲')],
      },
    });

    expect(coordinator.getRoomState('room-1').synced).toBe(true);
    expect(coordinator.getRoomState('room-1').messages).toHaveLength(1);
    expect(coordinator.getRoomState('room-1').characters).toHaveLength(1);

    // Apply incremental batch
    ws.receive({
      type: 'sync.batch',
      syncId,
      before: '1:10',
      after: '1:12',
      changes: {
        messages: [sampleMessage('m-2', '推门进入', { createdAt: '2026-01-01T00:00:20Z' })],
        removedMessageIds: [],
        characters: [],
        removedCharacterIds: ['rc-1'],
      },
    });

    expect(coordinator.getRoomState('room-1').checkpoint).toBe('1:12');
    expect(coordinator.getRoomState('room-1').messages.map((m) => m.messageId)).toEqual([
      'm-1',
      'm-2',
    ]);
    expect(coordinator.getRoomState('room-1').characters).toHaveLength(0);

    // First checkpoint gap triggers immediate resubscribe
    ws.receive({
      type: 'sync.batch',
      syncId,
      before: '1:99',
      after: '1:100',
      changes: { messages: [], removedMessageIds: [], characters: [], removedCharacterIds: [] },
    });

    expect(ws.sent.at(-2)).toEqual({ type: 'unsubscribe', syncId });
    const nextSyncId = String(ws.sent.at(-1)?.syncId);
    expect(ws.sent.at(-1)?.type).toBe('subscribe');
    expect(nextSyncId).not.toBe(syncId);

    // Rapid second mismatch within throttle window does NOT immediately spam another subscribe
    const sentCountBeforeBurst = ws.sent.length;
    ws.receive({
      type: 'sync.heartbeat',
      syncId: nextSyncId,
      checkpoint: '9:999',
    });
    expect(ws.sent).toHaveLength(sentCountBeforeBurst);

    // Advancing past throttle interval triggers a single coalesced resubscribe
    vi.advanceTimersByTime(1000);
    expect(ws.sent.at(-1)?.type).toBe('subscribe');

    unsub();
    expect(coordinator.getConnectionStatus()).toBe('idle');
  });

  it('preserves clientOperationId across retry when message submission fails', () => {
    const unsub = coordinator.subscribeRoom('room-1', () => {});
    const ws = sockets[0]!;
    ws.open();
    ws.receive({ type: 'auth.accepted', userId: 'u-1' });

    const opId = coordinator.submitMessage({
      roomId: 'room-1',
      presentation: { kind: 'account' },
      blocks: [{ type: 'paragraph', children: [{ type: 'text', text: '.r 1d20' }] }],
      audience: { kind: 'room' },
    });

    const firstSubmit = ws.sent.at(-1)!;
    expect(firstSubmit.type).toBe('message.submit');
    expect((firstSubmit.body as { clientOperationId: string }).clientOperationId).toBe(opId);

    ws.receive({
      type: 'operation.receipt',
      requestId: firstSubmit.requestId,
      error: {
        code: 'rate_limited',
        message: '发送过快',
        requestId: String(firstSubmit.requestId),
      },
    });

    expect(coordinator.getRoomState('room-1').pendingOperations[0]?.status).toBe('failed');

    coordinator.retryOperation('room-1', opId);
    const retrySubmit = ws.sent.at(-1)!;
    expect((retrySubmit.body as { clientOperationId: string }).clientOperationId).toBe(opId);

    unsub();
  });

  it('refreshes access token and reconnects on auth.rejected', async () => {
    refreshAccessTokenMock.mockResolvedValueOnce('token-2');
    getAccessTokenMock.mockReturnValue('token-2');

    const unsub = coordinator.subscribeRoom('room-1', () => {});
    const ws1 = sockets[0]!;
    ws1.open();
    ws1.receive({
      type: 'auth.rejected',
      error: { code: 'unauthorized', message: 'expired', requestId: 'r1' },
    });

    await vi.waitFor(() => {
      expect(refreshAccessTokenMock).toHaveBeenCalledOnce();
      expect(sockets).toHaveLength(2);
    });

    unsub();
  });

  it('does NOT poll historical invocations from snapshot or loadOlderMessages, and handles 404/timeout on new invocations', async () => {
    vi.mocked(api.messages)
      .mockResolvedValueOnce({
        status: 200,
        data: {
          items: [sampleMessage('m-hist-1', '旧检定', { invocationId: 'inv-hist-1' })],
          hasMore: true,
          nextCursor: 'cursor-1',
        },
        headers: new Headers(),
      })
      .mockResolvedValueOnce({
        status: 200,
        data: {
          items: [sampleMessage('m-hist-0', '更早检定', { invocationId: 'inv-hist-0' })],
          hasMore: false,
          nextCursor: '',
        },
        headers: new Headers(),
      });

    const unsub = coordinator.subscribeRoom('room-1', () => {});
    const ws = sockets[0]!;
    ws.open();
    ws.receive({ type: 'auth.accepted', userId: 'u-1' });
    const syncId = String(ws.sent[1]!.syncId);

    ws.receive({
      type: 'sync.snapshot',
      syncId,
      checkpoint: '1:5',
      view: {
        messages: [sampleMessage('m-snap', '快照检定', { invocationId: 'inv-snap-1' })],
        characters: [],
      },
    });

    await vi.waitFor(() => {
      expect(coordinator.getRoomState('room-1').hasMoreHistory).toBe(true);
    });
    await coordinator.loadOlderMessages('room-1');

    // Historical messages from snapshot, primeRoomHistory, and loadOlderMessages must NOT trigger invocation polling!
    expect(api.invocation).not.toHaveBeenCalled();

    // New operation.receipt with queued invocation DOES poll, and stops immediately on ApiError 404
    vi.mocked(api.invocation).mockRejectedValueOnce(new ApiError('Not found', 404));
    ws.receive({
      type: 'operation.receipt',
      requestId: 'req-new',
      receipt: {
        clientOperationId: 'op-new',
        messageId: 'm-new',
        invocationId: 'inv-live-404',
        status: 'queued',
      },
    });

    await vi.waitFor(() => {
      expect(api.invocation).toHaveBeenCalledTimes(1);
      expect(api.invocation).toHaveBeenCalledWith('inv-live-404');
      expect(coordinator.getInvocationStatus('inv-live-404')?.status).toBe('completed');
    });

    unsub();
  });

  it('prevents overlapping invocation polls and terminates polling after consecutive errors or timeout', async () => {
    vi.useFakeTimers();
    const fastCoordinator = new RealtimeCoordinator(() => new MockSocket(), {
      pollIntervalMs: 100,
      maxInvocationPollMs: 5000,
      maxInvocationErrors: 3,
    });

    let resolveSlow!: (res: Awaited<ReturnType<typeof api.invocation>>) => void;
    vi.mocked(api.invocation).mockImplementationOnce(
      () =>
        new Promise((res) => {
          resolveSlow = res;
        }),
    );

    fastCoordinator.trackInvocation('inv-slow');
    expect(api.invocation).toHaveBeenCalledTimes(1);

    // Multiple timer ticks while first poll is still in flight must NOT stack overlapping requests
    await vi.advanceTimersByTimeAsync(350);
    expect(api.invocation).toHaveBeenCalledTimes(1);

    resolveSlow({
      status: 200,
      data: { invocationId: 'inv-slow', status: 'running' },
      headers: new Headers(),
    });
    await Promise.resolve();
    expect(fastCoordinator.getInvocationStatus('inv-slow')?.status).toBe('running');

    // Consecutive 500 errors hit maxInvocationErrors (3) and terminate polling as failed
    vi.mocked(api.invocation)
      .mockRejectedValueOnce(new ApiError('Server error', 500))
      .mockRejectedValueOnce(new ApiError('Server error', 500))
      .mockRejectedValueOnce(new ApiError('Server error', 500));

    await vi.advanceTimersByTimeAsync(3000);
    expect(fastCoordinator.getInvocationStatus('inv-slow')?.status).toBe('failed');

    const callCountAfterTermination = vi.mocked(api.invocation).mock.calls.length;
    await vi.advanceTimersByTimeAsync(2000);
    expect(vi.mocked(api.invocation).mock.calls.length).toBe(callCountAfterTermination);

    fastCoordinator.dispose();
  });

  it('ignores edits to unloaded older messages in sync.batch instead of pushing them to the bottom', () => {
    const unsub = coordinator.subscribeRoom('room-1', () => {});
    const ws = sockets[0]!;
    ws.open();
    ws.receive({ type: 'auth.accepted', userId: 'u-1' });
    const syncId = String(ws.sent[1]!.syncId);

    ws.receive({
      type: 'sync.snapshot',
      syncId,
      checkpoint: '1:10',
      view: {
        messages: [
          sampleMessage('m-10', '当前窗口起点', { createdAt: '2026-01-02T10:00:00Z' }),
          sampleMessage('m-11', '当前最新消息', { createdAt: '2026-01-02T10:01:00Z' }),
        ],
        characters: [],
      },
    });

    // Edit of an unloaded message from yesterday arrives in sync.batch
    ws.receive({
      type: 'sync.batch',
      syncId,
      before: '1:10',
      after: '1:11',
      changes: {
        messages: [
          sampleMessage('m-ancient', '昨天的旧消息被编辑', {
            createdAt: '2026-01-01T08:00:00Z',
            editedAt: '2026-01-02T10:02:00Z',
            invocationId: 'inv-ancient',
          }),
        ],
        removedMessageIds: [],
        characters: [],
        removedCharacterIds: [],
      },
    });

    expect(coordinator.getRoomState('room-1').messages.map((m) => m.messageId)).toEqual([
      'm-10',
      'm-11',
    ]);
    expect(api.invocation).not.toHaveBeenCalled();

    unsub();
  });

  it('resets active socket, rooms, pending operations, and invocation polling when onAuthCleared fires', () => {
    expect(authClearListeners.size).toBeGreaterThan(0);

    const unsub = realtimeCoordinator.subscribeRoom('room-logout', () => {});
    realtimeCoordinator.submitMessage({
      roomId: 'room-logout',
      presentation: { kind: 'account' },
      blocks: [{ type: 'paragraph', children: [{ type: 'text', text: '测试登出清理' }] }],
      audience: { kind: 'room' },
    });
    realtimeCoordinator.trackInvocation('inv-logout-1');
    expect(realtimeCoordinator.getInvocationStatus('inv-logout-1')?.status).toBe('queued');

    for (const listener of authClearListeners) {
      listener();
    }

    expect(realtimeCoordinator.getConnectionStatus()).toBe('idle');
    expect(realtimeCoordinator.getInvocationStatus('inv-logout-1')).toBeUndefined();
    expect(realtimeCoordinator.getRoomState('room-logout').pendingOperations).toEqual([]);
    expect(realtimeCoordinator.getRoomState('room-logout').messages).toEqual([]);

    unsub();
  });

  it('derives ws/wss URL from VITE_API_BASE_URL before falling back to window.location', () => {
    expect(
      resolveWsUrl('https://api.narratable.example', {
        protocol: 'http:',
        host: 'localhost:5173',
      }),
    ).toBe('wss://api.narratable.example/api/v2/ws');

    expect(
      resolveWsUrl('http://127.0.0.1:5298/', {
        protocol: 'https:',
        host: 'app.narratable.example',
      }),
    ).toBe('ws://127.0.0.1:5298/api/v2/ws');

    expect(
      resolveWsUrl('', {
        protocol: 'https:',
        host: 'app.narratable.example',
      }),
    ).toBe('wss://app.narratable.example/api/v2/ws');
  });
});
