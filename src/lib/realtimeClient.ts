import { useCallback, useSyncExternalStore } from 'react';
import {
  invocation as fetchInvocation,
  messages as fetchMessages,
  sendMessage as sendHttpMessage,
} from '@/api';
import type {
  InvocationStatusView,
  Message,
  MessageSubmit,
  NotificationView,
  Receipt,
  RoomCharacter,
  RoomState,
} from '@/api/model';
import { ApiError, getApiErrorCode, unwrapApiResponse } from './apiClient';
import {
  clearAuth,
  getAccessToken,
  getRefreshToken,
  onAuthCleared,
  refreshAccessToken,
} from './authSession';

export type RealtimeConnectionStatus =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'offline';

export type PendingOperationStatus = 'pending' | 'failed' | 'unconfirmed';

export type PresenceStatus = 'idle' | 'input' | 'wait' | 'leave';
export type ActivePresenceStatus = 'input' | 'wait' | 'leave';

export interface PresenceMember {
  userId: string;
  status: ActivePresenceStatus;
}

export interface NotificationsChangedEvent {
  unreadCount: number;
  latest?: NotificationView;
}

export interface PendingRoomOperation {
  clientOperationId: string;
  requestId: string;
  messageId?: string;
  invocationId?: string;
  status: PendingOperationStatus;
  error?: string;
  body: MessageSubmit;
  createdAt: string;
}

export interface RoomRealtimeState {
  roomId: string;
  syncId: string | null;
  checkpoint: string | null;
  orderRevision: string | null;
  synced: boolean;
  revokedReason: string | null;
  messages: Message[];
  characters: RoomCharacter[];
  roomStates: RoomState[];
  presenceMembers: PresenceMember[];
  hasMoreHistory: boolean;
  nextCursor?: string;
  loadingHistory: boolean;
  pendingOperations: PendingRoomOperation[];
  changeVersion: number;
}

interface InternalRoomEntry {
  state: RoomRealtimeState;
  listeners: Set<() => void>;
  olderMessages: Message[];
  liveMessages: Message[];
  historyPrimed: boolean;
  subscribedOnSocket: boolean;
  lastResubscribeAt: number;
  resubscribeTimer: ReturnType<typeof setTimeout> | null;
}

interface InvocationPollMeta {
  startedAt: number;
  attempts: number;
  consecutiveErrors: number;
  nextPollAt: number;
}

interface WsFrame {
  type: string;
  userId?: string;
  syncId?: string;
  roomId?: string;
  checkpoint?: string;
  before?: string;
  after?: string;
  reason?: string;
  requestId?: string;
  view?: {
    orderRevision?: string;
    messages?: Message[] | null;
    characters?: RoomCharacter[] | null;
    roomStates?: RoomState[] | null;
  };
  changes?: {
    orderRevision?: string;
    messages?: Message[] | null;
    removedMessageIds?: string[] | null;
    characters?: RoomCharacter[] | null;
    removedCharacterIds?: string[] | null;
    roomStates?: RoomState[] | null;
  };
  members?: Array<{ userId?: string; status?: string }> | null;
  unreadCount?: number;
  latest?: NotificationView;
  receipt?: Receipt & {
    reason?: string;
    safeReason?: string;
  };
  error?: {
    code?: string;
    message?: string;
    reason?: string;
    safeReason?: string;
    requestId?: string;
  };
}

const OPERATION_ERROR_LABELS: Readonly<Record<string, string>> = {
  plugin_error: '规则指令执行失败，请检查指令参数或当前发言角色卡',
  observer_readonly: '观战（OB）身份仅可阅读，无法发言',
  space_archived: '空间已归档，当前仅供只读浏览',
  rate_limited: '发送过于频繁，请稍后再试',
  forbidden: '没有权限执行该操作',
  invalid_audience: '所选受众无效，请重新选择可见范围',
  invalid_input: '消息格式无效，请检查后重试',
  execution_timeout: '规则指令执行超时，请稍后重试',
};

export interface OperationErrorLike {
  code?: string;
  message?: string;
  reason?: string;
  safeReason?: string;
}

export function formatOperationError(error?: OperationErrorLike | null): string {
  if (!error) return '发送失败';
  const code = error.code?.trim() ?? '';
  const reason = error.reason?.trim() || error.safeReason?.trim() || '';
  const message = error.message?.trim() ?? '';

  if (reason && reason !== code) return reason;
  if (message && message !== code) return message;
  if (code && OPERATION_ERROR_LABELS[code]) return OPERATION_ERROR_LABELS[code];
  if (message && OPERATION_ERROR_LABELS[message]) return OPERATION_ERROR_LABELS[message];
  if (message) return message;
  if (code) return code;
  return '发送失败';
}

export interface WebSocketLike {
  readyState: number;
  onopen: ((event: Event) => void) | null;
  onmessage: ((event: MessageEvent) => void) | null;
  onerror: ((event: Event) => void) | null;
  onclose: ((event: CloseEvent) => void) | null;
  send(data: string): void;
  close(): void;
}

export type WebSocketFactory = (url: string) => WebSocketLike;

export interface RealtimeCoordinatorOptions {
  pollIntervalMs?: number;
  maxInvocationPollMs?: number;
  maxInvocationAttempts?: number;
  maxInvocationErrors?: number;
  minResubscribeIntervalMs?: number;
}

const WS_OPEN = 1;
const BACKOFF_STEPS_MS = [300, 600, 1200, 2400, 5000];
const DEFAULT_POLL_INTERVAL_MS = 600;
const DEFAULT_MAX_INVOCATION_POLL_MS = 30_000;
const DEFAULT_MAX_INVOCATION_ATTEMPTS = 50;
const DEFAULT_MAX_INVOCATION_ERRORS = 5;
const DEFAULT_MIN_RESUBSCRIBE_INTERVAL_MS = 1000;

