/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Message } from '@/api/model';
import { ApiError } from '@/lib/apiClient';
import { roomDraftStore } from '../../model/roomDraftStore';
import { RoomChat } from './RoomChat';

const apiMocks = vi.hoisted(() => ({
  editMessage: vi.fn(),
  deleteMessage: vi.fn(),
  messages: vi.fn(),
  useMe: vi.fn(),
  useRoomMembers: vi.fn(),
}));

const realtimeMocks = vi.hoisted(() => ({
  submitMessage: vi.fn(),
  resubscribe: vi.fn(),
  loadOlder: vi.fn(async () => {}),
  retryOperation: vi.fn(),
  dismissOperation: vi.fn(),
  messages: [] as Message[],
}));

vi.mock('@/api', () => ({
  editMessage: apiMocks.editMessage,
  deleteMessage: apiMocks.deleteMessage,
  messages: apiMocks.messages,
  useMe: apiMocks.useMe,
  useRoomMembers: apiMocks.useRoomMembers,
}));

vi.mock('@/lib/realtimeClient', () => ({
  useRoomRealtime: () => ({
    state: {
      roomId: 'room-1',
      syncId: 'sync-1',
      checkpoint: '1:1',
      synced: true,
      revokedReason: null,
      messages: realtimeMocks.messages,
      characters: [],
      hasMoreHistory: false,
      loadingHistory: false,
      pendingOperations: [],
      changeVersion: 1,
    },
    connection: 'connected' as const,
    loadOlder: realtimeMocks.loadOlder,
    resubscribe: realtimeMocks.resubscribe,
    submitMessage: realtimeMocks.submitMessage,
    retryOperation: realtimeMocks.retryOperation,
    dismissOperation: realtimeMocks.dismissOperation,
  }),
  useInvocationStatus: () => undefined,
}));

// Lightweight RichField mock so jsdom tests don't depend on ProseMirror layout measurements
vi.mock('../composer/RichField', () => ({
  RichField: forwardRef(function MockRichField(
    props: {
      sessionKey: string;
      initialDoc: { content?: Array<{ content?: Array<{ text?: string }> }> } | null;
      isEditing?: boolean;
      disabled: boolean;
      placeholder: string;
      onDocument: (
        sessionKey: string,
        doc: { type: string; content: unknown[] },
        exported: { plain: string; nodes: unknown[]; command: boolean },
      ) => void;
      onSubmit: (
        sessionKey: string,
        exported: { plain: string; nodes: unknown[]; command: boolean },
      ) => void;
    },
    ref,
  ) {
    const extractText = (
      doc: { content?: Array<{ content?: Array<{ text?: string }> }> } | null,
    ): string =>
      (doc?.content ?? [])
        .map((p) => (p.content ?? []).map((n) => n.text ?? '').join(''))
        .join('\n');

    const [value, setValue] = useState(() => extractText(props.initialDoc));
    const prevSessionKeyRef = useRef<string>(props.sessionKey);

    const buildRawDoc = (text: string) => ({
      type: 'doc',
      content: [{ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] }],
    });

    const buildExport = (text: string) => ({
      plain: text,
      nodes: text ? [{ type: 'text' as const, text }] : [],
      command: text.startsWith('.'),
    });

    useEffect(() => {
      if (prevSessionKeyRef.current === props.sessionKey) return;
      prevSessionKeyRef.current = props.sessionKey;
      setValue(extractText(props.initialDoc));
    }, [props.initialDoc, props.sessionKey]);

    useImperativeHandle(ref, () => ({
      submit: () => {
        props.onSubmit(props.sessionKey, buildExport(value));
        if (!props.isEditing) {
          setValue('');
        }
      },
      insertText: (t: string) =>
        setValue((prev) => {
          const next = prev + t;
          props.onDocument(props.sessionKey, buildRawDoc(next), buildExport(next));
          return next;
        }),
      insertMention: () => {},
      clear: () => setValue(''),
    }));

    return (
      <input
        aria-label="发言输入框"
        disabled={props.disabled}
        placeholder={props.placeholder}
        value={value}
        onChange={(e) => {
          const next = e.target.value;
          setValue(next);
          props.onDocument(props.sessionKey, buildRawDoc(next), buildExport(next));
        }}
      />
    );
  }),
}));

