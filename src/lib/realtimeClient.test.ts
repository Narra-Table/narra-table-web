import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as api from '@/api';
import type { Message, RoomCharacter, RoomState } from '@/api/model';
import { ApiError } from './apiClient';
import {
  formatOperationError,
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
    position: 1024,
    source: 'user',
    createdAt: '2026-01-01T00:00:10Z',
    canEdit: true,
    canDelete: true,
    canRecall: true,
    canRestore: false,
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
    kind: 'character',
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

function sampleRoomState(
  namespace: string,
  key: string,
  data: unknown,
  extra: Partial<RoomState> = {},
): RoomState {
  return {
    roomId: 'room-1',
    namespace,
    key,
    revision: '1',
    data,
    updatedAt: '2026-01-01T00:00:10Z',
    updatedBy: 'u-1',
    ...extra,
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
      data: { items: [], hasMore: false, nextCursor: '', orderRevision: '1' },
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
        orderRevision: '1',
        messages: [sampleMessage('m-1', '开场', { position: 1024 })],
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
        messages: [
          sampleMessage('m-2', '推门进入', { position: 2048, createdAt: '2026-01-01T00:00:20Z' }),
        ],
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
          items: [
            sampleMessage('m-hist-1', '旧检定', { position: 512, invocationId: 'inv-hist-1' }),
          ],
          hasMore: true,
          nextCursor: 'cursor-1',
          orderRevision: '1',
        },
        headers: new Headers(),
      })
      .mockResolvedValueOnce({
        status: 200,
        data: {
          items: [
            sampleMessage('m-hist-0', '更早检定', { position: 256, invocationId: 'inv-hist-0' }),
          ],
          hasMore: false,
          nextCursor: '',
          orderRevision: '1',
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
          sampleMessage('m-10', '当前窗口起点', {
            position: 2048,
            createdAt: '2026-01-02T10:00:00Z',
          }),
          sampleMessage('m-11', '当前最新消息', {
            position: 3072,
            createdAt: '2026-01-02T10:01:00Z',
          }),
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
            position: 1024,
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

  it('orders messages primarily by position even when createdAt timestamps are identical', () => {
    const unsub = coordinator.subscribeRoom('room-pos', () => {});
    const ws = sockets[0]!;
    ws.open();
    ws.receive({ type: 'auth.accepted', userId: 'u-1' });
    const syncId = String(ws.sent[1]!.syncId);

    const sameTs = '2026-06-01T10:00:00.000Z';
    ws.receive({
      type: 'sync.snapshot',
      syncId,
      checkpoint: '1:5',
      view: {
        orderRevision: '1',
        messages: [
          sampleMessage('m-c', '第三条', { position: 3072, createdAt: sameTs }),
          sampleMessage('m-a', '第一条', { position: 1024, createdAt: sameTs }),
        ],
        characters: [],
      },
    });

    ws.receive({
      type: 'sync.batch',
      syncId,
      before: '1:5',
      after: '1:6',
      changes: {
        messages: [
          sampleMessage('m-b', '插在中间', { position: 1536, createdAt: sameTs }),
          sampleMessage('m-a2', '同 position 按 messageId 排序', {
            position: 1024,
            createdAt: sameTs,
          }),
        ],
        removedMessageIds: [],
        characters: [],
        removedCharacterIds: [],
      },
    });

    expect(coordinator.getRoomState('room-pos').messages.map((m) => m.messageId)).toEqual([
      'm-a',
      'm-a2',
      'm-b',
      'm-c',
    ]);

    unsub();
  });

  it('triggers room resync when sync.batch carries a newer orderRevision', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-01T10:00:00Z'));

    const unsub = coordinator.subscribeRoom('room-reorder', () => {});
    const ws = sockets[0]!;
    ws.open();
    ws.receive({ type: 'auth.accepted', userId: 'u-1' });
    const syncId = String(ws.sent[1]!.syncId);

    ws.receive({
      type: 'sync.snapshot',
      syncId,
      checkpoint: '1:10',
      view: {
        orderRevision: '1',
        messages: [
          sampleMessage('m-1', '一', { position: 1024 }),
          sampleMessage('m-2', '二', { position: 2048 }),
        ],
        characters: [],
      },
    });
    expect(coordinator.getRoomState('room-reorder').orderRevision).toBe('1');

    ws.receive({
      type: 'sync.batch',
      syncId,
      before: '1:10',
      after: '1:11',
      changes: {
        orderRevision: '2',
        messages: [sampleMessage('m-2', '二', { position: 512 })],
        removedMessageIds: [],
        characters: [],
        removedCharacterIds: [],
      },
    });

    expect(ws.sent.at(-2)).toEqual({ type: 'unsubscribe', syncId });
    expect(ws.sent.at(-1)?.type).toBe('subscribe');
    const nextSyncId = String(ws.sent.at(-1)?.syncId);

    ws.receive({
      type: 'sync.snapshot',
      syncId: nextSyncId,
      checkpoint: '1:11',
      view: {
        orderRevision: '2',
        messages: [
          sampleMessage('m-2', '二', { position: 512 }),
          sampleMessage('m-1', '一', { position: 1024 }),
        ],
        characters: [],
      },
    });

    expect(coordinator.getRoomState('room-reorder').orderRevision).toBe('2');
    expect(coordinator.getRoomState('room-reorder').messages.map((m) => m.messageId)).toEqual([
      'm-2',
      'm-1',
    ]);

    unsub();
  });

  it('sends presence.update frames and stores presence.state members per room', () => {
    const unsub = coordinator.subscribeRoom('room-presence', () => {});
    const ws = sockets[0]!;
    ws.open();
    ws.receive({ type: 'auth.accepted', userId: 'u-1' });

    coordinator.sendPresence('room-presence', 'input', 'win-1');
    expect(ws.sent.at(-1)).toEqual({
      type: 'presence.update',
      roomId: 'room-presence',
      status: 'input',
      windowId: 'win-1',
    });

    ws.receive({
      type: 'presence.state',
      roomId: 'room-presence',
      members: [
        { userId: 'u-2', status: 'input' },
        { userId: 'u-3', status: 'wait' },
        { userId: 'u-4', status: 'leave' },
      ],
    });

    expect(coordinator.getRoomState('room-presence').presenceMembers).toEqual([
      { userId: 'u-2', status: 'input' },
      { userId: 'u-3', status: 'wait' },
      { userId: 'u-4', status: 'leave' },
    ]);

    ws.close();
    expect(coordinator.getRoomState('room-presence').presenceMembers).toEqual([]);

    unsub();
  });

  it('displays server readable plugin error hints instead of raw plugin_error across WS receipt and HTTP fallback', async () => {
    expect(
      formatOperationError({ code: 'plugin_error', message: '未绑定角色卡，请先切换角色发言' }),
    ).toBe('未绑定角色卡，请先切换角色发言');
    expect(
      formatOperationError({
        code: 'plugin_error',
        message: 'plugin_error',
        reason: '技能「摄影」不存在',
      }),
    ).toBe('技能「摄影」不存在');
    expect(formatOperationError({ code: 'plugin_error', message: 'plugin_error' })).not.toBe(
      'plugin_error',
    );

    const unsub = coordinator.subscribeRoom('room-err', () => {});
    const ws = sockets[0]!;
    ws.open();
    ws.receive({ type: 'auth.accepted', userId: 'u-1' });

    coordinator.submitMessage({
      roomId: 'room-err',
      presentation: { kind: 'account' },
      blocks: [{ type: 'paragraph', children: [{ type: 'text', text: '.ra 侦查' }] }],
      audience: { kind: 'room' },
    });
    const sentFrame = ws.sent.at(-1)!;
    ws.receive({
      type: 'operation.receipt',
      requestId: sentFrame.requestId,
      error: {
        code: 'plugin_error',
        message: '请先选择已导入房间的角色再执行检定',
      },
    });
    expect(coordinator.getRoomState('room-err').pendingOperations[0]?.error).toBe(
      '请先选择已导入房间的角色再执行检定',
    );

    // HTTP fallback preserves server reason / message
    ws.close();
    vi.mocked(api.sendMessage).mockRejectedValueOnce(
      new ApiError('plugin_error', 422, {
        code: 'plugin_error',
        message: 'plugin_error',
        reason: '参数格式错误：请输入 .ra <技能名>',
      }),
    );
    coordinator.submitMessage({
      roomId: 'room-err',
      presentation: { kind: 'account' },
      blocks: [{ type: 'paragraph', children: [{ type: 'text', text: '.ra' }] }],
      audience: { kind: 'room' },
    });
    await vi.waitFor(() => {
      const failed = coordinator
        .getRoomState('room-err')
        .pendingOperations.find((op) => op.error === '参数格式错误：请输入 .ra <技能名>');
      expect(failed?.status).toBe('failed');
    });

    unsub();
  });

  it('syncs roomStates from sync.snapshot, merges by (namespace, key) on sync.batch, and supports optimistic upsertLocalRoomState', () => {
    const listener = vi.fn();
    const unsub = coordinator.subscribeRoom('room-1', listener);
    const ws = sockets[0]!;
    ws.open();
    ws.receive({ type: 'auth.accepted', userId: 'u-1' });
    const syncId = String(ws.sent[1]!.syncId);

    expect(coordinator.getRoomState('room-1').roomStates).toEqual([]);

    const initState = sampleRoomState('tabletop', 'initiative', { round: 1, entries: [] });
    ws.receive({
      type: 'sync.snapshot',
      syncId,
      checkpoint: '1:10',
      view: {
        orderRevision: '1',
        messages: [],
        characters: [],
        roomStates: [initState],
      },
    });

    expect(coordinator.getRoomState('room-1').roomStates).toEqual([initState]);
    const versionAfterSnapshot = coordinator.getRoomState('room-1').changeVersion;

    // sync.batch overwrites matching (namespace, key) and appends new keys while bumping changeVersion
    const updatedInit = sampleRoomState(
      'tabletop',
      'initiative',
      { round: 2, entries: [{ id: 'c-1', value: 18 }] },
      { revision: '2', updatedAt: '2026-01-01T00:01:00Z' },
    );
    const mapState = sampleRoomState('tabletop', 'grid-map', { cols: 12, rows: 10, tokens: [] });

    ws.receive({
      type: 'sync.batch',
      syncId,
      before: '1:10',
      after: '1:11',
      changes: {
        messages: [],
        removedMessageIds: [],
        characters: [],
        removedCharacterIds: [],
        roomStates: [updatedInit, mapState],
      },
    });

    const stateAfterBatch = coordinator.getRoomState('room-1');
    expect(stateAfterBatch.changeVersion).toBe(versionAfterSnapshot + 1);
    expect(stateAfterBatch.roomStates).toEqual([updatedInit, mapState]);

    // Optimistic local upsert immediately updates matching (namespace, key) and notifies listeners
    const callsBeforeUpsert = listener.mock.calls.length;
    const optimisticMap = sampleRoomState(
      'tabletop',
      'grid-map',
      { cols: 12, rows: 10, tokens: [{ id: 't-1', x: 3, y: 4 }] },
      { revision: '2' },
    );
    coordinator.upsertLocalRoomState('room-1', optimisticMap);

    const stateAfterUpsert = coordinator.getRoomState('room-1');
    expect(stateAfterUpsert.changeVersion).toBe(stateAfterBatch.changeVersion + 1);
    expect(stateAfterUpsert.roomStates).toEqual([updatedInit, optimisticMap]);
    expect(listener.mock.calls.length).toBeGreaterThan(callsBeforeUpsert);

    unsub();
  });

  it('notifies onRoomOrderRevisionChanged listeners when orderRevision bumps in sync.batch and supports unsubscribe', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-01T10:00:00Z'));

    const onChanged = vi.fn();
    const unsubRev = coordinator.onRoomOrderRevisionChanged(onChanged);
    const unsubRoom = coordinator.subscribeRoom('room-unveil', () => {});
    const ws = sockets[0]!;
    ws.open();
    ws.receive({ type: 'auth.accepted', userId: 'u-1' });
    const syncId1 = String(ws.sent[1]!.syncId);

    // Initial snapshot sets orderRevision without triggering change notification
    ws.receive({
      type: 'sync.snapshot',
      syncId: syncId1,
      checkpoint: '1:10',
      view: {
        orderRevision: '1',
        messages: [],
        characters: [],
      },
    });
    expect(onChanged).not.toHaveBeenCalled();

    // sync.batch bumps orderRevision -> notifies listener once and triggers resubscribe
    ws.receive({
      type: 'sync.batch',
      syncId: syncId1,
      before: '1:10',
      after: '1:11',
      changes: {
        orderRevision: '2',
        messages: [],
        removedMessageIds: [],
        characters: [],
        removedCharacterIds: [],
      },
    });
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(onChanged).toHaveBeenCalledWith('room-unveil', '2');

    // Follow-up sync.snapshot with the same orderRevision does not double-fire
    const syncId2 = String(ws.sent.at(-1)!.syncId);
    ws.receive({
      type: 'sync.snapshot',
      syncId: syncId2,
      checkpoint: '1:11',
      view: {
        orderRevision: '2',
        messages: [],
        characters: [],
      },
    });
    expect(onChanged).toHaveBeenCalledTimes(1);

    // Unsubscribed listener no longer receives notifications
    unsubRev();
    vi.advanceTimersByTime(1500);
    ws.receive({
      type: 'sync.batch',
      syncId: syncId2,
      before: '1:11',
      after: '1:12',
      changes: {
        orderRevision: '3',
        messages: [],
        removedMessageIds: [],
        characters: [],
        removedCharacterIds: [],
      },
    });
    expect(onChanged).toHaveBeenCalledTimes(1);

    unsubRoom();
  });

  it('connects WS for onNotificationsChanged listeners and dispatches notifications.changed frames', () => {
    const sockets: MockSocket[] = [];
    const coordinator = new RealtimeCoordinator(() => {
      const ws = new MockSocket();
      sockets.push(ws);
      return ws;
    });

    const onNotif = vi.fn();
    const unsub = coordinator.onNotificationsChanged(onNotif);

    expect(sockets).toHaveLength(1);
    const ws = sockets[0]!;
    ws.open();
    ws.receive({ type: 'auth.accepted', userId: 'u1' });

    const latest = {
      notificationId: 'notif-1',
      kind: 'mention',
      spaceId: 'space-1',
      spaceName: '测试空间',
      roomId: 'room-1',
      roomName: '主房间',
      messageId: 'msg-1',
      senderName: 'Alice',
      preview: '@Bob 集合了',
      createdAt: '2026-12-23T12:00:00Z',
    };
    ws.receive({
      type: 'notifications.changed',
      unreadCount: 3,
      latest,
    });

    expect(onNotif).toHaveBeenCalledTimes(1);
    expect(onNotif).toHaveBeenCalledWith({ unreadCount: 3, latest });

    unsub();
    expect(ws.readyState).toBe(3);
    expect(coordinator.getConnectionStatus()).toBe('idle');
  });
});