export function resolveWsUrl(
  apiBaseUrl: string | undefined = import.meta.env.VITE_API_BASE_URL,
  locationLike?: { protocol: string; host: string },
): string {
  const loc = locationLike ?? (typeof window !== 'undefined' ? window.location : undefined);
  const trimmedBase = apiBaseUrl?.trim() ?? '';

  if (trimmedBase) {
    try {
      const fallbackOrigin = loc ? `${loc.protocol}//${loc.host}` : 'http://127.0.0.1:8080';
      const parsed = new URL(trimmedBase, fallbackOrigin);
      const wsProto = parsed.protocol === 'https:' || parsed.protocol === 'wss:' ? 'wss:' : 'ws:';
      const basePath = parsed.pathname.replace(/\/+$/, '');
      return `${wsProto}//${parsed.host}${basePath}/api/v2/ws`;
    } catch {
      // Fall through to window.location when VITE_API_BASE_URL is malformed
    }
  }

  if (!loc) return 'ws://127.0.0.1:8080/api/v2/ws';
  const proto = loc.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${loc.host}/api/v2/ws`;
}

export function compareMessages(a: Message, b: Message): number {
  const aPosValid = typeof a.position === 'number' && Number.isFinite(a.position);
  const bPosValid = typeof b.position === 'number' && Number.isFinite(b.position);
  if (aPosValid && bPosValid && a.position !== b.position) {
    return a.position - b.position;
  }
  const aTs = Date.parse(a.createdAt);
  const bTs = Date.parse(b.createdAt);
  if (!Number.isNaN(aTs) && !Number.isNaN(bTs) && aTs !== bTs) {
    return aTs - bTs;
  }
  return a.messageId.localeCompare(b.messageId);
}

function insertMessageOrdered(list: Message[], incoming: Message): void {
  if (list.length === 0) {
    list.push(incoming);
    return;
  }
  for (let i = list.length - 1; i >= 0; i -= 1) {
    if (compareMessages(list[i]!, incoming) <= 0) {
      list.splice(i + 1, 0, incoming);
      return;
    }
  }
  list.unshift(incoming);
}

function mergeOrderedMessages(older: readonly Message[], live: readonly Message[]): Message[] {
  if (older.length === 0) return [...live].sort(compareMessages);
  const liveIds = new Set(live.map((m) => m.messageId));
  const filteredOlder = older.filter((m) => !liveIds.has(m.messageId));
  return [...filteredOlder, ...live].sort(compareMessages);
}

function normalizePresenceMembers(
  raw: Array<{ userId?: string; status?: string }> | null | undefined,
): PresenceMember[] {
  if (!raw || raw.length === 0) return [];
  const result: PresenceMember[] = [];
  for (const item of raw) {
    if (
      typeof item.userId === 'string' &&
      item.userId.length > 0 &&
      (item.status === 'input' || item.status === 'wait' || item.status === 'leave')
    ) {
      result.push({ userId: item.userId, status: item.status });
    }
  }
  return result;
}

function mergeRoomStates(
  current: readonly RoomState[],
  incoming: readonly RoomState[] | null | undefined,
): RoomState[] {
  if (!incoming || incoming.length === 0) return [...current];
  const next = [...current];
  for (const state of incoming) {
    const idx = next.findIndex(
      (item) => item.namespace === state.namespace && item.key === state.key,
    );
    if (idx >= 0) {
      next[idx] = state;
    } else {
      next.push(state);
    }
  }
  return next;
}

function emptyRoomState(roomId: string): RoomRealtimeState {
  return {
    roomId,
    syncId: null,
    checkpoint: null,
    orderRevision: null,
    synced: false,
    revokedReason: null,
    messages: [],
    characters: [],
    roomStates: [],
    presenceMembers: [],
    hasMoreHistory: false,
    nextCursor: undefined,
    loadingHistory: false,
    pendingOperations: [],
    changeVersion: 0,
  };
}

export class RealtimeCoordinator {
  private readonly createSocket: WebSocketFactory;
  private readonly pollIntervalMs: number;
  private readonly maxInvocationPollMs: number;
  private readonly maxInvocationAttempts: number;
  private readonly maxInvocationErrors: number;
  private readonly minResubscribeIntervalMs: number;

  private generation = 0;
  private socket: WebSocketLike | null = null;
  private authenticated = false;
  private connection: RealtimeConnectionStatus = 'idle';
  private connectionListeners = new Set<() => void>();
  private orderRevisionListeners = new Set<(roomId: string, orderRevision: string) => void>();
  private notificationListeners = new Set<(event: NotificationsChangedEvent) => void>();
  private rooms = new Map<string, InternalRoomEntry>();
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempt = 0;
  private refreshingAuth = false;

  private invocations = new Map<string, InvocationStatusView>();
  private invocationMeta = new Map<string, InvocationPollMeta>();
  private invocationListeners = new Set<() => void>();
  private invocationPollTimer: ReturnType<typeof setInterval> | null = null;
  private pollingInvocations = false;

  constructor(
    createSocket: WebSocketFactory = (url) => new WebSocket(url),
    options?: RealtimeCoordinatorOptions,
  ) {
    this.createSocket = createSocket;
    this.pollIntervalMs = options?.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
    this.maxInvocationPollMs = options?.maxInvocationPollMs ?? DEFAULT_MAX_INVOCATION_POLL_MS;
    this.maxInvocationAttempts = options?.maxInvocationAttempts ?? DEFAULT_MAX_INVOCATION_ATTEMPTS;
    this.maxInvocationErrors = options?.maxInvocationErrors ?? DEFAULT_MAX_INVOCATION_ERRORS;
    this.minResubscribeIntervalMs =
      options?.minResubscribeIntervalMs ?? DEFAULT_MIN_RESUBSCRIBE_INTERVAL_MS;
  }

  getConnectionStatus = (): RealtimeConnectionStatus => this.connection;

  subscribeConnection = (listener: () => void): (() => void) => {
    this.connectionListeners.add(listener);
    return () => {
      this.connectionListeners.delete(listener);
    };
  };

  onRoomOrderRevisionChanged = (
    listener: (roomId: string, orderRevision: string) => void,
  ): (() => void) => {
    this.orderRevisionListeners.add(listener);
    return () => {
      this.orderRevisionListeners.delete(listener);
    };
  };

  onNotificationsChanged = (listener: (event: NotificationsChangedEvent) => void): (() => void) => {
    this.notificationListeners.add(listener);
    this.ensureSocketConnected();
    return () => {
      this.notificationListeners.delete(listener);
      if (!this.hasActiveSocketSubscribers()) {
        this.teardownSocket();
      }
    };
  };

  private emitNotificationsChanged(event: NotificationsChangedEvent) {
    for (const listener of this.notificationListeners) {
      listener(event);
    }
  }

  private emitRoomOrderRevisionChanged(roomId: string, orderRevision: string) {
    for (const listener of this.orderRevisionListeners) {
      listener(roomId, orderRevision);
    }
  }

  private setConnection(next: RealtimeConnectionStatus) {
    if (this.connection === next) return;
    this.connection = next;
    for (const listener of this.connectionListeners) listener();
  }

  private getOrCreateRoom(roomId: string): InternalRoomEntry {
    const existing = this.rooms.get(roomId);
    if (existing) return existing;
    const created: InternalRoomEntry = {
      state: emptyRoomState(roomId),
      listeners: new Set(),
      olderMessages: [],
      liveMessages: [],
      historyPrimed: false,
      subscribedOnSocket: false,
      lastResubscribeAt: 0,
      resubscribeTimer: null,
    };
    this.rooms.set(roomId, created);
    return created;
  }

  private clearEntryResubscribeTimer(entry: InternalRoomEntry) {
    if (entry.resubscribeTimer) {
      clearTimeout(entry.resubscribeTimer);
      entry.resubscribeTimer = null;
    }
  }

  private emitRoom(entry: InternalRoomEntry) {
    for (const listener of entry.listeners) listener();
  }

  private rebuildMessages(entry: InternalRoomEntry) {
    const combined = mergeOrderedMessages(entry.olderMessages, entry.liveMessages);
    const presentIds = new Set(combined.map((m) => m.messageId));
    const nextPendings = entry.state.pendingOperations.filter(
      (op) => !(op.messageId && presentIds.has(op.messageId)),
    );
    entry.state = {
      ...entry.state,
      messages: combined,
      pendingOperations: nextPendings,
    };
  }

  getRoomState(roomId: string): RoomRealtimeState {
    return this.getOrCreateRoom(roomId).state;
  }

  subscribeRoom(roomId: string, listener: () => void): () => void {
    const entry = this.getOrCreateRoom(roomId);
    const wasEmpty = entry.listeners.size === 0;
    entry.listeners.add(listener);

    if (wasEmpty) {
      entry.state = {
        ...entry.state,
        revokedReason: null,
      };
      this.ensureSocketConnected();
      if (this.authenticated && this.socket?.readyState === WS_OPEN) {
        this.sendRoomSubscribe(entry);
      }
    }

    return () => {
      entry.listeners.delete(listener);
      if (this.rooms.get(roomId) !== entry) return;
      if (entry.listeners.size === 0) {
        this.clearEntryResubscribeTimer(entry);
        if (entry.subscribedOnSocket && entry.state.syncId && this.socket?.readyState === WS_OPEN) {
          this.socket.send(JSON.stringify({ type: 'unsubscribe', syncId: entry.state.syncId }));
        }
        entry.subscribedOnSocket = false;
        entry.historyPrimed = false;
        entry.olderMessages = [];
        entry.liveMessages = [];
        entry.state = emptyRoomState(roomId);
        this.rooms.delete(roomId);
        if (!this.hasActiveSocketSubscribers()) {
          this.teardownSocket();
        }
      }
    };
  }

  private hasActiveRoomSubscribers(): boolean {
    for (const entry of this.rooms.values()) {
      if (entry.listeners.size > 0) return true;
    }
    return false;
  }

  private hasActiveSocketSubscribers(): boolean {
    return this.hasActiveRoomSubscribers() || this.notificationListeners.size > 0;
  }

  private teardownSocket() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    for (const entry of this.rooms.values()) {
      this.clearEntryResubscribeTimer(entry);
      entry.subscribedOnSocket = false;
    }
    this.authenticated = false;
    const current = this.socket;
    this.socket = null;
    if (current) {
      current.onopen = null;
      current.onmessage = null;
      current.onerror = null;
      current.onclose = null;
      try {
        current.close();
      } catch {
        // Ignore close errors.
      }
    }
    this.setConnection('idle');
  }

  private scheduleReconnect() {
    if (this.reconnectTimer || !this.hasActiveSocketSubscribers()) return;
    const token = getAccessToken();
    if (!token && !getRefreshToken()) {
      this.setConnection('offline');
      return;
    }
    this.setConnection('reconnecting');
    const delay =
      BACKOFF_STEPS_MS[Math.min(this.reconnectAttempt, BACKOFF_STEPS_MS.length - 1)] ?? 5000;
    this.reconnectAttempt += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.ensureSocketConnected();
    }, delay);
  }

  ensureSocketConnected() {
    if (this.socket || !this.hasActiveSocketSubscribers()) return;
    const token = getAccessToken();
    if (!token) {
      if (getRefreshToken()) {
        void this.recoverRejectedAuth();
      } else {
        this.setConnection('offline');
      }
      return;
    }

    this.setConnection(this.reconnectAttempt > 0 ? 'reconnecting' : 'connecting');
    const ws = this.createSocket(resolveWsUrl());
    this.socket = ws;
    this.authenticated = false;

    for (const entry of this.rooms.values()) {
      this.clearEntryResubscribeTimer(entry);
      entry.subscribedOnSocket = false;
    }

    ws.onopen = () => {
      if (this.socket !== ws) return;
      const latestToken = getAccessToken() ?? token;
      ws.send(JSON.stringify({ type: 'auth', accessToken: latestToken }));
    };

    ws.onmessage = (event) => {
      if (this.socket !== ws || typeof event.data !== 'string') return;
      let frame: WsFrame;
      try {
        frame = JSON.parse(event.data) as WsFrame;
      } catch {
        return;
      }
      this.handleFrame(ws, frame);
    };

    ws.onerror = () => {
      // Handled in onclose.
    };

    ws.onclose = () => {
      if (this.socket !== ws) return;
      this.socket = null;
      this.authenticated = false;
      this.markInFlightUnconfirmed();
      if (this.hasActiveSocketSubscribers()) {
        this.scheduleReconnect();
      } else {
        this.setConnection('idle');
      }
    };
  }

  private markInFlightUnconfirmed() {
    for (const entry of this.rooms.values()) {
      this.clearEntryResubscribeTimer(entry);
      entry.subscribedOnSocket = false;
      let changed = false;
      const nextPendings = entry.state.pendingOperations.map((op) => {
        if (op.status === 'pending' && !op.messageId) {
          changed = true;
          return { ...op, status: 'unconfirmed' as const };
        }
        return op;
      });
      if (changed || entry.state.presenceMembers.length > 0) {
        entry.state = {
          ...entry.state,
          pendingOperations: nextPendings,
          presenceMembers: [],
        };
        this.emitRoom(entry);
      }
    }
  }

  private sendRoomSubscribe(entry: InternalRoomEntry) {
    if (!this.socket || this.socket.readyState !== WS_OPEN || !this.authenticated) return;
    this.clearEntryResubscribeTimer(entry);
    if (entry.subscribedOnSocket && entry.state.syncId) {
      this.socket.send(JSON.stringify({ type: 'unsubscribe', syncId: entry.state.syncId }));
    }
    const syncId = crypto.randomUUID();
    entry.subscribedOnSocket = true;
    entry.state = {
      ...entry.state,
      syncId,
      checkpoint: null,
      revokedReason: null,
    };
    this.emitRoom(entry);
    this.socket.send(
      JSON.stringify({
        type: 'subscribe',
        syncId,
        roomId: entry.state.roomId,
      }),
    );
  }

  private requestResubscribe(entry: InternalRoomEntry) {
    const now = Date.now();
    const elapsed = now - entry.lastResubscribeAt;
    if (elapsed >= this.minResubscribeIntervalMs) {
      entry.lastResubscribeAt = now;
      this.sendRoomSubscribe(entry);
      return;
    }
    if (entry.resubscribeTimer) return;
    const waitMs = Math.max(10, this.minResubscribeIntervalMs - elapsed);
    const roomId = entry.state.roomId;
    entry.resubscribeTimer = setTimeout(() => {
      entry.resubscribeTimer = null;
      if (this.rooms.get(roomId) !== entry || entry.listeners.size === 0) return;
      entry.lastResubscribeAt = Date.now();
      this.sendRoomSubscribe(entry);
    }, waitMs);
  }

  resubscribeRoom(roomId: string) {
    const entry = this.rooms.get(roomId);
    if (!entry) return;
    this.clearEntryResubscribeTimer(entry);
    entry.historyPrimed = false;
    entry.olderMessages = [];
    if (this.authenticated && this.socket?.readyState === WS_OPEN) {
      entry.lastResubscribeAt = Date.now();
      this.sendRoomSubscribe(entry);
    } else {
      this.teardownSocket();
      this.ensureSocketConnected();
    }
  }

  sendPresence(roomId: string, status: PresenceStatus, windowId?: string) {
    if (!roomId || !this.authenticated || this.socket?.readyState !== WS_OPEN) return;
    this.socket.send(
      JSON.stringify({
        type: 'presence.update',
        roomId,
        status,
        ...(windowId ? { windowId } : {}),
      }),
    );
  }

  private findEntryBySyncId(syncId: string | undefined): InternalRoomEntry | undefined {
    if (!syncId) return undefined;
    for (const entry of this.rooms.values()) {
      if (entry.state.syncId === syncId) return entry;
    }
    return undefined;
  }

  private handleFrame(ws: WebSocketLike, frame: WsFrame) {
    switch (frame.type) {
      case 'auth.accepted': {
        this.authenticated = true;
        this.reconnectAttempt = 0;
        this.setConnection('connected');
        for (const entry of this.rooms.values()) {
          if (entry.listeners.size > 0 && !entry.subscribedOnSocket) {
            this.sendRoomSubscribe(entry);
          }
        }
        return;
      }

      case 'auth.rejected': {
        this.authenticated = false;
        if (this.socket === ws) {
          this.socket = null;
          try {
            ws.close();
          } catch {
            // Ignore close errors.
          }
        }
        void this.recoverRejectedAuth();
        return;
      }

      case 'sync.snapshot': {
        const entry = this.findEntryBySyncId(frame.syncId);
        if (!entry) return;
        const incomingOrderRev = frame.view?.orderRevision ?? null;
        const orderRevChanged = Boolean(
          incomingOrderRev &&
          entry.state.orderRevision &&
          incomingOrderRev !== entry.state.orderRevision,
        );
        if (orderRevChanged) {
          entry.olderMessages = [];
          entry.historyPrimed = false;
        }
        entry.liveMessages = [...(frame.view?.messages ?? [])].sort(compareMessages);
        const characters = [...(frame.view?.characters ?? [])];
        const roomStates = [...(frame.view?.roomStates ?? [])];
        entry.state = {
          ...entry.state,
          checkpoint: frame.checkpoint ?? null,
          orderRevision: incomingOrderRev ?? entry.state.orderRevision,
          synced: true,
          revokedReason: null,
          characters,
          roomStates,
          changeVersion: entry.state.changeVersion + 1,
        };
        this.rebuildMessages(entry);
        this.emitRoom(entry);
        if (orderRevChanged && incomingOrderRev) {
          this.emitRoomOrderRevisionChanged(entry.state.roomId, incomingOrderRev);
        }
        if (!entry.historyPrimed) {
          void this.primeRoomHistory(entry.state.roomId);
        }
        return;
      }

      case 'sync.batch': {
        const entry = this.findEntryBySyncId(frame.syncId);
        if (!entry) return;
        if (!entry.state.checkpoint || frame.before !== entry.state.checkpoint) {
          this.requestResubscribe(entry);
          return;
        }
        const incomingOrderRev = frame.changes?.orderRevision;
        if (
          incomingOrderRev &&
          entry.state.orderRevision &&
          incomingOrderRev !== entry.state.orderRevision
        ) {
          entry.olderMessages = [];
          entry.historyPrimed = false;
          entry.state = {
            ...entry.state,
            orderRevision: incomingOrderRev,
          };
          this.emitRoomOrderRevisionChanged(entry.state.roomId, incomingOrderRev);
          this.requestResubscribe(entry);
          return;
        }
        const removedMsgIds = new Set(frame.changes?.removedMessageIds ?? []);
        if (removedMsgIds.size > 0) {
          entry.olderMessages = entry.olderMessages.filter((m) => !removedMsgIds.has(m.messageId));
          entry.liveMessages = entry.liveMessages.filter((m) => !removedMsgIds.has(m.messageId));
        }

        for (const incoming of frame.changes?.messages ?? []) {
          const olderIdx = entry.olderMessages.findIndex((m) => m.messageId === incoming.messageId);
          if (olderIdx >= 0) {
            entry.olderMessages[olderIdx] = incoming;
            continue;
          }
          const liveIdx = entry.liveMessages.findIndex((m) => m.messageId === incoming.messageId);
          if (liveIdx >= 0) {
            entry.liveMessages[liveIdx] = incoming;
            continue;
          }

          const earliestLoaded = entry.state.messages[0];
          if (
            earliestLoaded &&
            compareMessages(incoming, earliestLoaded) < 0 &&
            (Boolean(incoming.editedAt) || entry.state.hasMoreHistory || !entry.historyPrimed)
          ) {
            // Ignore edits to unloaded historical messages before our loaded window
            continue;
          }

          insertMessageOrdered(entry.liveMessages, incoming);
          if (!incoming.editedAt && incoming.invocationId) {
            this.trackInvocation(incoming.invocationId);
          }
        }

        const removedCharIds = new Set(frame.changes?.removedCharacterIds ?? []);
        let nextCharacters = entry.state.characters.filter(
          (c) => !removedCharIds.has(c.roomCharacterId),
        );
        for (const incomingChar of frame.changes?.characters ?? []) {
          const idx = nextCharacters.findIndex(
            (c) => c.roomCharacterId === incomingChar.roomCharacterId,
          );
          if (idx >= 0) {
            nextCharacters = [
              ...nextCharacters.slice(0, idx),
              incomingChar,
              ...nextCharacters.slice(idx + 1),
            ];
          } else {
            nextCharacters = [...nextCharacters, incomingChar];
          }
        }

        const nextRoomStates = mergeRoomStates(entry.state.roomStates, frame.changes?.roomStates);

        entry.state = {
          ...entry.state,
          checkpoint: frame.after ?? entry.state.checkpoint,
          orderRevision: incomingOrderRev ?? entry.state.orderRevision,
          characters: nextCharacters,
          roomStates: nextRoomStates,
          changeVersion: entry.state.changeVersion + 1,
        };
        this.rebuildMessages(entry);
        this.emitRoom(entry);
        return;
      }

      case 'presence.state': {
        const entry = frame.roomId ? this.rooms.get(frame.roomId) : undefined;
        if (!entry) return;
        entry.state = {
          ...entry.state,
          presenceMembers: normalizePresenceMembers(frame.members),
        };
        this.emitRoom(entry);
        return;
      }

      case 'sync.heartbeat': {
        const entry = this.findEntryBySyncId(frame.syncId);
        if (!entry) return;
        if (frame.checkpoint !== entry.state.checkpoint) {
          this.requestResubscribe(entry);
        }
        return;
      }

      case 'sync.resync_required': {
        const entry = this.findEntryBySyncId(frame.syncId);
        if (!entry) return;
        this.requestResubscribe(entry);
        return;
      }

      case 'subscription.revoked': {
        const entry = this.findEntryBySyncId(frame.syncId);
        if (!entry) return;
        this.clearEntryResubscribeTimer(entry);
        entry.subscribedOnSocket = false;
        entry.olderMessages = [];
        entry.liveMessages = [];
        entry.historyPrimed = false;
        entry.state = {
          ...emptyRoomState(entry.state.roomId),
          revokedReason: frame.reason ?? 'revoked',
          changeVersion: entry.state.changeVersion + 1,
        };
        this.emitRoom(entry);
        return;
      }

      case 'operation.receipt': {
        this.handleReceiptFrame(frame);
        return;
      }

      case 'notifications.changed': {
        const unreadCount =
          typeof frame.unreadCount === 'number' && Number.isFinite(frame.unreadCount)
            ? Math.max(0, Math.floor(frame.unreadCount))
            : 0;
        const event: NotificationsChangedEvent = {
          unreadCount,
          ...(frame.latest ? { latest: frame.latest } : {}),
        };
        this.emitNotificationsChanged(event);
        return;
      }
    }
  }

  private async recoverRejectedAuth() {
    if (this.refreshingAuth) return;
    this.refreshingAuth = true;
    const gen = this.generation;
    try {
      const refreshed = await refreshAccessToken();
      if (gen !== this.generation) return;
      if (refreshed) {
        this.reconnectAttempt = 0;
        this.ensureSocketConnected();
      } else if (!getRefreshToken()) {
        clearAuth();
        this.setConnection('offline');
      } else {
        this.scheduleReconnect();
      }
    } finally {
      if (gen === this.generation) {
        this.refreshingAuth = false;
      }
    }
  }

  private handleReceiptFrame(frame: WsFrame) {
    if (frame.receipt?.invocationId) {
      const receiptStatus = frame.receipt.status;
      if (receiptStatus === 'completed' || receiptStatus === 'failed') {
        const rawReason =
          frame.receipt.safeReason?.trim() || frame.receipt.reason?.trim() || undefined;
        const safeReason =
          receiptStatus === 'failed' && rawReason
            ? formatOperationError({ code: rawReason, message: rawReason })
            : rawReason;
        this.invocations.set(frame.receipt.invocationId, {
          invocationId: frame.receipt.invocationId,
          status: receiptStatus,
          ...(safeReason ? { safeReason } : {}),
        });
        this.invocationMeta.delete(frame.receipt.invocationId);
        this.emitInvocations();
      } else {
        this.trackInvocation(
          frame.receipt.invocationId,
          receiptStatus === 'running' ? 'running' : 'queued',
        );
      }
    }

    for (const entry of this.rooms.values()) {
      const idx = entry.state.pendingOperations.findIndex(
        (op) =>
          (frame.requestId && op.requestId === frame.requestId) ||
          (frame.receipt?.clientOperationId &&
            op.clientOperationId === frame.receipt.clientOperationId),
      );
      if (idx < 0) continue;

      const current = entry.state.pendingOperations[idx];
      if (!current) continue;

      if (frame.error) {
        const updated: PendingRoomOperation = {
          ...current,
          status: 'failed',
          error: formatOperationError(frame.error),
        };
        const nextPendings = [...entry.state.pendingOperations];
        nextPendings[idx] = updated;
        entry.state = { ...entry.state, pendingOperations: nextPendings };
        this.emitRoom(entry);
        return;
      }

      if (frame.receipt) {
        const messageId = frame.receipt.messageId;
        const alreadyPresent =
          Boolean(messageId) && entry.state.messages.some((m) => m.messageId === messageId);
        if (!messageId || alreadyPresent) {
          const nextPendings = entry.state.pendingOperations.filter((_, i) => i !== idx);
          entry.state = { ...entry.state, pendingOperations: nextPendings };
          this.emitRoom(entry);
          return;
        }
        const updated: PendingRoomOperation = {
          ...current,
          messageId,
          invocationId: frame.receipt.invocationId,
        };
        const nextPendings = [...entry.state.pendingOperations];
        nextPendings[idx] = updated;
        entry.state = { ...entry.state, pendingOperations: nextPendings };
        this.emitRoom(entry);
        return;
      }
    }
  }

  async primeRoomHistory(roomId: string): Promise<void> {
    const entry = this.rooms.get(roomId);
    if (!entry || entry.state.loadingHistory) return;
    entry.historyPrimed = true;
    const gen = this.generation;
    try {
      const data = unwrapApiResponse(await fetchMessages(roomId, { limit: 100 }));
      if (gen !== this.generation) return;
      const latestEntry = this.rooms.get(roomId);
      if (!latestEntry) return;
      const chronological = [...(data.items ?? [])].reverse();
      const liveIds = new Set(latestEntry.liveMessages.map((m) => m.messageId));
      const olderFromPrime = chronological.filter((m) => !liveIds.has(m.messageId));
      if (olderFromPrime.length > 0) {
        const existingOlderIds = new Set(latestEntry.olderMessages.map((m) => m.messageId));
        latestEntry.olderMessages = [
          ...latestEntry.olderMessages,
          ...olderFromPrime.filter((m) => !existingOlderIds.has(m.messageId)),
        ];
      }
      latestEntry.state = {
        ...latestEntry.state,
        orderRevision: latestEntry.state.orderRevision ?? (data.orderRevision || null),
        hasMoreHistory: Boolean(data.hasMore),
        nextCursor: data.hasMore ? data.nextCursor : undefined,
      };
      this.rebuildMessages(latestEntry);
      this.emitRoom(latestEntry);
    } catch {
      // Non-fatal; snapshot still works.
    }
  }

  async loadOlderMessages(roomId: string): Promise<void> {
    const entry = this.rooms.get(roomId);
    if (!entry || entry.state.loadingHistory || !entry.state.hasMoreHistory) return;

    entry.state = { ...entry.state, loadingHistory: true };
    this.emitRoom(entry);
    const gen = this.generation;

    try {
      const cursor = entry.state.nextCursor;
      const data = unwrapApiResponse(
        await fetchMessages(roomId, {
          ...(cursor ? { cursor } : {}),
          limit: 50,
        }),
      );
      if (gen !== this.generation) return;
      const latestEntry = this.rooms.get(roomId);
      if (!latestEntry) return;

      const chronological = [...(data.items ?? [])].reverse();
      const existingIds = new Set([
        ...latestEntry.olderMessages.map((m) => m.messageId),
        ...latestEntry.liveMessages.map((m) => m.messageId),
      ]);
      const prepended = chronological.filter((m) => !existingIds.has(m.messageId));
      latestEntry.olderMessages = [...prepended, ...latestEntry.olderMessages];
      latestEntry.state = {
        ...latestEntry.state,
        loadingHistory: false,
        hasMoreHistory: Boolean(data.hasMore),
        nextCursor: data.hasMore ? data.nextCursor : undefined,
      };
      this.rebuildMessages(latestEntry);
      this.emitRoom(latestEntry);
    } catch (err) {
      if (gen !== this.generation) return;
      const latestEntry = this.rooms.get(roomId);
      if (!latestEntry) return;
      if (err instanceof ApiError && err.status === 409) {
        latestEntry.olderMessages = [];
        latestEntry.state = {
          ...latestEntry.state,
          loadingHistory: false,
          nextCursor: undefined,
          hasMoreHistory: false,
        };
        this.rebuildMessages(latestEntry);
        this.emitRoom(latestEntry);
        await this.primeRoomHistory(roomId);
        return;
      }
      latestEntry.state = { ...latestEntry.state, loadingHistory: false };
      this.emitRoom(latestEntry);
    }
  }

  submitMessage(
    input: Omit<MessageSubmit, 'clientOperationId'> & { clientOperationId?: string },
  ): string {
    const clientOperationId = input.clientOperationId ?? crypto.randomUUID();
    const requestId = crypto.randomUUID();
    const body: MessageSubmit = {
      ...input,
      clientOperationId,
    };
    const entry = this.getOrCreateRoom(body.roomId);
    const pendingOp: PendingRoomOperation = {
      clientOperationId,
      requestId,
      status: 'pending',
      body,
      createdAt: new Date().toISOString(),
    };

    const existingIdx = entry.state.pendingOperations.findIndex(
      (op) => op.clientOperationId === clientOperationId,
    );
    const nextPendings = [...entry.state.pendingOperations];
    if (existingIdx >= 0) nextPendings[existingIdx] = pendingOp;
    else nextPendings.push(pendingOp);

    entry.state = { ...entry.state, pendingOperations: nextPendings };
    this.emitRoom(entry);

    if (this.authenticated && this.socket?.readyState === WS_OPEN) {
      this.socket.send(
        JSON.stringify({
          type: 'message.submit',
          requestId,
          body,
        }),
      );
    } else {
      void this.submitMessageViaHttp(body, requestId);
    }

    return clientOperationId;
  }

  private async submitMessageViaHttp(body: MessageSubmit, requestId: string) {
    const gen = this.generation;
    try {
      const receipt = unwrapApiResponse(await sendHttpMessage(body));
      if (gen !== this.generation) return;
      this.handleReceiptFrame({
        type: 'operation.receipt',
        requestId,
        receipt,
      });
    } catch (err) {
      if (gen !== this.generation) return;
      const body =
        err instanceof ApiError && typeof err.body === 'object' && err.body !== null
          ? (err.body as Record<string, unknown>)
          : undefined;
      this.handleReceiptFrame({
        type: 'operation.receipt',
        requestId,
        error: {
          code: getApiErrorCode(err),
          message: err instanceof Error ? err.message : undefined,
          reason: typeof body?.reason === 'string' ? body.reason : undefined,
          safeReason: typeof body?.safeReason === 'string' ? body.safeReason : undefined,
        },
      });
    }
  }

  retryOperation(roomId: string, clientOperationId: string) {
    const entry = this.rooms.get(roomId);
    const existing = entry?.state.pendingOperations.find(
      (op) => op.clientOperationId === clientOperationId,
    );
    if (!existing) return;
    this.submitMessage(existing.body);
  }

  dismissOperation(roomId: string, clientOperationId: string) {
    const entry = this.rooms.get(roomId);
    if (!entry) return;
    entry.state = {
      ...entry.state,
      pendingOperations: entry.state.pendingOperations.filter(
        (op) => op.clientOperationId !== clientOperationId,
      ),
    };
    this.emitRoom(entry);
  }

  upsertLocalRoomState(roomId: string, state: RoomState) {
    const entry = this.getOrCreateRoom(roomId);
    entry.state = {
      ...entry.state,
      roomStates: mergeRoomStates(entry.state.roomStates, [state]),
      changeVersion: entry.state.changeVersion + 1,
    };
    this.emitRoom(entry);
  }

  // Invocation tracker (only for newly submitted or newly created active invocations in this session)
  trackInvocation(invocationId: string, initialStatus: 'queued' | 'running' = 'queued') {
    if (!invocationId) return;
    const existing = this.invocations.get(invocationId);
    if (existing && (existing.status === 'completed' || existing.status === 'failed')) {
      return;
    }
    const now = Date.now();
    if (!existing) {
      this.invocations.set(invocationId, {
        invocationId,
        status: initialStatus,
      });
      this.invocationMeta.set(invocationId, {
        startedAt: now,
        attempts: 0,
        consecutiveErrors: 0,
        nextPollAt: now,
      });
      this.emitInvocations();
    } else if (!this.invocationMeta.has(invocationId)) {
      this.invocationMeta.set(invocationId, {
        startedAt: now,
        attempts: 0,
        consecutiveErrors: 0,
        nextPollAt: now,
      });
    }
    this.ensureInvocationPolling();
  }

  getInvocationStatus(invocationId: string | undefined): InvocationStatusView | undefined {
    if (!invocationId) return undefined;
    return this.invocations.get(invocationId);
  }

  subscribeInvocations = (listener: () => void): (() => void) => {
    this.invocationListeners.add(listener);
    return () => {
      this.invocationListeners.delete(listener);
    };
  };

  private emitInvocations() {
    for (const listener of this.invocationListeners) listener();
  }

  private hasActiveInvocations(): boolean {
    for (const view of this.invocations.values()) {
      if (view.status === 'queued' || view.status === 'running') {
        return true;
      }
    }
    return false;
  }

  private stopInvocationPollingIfIdle() {
    if (!this.hasActiveInvocations() && this.invocationPollTimer) {
      clearInterval(this.invocationPollTimer);
      this.invocationPollTimer = null;
    }
  }

  private ensureInvocationPolling() {
    if (!this.invocationPollTimer) {
      this.invocationPollTimer = setInterval(() => {
        void this.pollInvocations();
      }, this.pollIntervalMs);
    }
    void this.pollInvocations();
  }

  private async pollInvocations(): Promise<void> {
    if (this.pollingInvocations) return;
    this.pollingInvocations = true;
    const gen = this.generation;

    try {
      const now = Date.now();
      const dueIds: string[] = [];
      let changedOnExpiry = false;

      for (const [id, view] of this.invocations.entries()) {
        if (view.status !== 'queued' && view.status !== 'running') continue;
        const meta = this.invocationMeta.get(id) ?? {
          startedAt: now,
          attempts: 0,
          consecutiveErrors: 0,
          nextPollAt: now,
        };
        this.invocationMeta.set(id, meta);

        if (
          now - meta.startedAt >= this.maxInvocationPollMs ||
          meta.attempts >= this.maxInvocationAttempts
        ) {
          this.invocationMeta.delete(id);
          this.invocations.set(id, {
            invocationId: id,
            status: 'failed',
            safeReason: '规则结算状态查询超时',
          });
          changedOnExpiry = true;
          continue;
        }

        if (now >= meta.nextPollAt) {
          dueIds.push(id);
        }
      }

      if (changedOnExpiry) {
        this.emitInvocations();
      }

      if (!this.hasActiveInvocations()) {
        this.stopInvocationPollingIfIdle();
        return;
      }

      if (dueIds.length === 0) return;

      await Promise.all(
        dueIds.map(async (id) => {
          const meta = this.invocationMeta.get(id);
          if (!meta) return;
          meta.attempts += 1;

          try {
            const data = unwrapApiResponse(await fetchInvocation(id));
            if (gen !== this.generation) return;

            meta.consecutiveErrors = 0;
            if (data.status === 'completed' || data.status === 'failed') {
              this.invocationMeta.delete(id);
            } else if (
              Date.now() - meta.startedAt >= this.maxInvocationPollMs ||
              meta.attempts >= this.maxInvocationAttempts
            ) {
              this.invocationMeta.delete(id);
              this.invocations.set(id, {
                invocationId: id,
                status: 'failed',
                safeReason: '规则结算状态查询超时',
              });
              this.emitInvocations();
              return;
            }

            const prev = this.invocations.get(id);
            if (!prev || prev.status !== data.status || prev.safeReason !== data.safeReason) {
              this.invocations.set(id, data);
              this.emitInvocations();
            }
          } catch (err) {
            if (gen !== this.generation) return;

            if (err instanceof ApiError && (err.status === 404 || err.status === 403)) {
              // Viewer is not actor/owner or invocation record is gone; stop polling silently.
              this.invocationMeta.delete(id);
              this.invocations.set(id, { invocationId: id, status: 'completed' });
              this.emitInvocations();
              return;
            }

            meta.consecutiveErrors += 1;
            const currentNow = Date.now();
            if (
              meta.consecutiveErrors >= this.maxInvocationErrors ||
              currentNow - meta.startedAt >= this.maxInvocationPollMs
            ) {
              this.invocationMeta.delete(id);
              this.invocations.set(id, {
                invocationId: id,
                status: 'failed',
                safeReason: '规则结算状态查询失败',
              });
              this.emitInvocations();
              return;
            }

            meta.nextPollAt =
              currentNow + Math.min(5000, this.pollIntervalMs * 2 ** meta.consecutiveErrors);
          }
        }),
      );

      if (gen === this.generation) {
        this.stopInvocationPollingIfIdle();
      }
    } finally {
      if (gen === this.generation) {
        this.pollingInvocations = false;
      }
    }
  }

  reset() {
    this.generation += 1;
    this.refreshingAuth = false;
    this.reconnectAttempt = 0;
    this.teardownSocket();

    if (this.invocationPollTimer) {
      clearInterval(this.invocationPollTimer);
      this.invocationPollTimer = null;
    }
    this.pollingInvocations = false;

    const hadInvocations = this.invocations.size > 0;
    this.invocations.clear();
    this.invocationMeta.clear();
    if (hadInvocations) {
      this.emitInvocations();
    }

    const entries = [...this.rooms.values()];
    this.rooms.clear();
    for (const entry of entries) {
      this.clearEntryResubscribeTimer(entry);
      entry.subscribedOnSocket = false;
      entry.historyPrimed = false;
      entry.lastResubscribeAt = 0;
      entry.olderMessages = [];
      entry.liveMessages = [];
      entry.state = emptyRoomState(entry.state.roomId);
      this.emitRoom(entry);
    }
  }

  dispose() {
    this.reset();
  }
}

export const realtimeCoordinator = new RealtimeCoordinator();

onAuthCleared(() => {
  realtimeCoordinator.reset();
});

const DISCONNECTED_ROOM_STATE = emptyRoomState('');

export function useRoomRealtime(roomId: string | undefined, enabled = true) {
  const active = Boolean(roomId && enabled);

  const subscribe = useCallback(
    (listener: () => void) => {
      if (!active || !roomId) return () => {};
      return realtimeCoordinator.subscribeRoom(roomId, listener);
    },
    [active, roomId],
  );

  const getSnapshot = useCallback(() => {
    if (!active || !roomId) return DISCONNECTED_ROOM_STATE;
    return realtimeCoordinator.getRoomState(roomId);
  }, [active, roomId]);

  const state = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const connection = useSyncExternalStore(
    realtimeCoordinator.subscribeConnection,
    realtimeCoordinator.getConnectionStatus,
    realtimeCoordinator.getConnectionStatus,
  );

  const loadOlder = useCallback(async () => {
    if (!roomId || !active) return;
    await realtimeCoordinator.loadOlderMessages(roomId);
  }, [active, roomId]);

  const resubscribe = useCallback(() => {
    if (!roomId || !active) return;
    realtimeCoordinator.resubscribeRoom(roomId);
  }, [active, roomId]);

  const submitMessage = useCallback(
    (
      input: Omit<MessageSubmit, 'roomId' | 'clientOperationId'> & {
        clientOperationId?: string;
      },
    ) => {
      if (!roomId) return '';
      return realtimeCoordinator.submitMessage({ ...input, roomId });
    },
    [roomId],
  );

  const retryOperation = useCallback(
    (clientOperationId: string) => {
      if (!roomId) return;
      realtimeCoordinator.retryOperation(roomId, clientOperationId);
    },
    [roomId],
  );

  const dismissOperation = useCallback(
    (clientOperationId: string) => {
      if (!roomId) return;
      realtimeCoordinator.dismissOperation(roomId, clientOperationId);
    },
    [roomId],
  );

  const sendPresence = useCallback(
    (status: PresenceStatus, windowId?: string) => {
      if (!roomId || !active) return;
      realtimeCoordinator.sendPresence(roomId, status, windowId);
    },
    [active, roomId],
  );

  const upsertLocalRoomState = useCallback(
    (nextState: RoomState) => {
      if (!roomId) return;
      realtimeCoordinator.upsertLocalRoomState(roomId, nextState);
    },
    [roomId],
  );

  return {
    state,
    connection,
    presenceMembers: state.presenceMembers,
    loadOlder,
    resubscribe,
    submitMessage,
    retryOperation,
    dismissOperation,
    sendPresence,
    upsertLocalRoomState,
  };
}

export function useInvocationStatus(
  invocationId: string | undefined,
): InvocationStatusView | undefined {
  const getSnapshot = useCallback(
    () => realtimeCoordinator.getInvocationStatus(invocationId),
    [invocationId],
  );

  return useSyncExternalStore(realtimeCoordinator.subscribeInvocations, getSnapshot, getSnapshot);
}
