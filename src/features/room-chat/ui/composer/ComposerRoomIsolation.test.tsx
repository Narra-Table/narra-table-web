/** @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Asset } from '@/api/model';
import { AppToolbarControls } from '@/features/app-toolbar';
import { clearAuth } from '@/lib/authSession';
import { roomDraftStore, useRoomComposeDraft } from '../../model/roomDraftStore';
import { Composer, type ComposerSubmitPayload } from './Composer';

const uploadMediaFileMock = vi.hoisted(() => vi.fn<(file: File) => Promise<Asset>>());

vi.mock('@/features/resources', () => ({
  uploadMediaFile: uploadMediaFileMock,
  useMediaSource: () => ({ url: undefined, loading: false, failed: false }),
}));

beforeEach(() => {
  if (!Range.prototype.getClientRects) {
    Range.prototype.getClientRects = () =>
      ({
        length: 0,
        item: () => null,
        [Symbol.iterator]: function* () {},
      }) as DOMRectList;
  }
  if (!Range.prototype.getBoundingClientRect) {
    Range.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);
  }
  uploadMediaFileMock.mockReset();
  roomDraftStore.clearAll();
});

afterEach(() => {
  cleanup();
  roomDraftStore.clearAll();
});

function QuickToolbarHarness({
  roomId,
  onSend,
}: {
  roomId: string;
  onSend: (roomId: string, text: string) => void;
}) {
  const draft = useRoomComposeDraft(roomId);
  return (
    <div className="flex">
      <AppToolbarControls
        definition={{
          placement: 'docked',
          content: {
            kind: 'chat-switcher',
            message: {
              scopeKey: roomId,
              label: '聊天输入',
              placeholder: '快捷输入消息（回车发送）',
              value: draft.quickText,
              onChange: (next) => roomDraftStore.setQuickText(roomId, next),
              onSubmit: () => {
                const trimmed = roomDraftStore.getDraft(roomId).quickText.trim();
                if (!trimmed) return;
                onSend(roomId, trimmed);
                roomDraftStore.setQuickText(roomId, '');
              },
            },
            search: {
              label: '搜索聊天记录',
              placeholder: '搜索聊天记录',
              value: '',
              onChange: () => {},
            },
          },
        }}
      />
    </div>
  );
}

describe('Composer & Quick Toolbar room-scoped draft isolation', () => {
  it('isolates draft text and attachments per room so switching to room-b never sends room-a draft', async () => {
    uploadMediaFileMock.mockResolvedValueOnce({
      assetId: 'asset-room-a',
      mimeType: 'image/png',
      size: 128,
    });

    const submitted: ComposerSubmitPayload[] = [];
    const { container, rerender } = render(
      <Composer
        roomId="room-a"
        currentUserName="调查员"
        currentUserId="u-1"
        presentableCharacters={[]}
        roomMembers={[]}
        mentionCandidates={[]}
        canSend
        frozen={false}
        loading={false}
        editing={null}
        onCancelEdit={() => {}}
        onSubmit={(payload) => submitted.push(payload)}
        onSaveEdit={() => {}}
      />,
    );

    // 1. Insert draft text and upload an image in room-a
    fireEvent.click(screen.getByRole('button', { name: '颜文字' }));
    fireEvent.click(screen.getByRole('button', { name: '(´▽`)' }));

    const mediaInput = container.querySelector(
      'input[type="file"][accept*="audio"]',
    ) as HTMLInputElement;
    const fileA = new File([new Uint8Array([1, 2, 3])], 'clue-a.png', { type: 'image/png' });
    fireEvent.change(mediaInput, { target: { files: [fileA] } });

    await screen.findByText('clue-a.png');
    const sendBtnA = screen.getByRole('button', { name: '发送' }) as HTMLButtonElement;
    expect(sendBtnA.disabled).toBe(false);

    // 2. Switch active room to room-b BEFORE sending
    rerender(
      <Composer
        roomId="room-b"
        currentUserName="调查员"
        currentUserId="u-1"
        presentableCharacters={[]}
        roomMembers={[]}
        mentionCandidates={[]}
        canSend
        frozen={false}
        loading={false}
        editing={null}
        onCancelEdit={() => {}}
        onSubmit={(payload) => submitted.push(payload)}
        onSaveEdit={() => {}}
      />,
    );

    // room-b must have no leaked attachment or text, and Send button must be disabled
    expect(screen.queryByText('clue-a.png')).toBeNull();
    const sendBtnB = screen.getByRole('button', { name: '发送' }) as HTMLButtonElement;
    expect(sendBtnB.disabled).toBe(true);
    fireEvent.click(sendBtnB);
    expect(submitted).toHaveLength(0);

    // 3. Insert different text in room-b and send -> only room-b text is sent to room-b (no image!)
    fireEvent.click(screen.getByRole('button', { name: '快捷检定指令' }));
    fireEvent.click(screen.getByRole('button', { name: '公开暗骰 d100' }));
    expect(sendBtnB.disabled).toBe(false);
    fireEvent.click(sendBtnB);

    expect(submitted).toHaveLength(1);
    expect(submitted[0]?.roomId).toBe('room-b');
    expect(submitted[0]?.draft.plain).toBe('.r 1d100');
    expect(submitted[0]?.attachments).toEqual([]);

    // 4. Switch back to room-a -> original draft text and clue-a.png are still preserved!
    rerender(
      <Composer
        roomId="room-a"
        currentUserName="调查员"
        currentUserId="u-1"
        presentableCharacters={[]}
        roomMembers={[]}
        mentionCandidates={[]}
        canSend
        frozen={false}
        loading={false}
        editing={null}
        onCancelEdit={() => {}}
        onSubmit={(payload) => submitted.push(payload)}
        onSaveEdit={() => {}}
      />,
    );

    expect(screen.getByText('clue-a.png')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: '发送' }));

    expect(submitted).toHaveLength(2);
    expect(submitted[1]?.roomId).toBe('room-a');
    expect(submitted[1]?.draft.plain).toBe('(´▽`)');
    expect(submitted[1]?.attachments).toHaveLength(1);
    expect(submitted[1]?.attachments[0]?.source).toEqual({
      kind: 'asset',
      assetId: 'asset-room-a',
    });
  });

  it('binds an in-flight attachment upload strictly to the room that initiated the upload', async () => {
    let resolveUpload!: (asset: Asset) => void;
    uploadMediaFileMock.mockImplementationOnce(
      () =>
        new Promise<Asset>((resolve) => {
          resolveUpload = resolve;
        }),
    );

    const submitted: ComposerSubmitPayload[] = [];
    const { container, rerender } = render(
      <Composer
        roomId="room-a"
        currentUserName="调查员"
        currentUserId="u-1"
        presentableCharacters={[]}
        roomMembers={[]}
        mentionCandidates={[]}
        canSend
        frozen={false}
        loading={false}
        editing={null}
        onCancelEdit={() => {}}
        onSubmit={(payload) => submitted.push(payload)}
        onSaveEdit={() => {}}
      />,
    );

    // Start upload in room-a
    const mediaInput = container.querySelector(
      'input[type="file"][accept*="audio"]',
    ) as HTMLInputElement;
    fireEvent.change(mediaInput, {
      target: { files: [new File([new Uint8Array([9])], 'inflight-a.png', { type: 'image/png' })] },
    });
    expect(screen.getByRole('button', { name: '上传中' })).toBeDefined();

    // Switch to room-b while room-a's upload is still in flight
    rerender(
      <Composer
        roomId="room-b"
        currentUserName="调查员"
        currentUserId="u-1"
        presentableCharacters={[]}
        roomMembers={[]}
        mentionCandidates={[]}
        canSend
        frozen={false}
        loading={false}
        editing={null}
        onCancelEdit={() => {}}
        onSubmit={(payload) => submitted.push(payload)}
        onSaveEdit={() => {}}
      />,
    );

    // room-b should NOT be blocked by room-a's upload
    expect(screen.queryByRole('button', { name: '上传中' })).toBeNull();

    // Resolve room-a's upload while viewing room-b
    await act(async () => {
      resolveUpload({
        assetId: 'asset-inflight-a',
        mimeType: 'image/png',
        size: 64,
      });
    });

    // Attachment must NOT leak into room-b; it must be stored in room-a
    expect(screen.queryByText('inflight-a.png')).toBeNull();
    expect(roomDraftStore.getDraft('room-b').attachments).toEqual([]);
    await waitFor(() => {
      expect(roomDraftStore.getDraft('room-a').attachments).toHaveLength(1);
    });
    expect(roomDraftStore.getDraft('room-a').attachments[0]?.label).toBe('inflight-a.png');
  });

  it('isolates quick toolbar chat drafts per room and clears all drafts on logout', () => {
    const sent: Array<{ roomId: string; text: string }> = [];
    const { rerender } = render(
      <QuickToolbarHarness
        roomId="room-a"
        onSend={(roomId, text) => sent.push({ roomId, text })}
      />,
    );

    const inputA = screen.getByLabelText('聊天输入') as HTMLInputElement;
    fireEvent.change(inputA, { target: { value: '房间A的快捷输入' } });
    expect(inputA.value).toBe('房间A的快捷输入');

    // Switch to room-b: quick input must be empty and clicking Send sends nothing
    rerender(
      <QuickToolbarHarness
        roomId="room-b"
        onSend={(roomId, text) => sent.push({ roomId, text })}
      />,
    );
    const inputB = screen.getByLabelText('聊天输入') as HTMLInputElement;
    expect(inputB.value).toBe('');
    fireEvent.click(screen.getByRole('button', { name: '发送消息' }));
    expect(sent).toEqual([]);

    // Switch back to room-a: draft is preserved
    rerender(
      <QuickToolbarHarness
        roomId="room-a"
        onSend={(roomId, text) => sent.push({ roomId, text })}
      />,
    );
    expect((screen.getByLabelText('聊天输入') as HTMLInputElement).value).toBe('房间A的快捷输入');

    // Logout wipes all room drafts
    act(() => {
      clearAuth();
    });
    expect((screen.getByLabelText('聊天输入') as HTMLInputElement).value).toBe('');
  });
});
