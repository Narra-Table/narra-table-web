import { describe, expect, it } from 'vitest';
import type { RoomCharacter } from '@/api/model';
import type { RoomComposeDraft } from '@/features/room-chat';
import { buildQuickMessageSubmit, formatQuickMessagePlaceholder } from './quickMessage';

function makeDraft(overrides: Partial<RoomComposeDraft> = {}): RoomComposeDraft {
  return {
    doc: null,
    exported: { plain: '', rawPlain: '', nodes: [], command: false },
    attachments: [],
    uploadingCount: 0,
    uploadError: null,
    reply: null,
    selectedIdentity: 'account',
    identityExplicitlyChosen: false,
    nameOverride: '',
    overrideAvatarMedia: undefined,
    audienceKind: 'room',
    selectedMemberIds: [],
    oocMode: false,
    quickText: '你好，调查员',
    ...overrides,
  };
}

const sampleChar: RoomCharacter = {
  roomCharacterId: 'rc-1',
  roomId: 'room-1',
  kind: 'character',
  ruleId: 'coc7',
  revision: '3',
  schemaVersion: '1',
  sourceCharacterId: 'char-1',
  sourceRevision: '1',
  data: {},
  canPresent: true,
  canAct: true,
  presentation: {
    name: '林夏',
    avatar: '',
  },
};

describe('quickMessage', () => {
  it('preserves character identity, override, kp audience, and quoteMessageId', () => {
    const draft = makeDraft({
      selectedIdentity: 'rc-1',
      nameOverride: '伪装的林夏',
      overrideAvatarMedia: { kind: 'asset', assetId: 'asset-9' },
      audienceKind: 'kp',
      reply: { messageId: 'msg-42', senderName: 'KP', previewText: '你听到了脚步声' },
      quickText: '  悄悄推开门  ',
    });

    const payload = buildQuickMessageSubmit({
      roomId: 'room-1',
      draft,
      characters: [sampleChar],
      synced: true,
      currentUserId: 'u-1',
    });

    expect(payload).toEqual({
      roomId: 'room-1',
      presentation: {
        kind: 'roomCharacter',
        roomCharacterId: 'rc-1',
        nameOverride: '伪装的林夏',
        avatarMedia: { kind: 'asset', assetId: 'asset-9' },
      },
      blocks: [{ type: 'paragraph', children: [{ type: 'text', text: '悄悄推开门' }] }],
      audience: { kind: 'kp' },
      quoteMessageId: 'msg-42',
    });
  });

  it('builds member whisper audience and blocks empty member selection', () => {
    const emptyMembers = buildQuickMessageSubmit({
      roomId: 'room-1',
      draft: makeDraft({ audienceKind: 'members', selectedMemberIds: [] }),
      characters: [sampleChar],
      synced: true,
      currentUserId: 'u-1',
    });
    expect(emptyMembers).toBeNull();

    const whisper = buildQuickMessageSubmit({
      roomId: 'room-1',
      draft: makeDraft({ audienceKind: 'members', selectedMemberIds: ['u-2', 'u-1'] }),
      characters: [sampleChar],
      synced: true,
      currentUserId: 'u-1',
    });
    expect(whisper?.audience).toEqual({ kind: 'members', memberIds: ['u-1', 'u-2'] });
  });

  it('falls back to account when selected character is no longer presentable after sync', () => {
    const payload = buildQuickMessageSubmit({
      roomId: 'room-1',
      draft: makeDraft({ selectedIdentity: 'rc-removed' }),
      characters: [sampleChar],
      synced: true,
      currentUserId: 'u-1',
    });
    expect(payload?.presentation).toEqual({ kind: 'account' });
  });

  it('formats placeholder with speaking identity and secret veil state', () => {
    expect(
      formatQuickMessagePlaceholder({
        room: { joined: true },
        frozen: false,
        draft: makeDraft({ selectedIdentity: 'rc-1', audienceKind: 'kp' }),
        characters: [sampleChar],
        synced: true,
        currentUserName: '社老师',
      }),
    ).toBe('以角色「林夏」[仅 KP 可见] 快捷发言');

    expect(
      formatQuickMessagePlaceholder({
        room: { joined: true },
        frozen: false,
        draft: makeDraft({ audienceKind: 'members', selectedMemberIds: ['u-2'] }),
        characters: [sampleChar],
        synced: true,
        currentUserName: '社老师',
      }),
    ).toBe('以「社老师」[私语 1 人] 快捷发言');

    expect(
      formatQuickMessagePlaceholder({
        room: { joined: true },
        frozen: false,
        draft: makeDraft({ audienceKind: 'members', selectedMemberIds: [] }),
        characters: [sampleChar],
        synced: true,
        currentUserName: '社老师',
      }),
    ).toBe('私语模式未选定成员，请先在输入框选择受众');

    expect(
      formatQuickMessagePlaceholder({
        room: { joined: true },
        frozen: false,
        archived: true,
        draft: makeDraft(),
        characters: [sampleChar],
        synced: true,
        currentUserName: '社老师',
      }),
    ).toBe('当前空间已归档（只读）');

    expect(
      formatQuickMessagePlaceholder({
        room: { joined: true },
        frozen: false,
        isObserver: true,
        draft: makeDraft(),
        characters: [sampleChar],
        synced: true,
        currentUserName: '社老师',
      }),
    ).toBe('观战模式（OB）仅可浏览，无法发言');
  });
});