const sampleMessage: Message = {
  messageId: 'msg-1',
  roomId: 'room-1',
  revision: '1',
  createdAt: '2026-01-01T12:00:00Z',
  canEdit: true,
  canDelete: true,
  audience: { kind: 'room' },
  senderSnapshot: { name: '林默', avatar: '' },
  blocks: [{ type: 'paragraph', children: [{ type: 'text', text: '原始发言内容' }] }],
};

describe('RoomChat', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    vi.clearAllMocks();
    roomDraftStore.clearAll();
    realtimeMocks.messages = [sampleMessage];
    apiMocks.useMe.mockReturnValue({
      data: { status: 200, data: { userId: 'u-1', username: 'linmo', name: '林默' } },
    });
    apiMocks.useRoomMembers.mockReturnValue({
      data: { status: 200, data: [{ userId: 'u-1', name: '林默', isOwner: false, joined: true }] },
    });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('does not sniff .rh regex to override audience — passes UI-selected audience directly', () => {
    render(<RoomChat roomId="room-1" joined />);

    const input = screen.getByLabelText('发言输入框');
    fireEvent.change(input, { target: { value: '.rh 1d100' } });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));

    expect(realtimeMocks.submitMessage).toHaveBeenCalledOnce();
    expect(realtimeMocks.submitMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        audience: { kind: 'room' },
      }),
    );
  });

  it('recovers from 409 invocation_pending and revision_conflict on edit while preserving user draft', async () => {
    // 1st save: 409 invocation_pending -> keeps draft & expectedRevision '1'
    // 2nd save: 409 revision_conflict -> pulls fresh snapshot (revision '2') & keeps draft
    // 3rd save: 200 OK with expectedRevision '2'
    apiMocks.editMessage
      .mockRejectedValueOnce(
        new ApiError('Invocation still running', 409, {
          code: 'invocation_pending',
          message: 'Invocation still running',
        }),
      )
      .mockRejectedValueOnce(
        new ApiError('Revision conflict', 409, {
          code: 'revision_conflict',
          message: 'Revision conflict',
        }),
      )
      .mockResolvedValueOnce({
        status: 200,
        data: { ...sampleMessage, revision: '3' },
        headers: new Headers(),
      });

    apiMocks.messages.mockResolvedValueOnce({
      status: 200,
      data: {
        items: [{ ...sampleMessage, revision: '2' }],
        hasMore: false,
      },
      headers: new Headers(),
    });

    render(<RoomChat roomId="room-1" joined />);

    fireEvent.click(screen.getByRole('button', { name: '编辑' }));

    const input = screen.getByLabelText('发言输入框') as HTMLInputElement;
    expect(input.value).toBe('原始发言内容');

    fireEvent.change(input, { target: { value: '修改后的重要草稿' } });

    // Attempt 1 -> 409 invocation_pending
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await screen.findByText(/关联规则指令仍在结算中/);
    expect(input.value).toBe('修改后的重要草稿');

    // Attempt 2 -> 409 revision_conflict -> fetches latest messages and updates expectedRevision to '2'
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await screen.findByText(/消息已被更新，已同步最新版本并保留你的草稿/);
    expect(apiMocks.messages).toHaveBeenCalledWith('room-1', { limit: 100 });
    expect(input.value).toBe('修改后的重要草稿');

    // Attempt 3 -> uses updated expectedRevision '2' with preserved draft and succeeds!
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await waitFor(() => {
      expect(apiMocks.editMessage).toHaveBeenCalledTimes(3);
    });
    expect(apiMocks.editMessage).toHaveBeenNthCalledWith(3, 'msg-1', {
      expectedRevision: '2',
      blocks: [{ type: 'paragraph', children: [{ type: 'text', text: '修改后的重要草稿' }] }],
    });
    await waitFor(() => {
      expect(screen.queryByText('正在编辑消息')).toBeNull();
    });
  });
});
