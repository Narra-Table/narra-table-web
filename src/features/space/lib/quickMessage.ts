import type {
  MessageAudience,
  MessageSubmit,
  MessageSubmitPresentation,
  Room,
  RoomCharacter,
} from '@/api/model';
import type { RoomComposeDraft } from '@/features/room-chat';

export type QuickMessageSubmitInput = Omit<MessageSubmit, 'clientOperationId'>;

function resolveActiveCharacter(
  selectedIdentity: string,
  characters: readonly RoomCharacter[],
): RoomCharacter | undefined {
  if (selectedIdentity === 'account') return undefined;
  return characters.find((c) => c.canPresent && c.roomCharacterId === selectedIdentity);
}

export function buildQuickMessageSubmit({
  roomId,
  draft,
  characters,
  synced,
  currentUserId,
}: {
  roomId: string;
  draft: RoomComposeDraft;
  characters: readonly RoomCharacter[];
  synced: boolean;
  currentUserId: string;
}): QuickMessageSubmitInput | null {
  const trimmed = draft.quickText.trim();
  if (!trimmed) return null;
  if (draft.audienceKind === 'members' && draft.selectedMemberIds.length === 0) {
    return null;
  }

  const trimmedOverride = draft.nameOverride.trim();
  const activeCharacter = resolveActiveCharacter(draft.selectedIdentity, characters);

  let presentation: MessageSubmitPresentation;
  if (draft.selectedIdentity !== 'account' && activeCharacter) {
    presentation = {
      kind: 'roomCharacter',
      roomCharacterId: activeCharacter.roomCharacterId,
      ...(trimmedOverride ? { nameOverride: trimmedOverride } : {}),
      ...(draft.overrideAvatarMedia ? { avatarMedia: draft.overrideAvatarMedia } : {}),
    };
  } else if (draft.selectedIdentity !== 'account' && !synced && characters.length === 0) {
    presentation = {
      kind: 'roomCharacter',
      roomCharacterId: draft.selectedIdentity,
      ...(trimmedOverride ? { nameOverride: trimmedOverride } : {}),
      ...(draft.overrideAvatarMedia ? { avatarMedia: draft.overrideAvatarMedia } : {}),
    };
  } else {
    presentation = {
      kind: 'account',
      ...(trimmedOverride ? { nameOverride: trimmedOverride } : {}),
      ...(draft.overrideAvatarMedia ? { avatarMedia: draft.overrideAvatarMedia } : {}),
    };
  }

  const audience: MessageAudience =
    draft.audienceKind === 'kp'
      ? { kind: 'kp' }
      : draft.audienceKind === 'members'
        ? {
            kind: 'members',
            memberIds: Array.from(new Set([currentUserId, ...draft.selectedMemberIds])).filter(
              Boolean,
            ),
          }
        : { kind: 'room' };

  return {
    roomId,
    presentation,
    blocks: [{ type: 'paragraph', children: [{ type: 'text', text: trimmed }] }],
    audience,
    ...(draft.reply ? { quoteMessageId: draft.reply.messageId } : {}),
  };
}

export function formatQuickMessagePlaceholder({
  room,
  frozen,
  archived = false,
  isObserver = false,
  draft,
  characters,
  synced = false,
  currentUserName,
}: {
  room?: Pick<Room, 'joined'>;
  frozen: boolean;
  archived?: boolean;
  isObserver?: boolean;
  draft: RoomComposeDraft;
  characters: readonly RoomCharacter[];
  synced?: boolean;
  currentUserName: string;
}): string {
  if (room && !room.joined) return '请先加入当前房间';
  if (archived) return '当前空间已归档（只读）';
  if (frozen) return '当前空间插件版本已冻结（只读）';
  if (isObserver) return '观战模式（OB）仅可浏览，无法发言';
  if (draft.audienceKind === 'members' && draft.selectedMemberIds.length === 0) {
    return '私语模式未选定成员，请先在输入框选择受众';
  }

  const activeCharacter = resolveActiveCharacter(draft.selectedIdentity, characters);
  const trimmedOverride = draft.nameOverride.trim();
  const isCharacterMode =
    Boolean(activeCharacter) ||
    (draft.selectedIdentity !== 'account' && !synced && characters.length === 0);
  const displayName =
    trimmedOverride ||
    activeCharacter?.presentation.name ||
    (isCharacterMode ? '角色' : currentUserName || '账号');

  const identityPrefix = isCharacterMode ? `以角色「${displayName}」` : `以「${displayName}」`;
  const audienceTag =
    draft.audienceKind === 'kp'
      ? '[仅 KP 可见] '
      : draft.audienceKind === 'members'
        ? `[私语 ${draft.selectedMemberIds.length} 人] `
        : '公开';
  const replySuffix = draft.reply ? `回复 ${draft.reply.senderName}` : '快捷发言';

  return `${identityPrefix}${audienceTag}${replySuffix}（回车发送）`;
}
