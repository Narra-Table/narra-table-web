import type { Member, RoomCharacter, RoomMaskView } from '@/api/model';
import type {
  MediaSourceValue,
  MentionCandidate,
  MentionMeta,
  MessageAudienceValue,
  RoomBlock,
  RoomMessage,
} from './types';

function resolveMaskDefaultAvatarSource(mask: RoomMaskView): MediaSourceValue | undefined {
  const avatars = mask.avatars ?? [];
  if (avatars.length === 0) return undefined;
  if (mask.defaultAvatarId) {
    const matched = avatars.find((a) => a.avatarId === mask.defaultAvatarId);
    if (matched) return matched.source;
  }
  return avatars[0]?.source;
}

function resolveMaskActiveCardName(mask: RoomMaskView): string | undefined {
  const chars = mask.characters ?? [];
  if (chars.length === 0) return undefined;
  if (mask.activeRoomCharacterId) {
    const active = chars.find((c) => c.roomCharacterId === mask.activeRoomCharacterId);
    if (active) return active.name;
  }
  const markedActive = chars.find((c) => c.isActive);
  if (markedActive) return markedActive.name;
  return chars.length === 1 ? chars[0]?.name : undefined;
}

function resolveSelfMaskOwnerUserId(
  mask: RoomMaskView,
  roomMembers: readonly Member[],
  currentUserId: string,
): string | undefined {
  if (mask.selfUserId) return mask.selfUserId;
  if (mask.isOwner && currentUserId) return currentUserId;
  const byName = roomMembers.filter((member) => member.name === mask.name);
  if (byName.length === 1) return byName[0]?.userId;
  return undefined;
}

export function buildMentionLookup({
  roomMasks,
  roomMembers,
  roomCharacters,
  currentUserId,
  currentUserName,
}: {
  roomMasks: readonly RoomMaskView[];
  roomMembers: readonly Member[];
  roomCharacters: readonly RoomCharacter[];
  currentUserId: string;
  currentUserName: string;
}): Map<string, MentionMeta> {
  const map = new Map<string, MentionMeta>();
  const memberById = new Map<string, Member>();

  for (const member of roomMembers) {
    memberById.set(member.userId, member);
    map.set(member.userId, {
      id: member.userId,
      label: member.name,
      kind: 'account',
      ownerUserId: member.userId,
      avatarSource: member.avatarMedia,
    });
  }
  if (currentUserId && currentUserName && !map.has(currentUserId)) {
    map.set(currentUserId, {
      id: currentUserId,
      label: currentUserName,
      kind: 'account',
      ownerUserId: currentUserId,
    });
  }
  for (const char of roomCharacters) {
    map.set(char.roomCharacterId, {
      id: char.roomCharacterId,
      label: char.presentation.name,
      kind: 'roomCharacter',
      avatarSource: char.presentation.avatarMedia,
    });
  }
  for (const mask of roomMasks) {
    if (mask.kind === 'role') {
      map.set(mask.maskId, {
        id: mask.maskId,
        label: mask.name,
        kind: 'roleMask',
        activeCardName: resolveMaskActiveCardName(mask),
        avatarSource: resolveMaskDefaultAvatarSource(mask),
      });
    } else if (mask.kind === 'self') {
      const ownerUserId = resolveSelfMaskOwnerUserId(mask, roomMembers, currentUserId);
      const member = ownerUserId ? memberById.get(ownerUserId) : undefined;
      map.set(mask.maskId, {
        id: mask.maskId,
        label: mask.name,
        kind: 'selfMask',
        ownerUserId,
        avatarSource: resolveMaskDefaultAvatarSource(mask) ?? member?.avatarMedia,
      });
    }
  }
  return map;
}

export function buildMentionCandidates({
  roomMasks,
  roomMembers,
  currentUserId,
}: {
  roomMasks: readonly RoomMaskView[];
  roomMembers: readonly Member[];
  currentUserId: string;
}): MentionCandidate[] {
  const list: MentionCandidate[] = [];
  const memberById = new Map<string, Member>();
  for (const member of roomMembers) {
    memberById.set(member.userId, member);
  }

  // Group 1: Mounted role masks in the room (in-character / proxy-roll).
  for (const mask of roomMasks) {
    if (mask.kind !== 'role') continue;
    const activeCardName = resolveMaskActiveCardName(mask);
    list.push({
      id: mask.maskId,
      label: mask.name,
      targetKind: 'roleMask',
      subtitle: activeCardName ? `卡：${activeCardName}` : '角色面具',
      avatarSource: resolveMaskDefaultAvatarSource(mask),
    });
  }

  // Group 2: Self masks of room members (OOC user reminders), falling back to account only when no self mask is loaded.
  const coveredMemberIds = new Set<string>();
  for (const mask of roomMasks) {
    if (mask.kind !== 'self') continue;
    const ownerUserId = resolveSelfMaskOwnerUserId(mask, roomMembers, currentUserId);
    if (ownerUserId) coveredMemberIds.add(ownerUserId);
    const member = ownerUserId ? memberById.get(ownerUserId) : undefined;
    const isSelf = Boolean((ownerUserId && ownerUserId === currentUserId) || mask.isOwner);
    const subtitle = member?.isOwner ? 'KP' : isSelf ? '本人' : '成员';
    list.push({
      id: mask.maskId,
      label: mask.name,
      targetKind: 'selfMask',
      subtitle,
      avatarSource: resolveMaskDefaultAvatarSource(mask) ?? member?.avatarMedia,
      isSelf,
    });
  }

  for (const member of roomMembers) {
    if (coveredMemberIds.has(member.userId)) continue;
    const isSelf = Boolean(currentUserId && member.userId === currentUserId);
    list.push({
      id: member.userId,
      label: member.name,
      targetKind: 'account',
      subtitle: member.isOwner ? 'KP' : isSelf ? '本人' : '成员',
      avatarSource: member.avatarMedia,
      isSelf,
    });
  }

  return list;
}

export function resolveMentionLabel(
  targetId: string,
  mentionLabels?: ReadonlyMap<string, string>,
): string {
  return mentionLabels?.get(targetId) ?? targetId;
}

export function blockPlainText(
  blocks: readonly RoomBlock[] | null | undefined,
  mentionLabels?: ReadonlyMap<string, string>,
): string {
  if (!blocks?.length) return '';
  const parts: string[] = [];
  for (const block of blocks) {
    if (block.type === 'paragraph') {
      const text = (block.children ?? [])
        .map((child) =>
          child.type === 'text'
            ? child.text
            : `@${resolveMentionLabel(child.targetId, mentionLabels)}`,
        )
        .join('');
      if (text.trim()) parts.push(text.trim());
    } else if (block.type === 'image') {
      parts.push(block.alt ? `[图片] ${block.alt}` : '[图片]');
    } else if (block.type === 'audio') {
      parts.push(block.title ? `[音频] ${block.title}` : '[音频]');
    }
  }
  return parts.join('\n');
}

export function messageParagraphText(
  blocks: readonly RoomBlock[] | null | undefined,
  mentionLabels?: ReadonlyMap<string, string>,
): string {
  if (!blocks?.length) return '';
  const parts: string[] = [];
  for (const block of blocks) {
    if (block.type !== 'paragraph') continue;
    const text = (block.children ?? [])
      .map((child) =>
        child.type === 'text'
          ? child.text
          : `@${resolveMentionLabel(child.targetId, mentionLabels)}`,
      )
      .join('');
    if (text.trim()) parts.push(text.trim());
  }
  return parts.join('\n');
}

export function isOocMessage(
  blocks: readonly RoomBlock[] | null | undefined,
  invocationId?: string,
): boolean {
  if (invocationId) return false;
  if (!blocks?.length) return false;
  const firstParagraph = blocks.find((block) => block.type === 'paragraph');
  if (!firstParagraph?.children?.length) return false;
  const raw = firstParagraph.children
    .map((child) => (child.type === 'text' ? child.text : '@'))
    .join('')
    .trimStart();
  if (!raw) return false;
  if (raw.startsWith('.') || raw.startsWith('。')) return false;
  return raw.startsWith('(') || raw.startsWith('（');
}

export function messageExcerpt(
  message: RoomMessage,
  mentionLabels?: ReadonlyMap<string, string>,
): string {
  return blockPlainText(message.blocks, mentionLabels);
}

export function isSimplePlainTextMessage(message: RoomMessage): boolean {
  const blocks = message.blocks;
  if (!blocks || blocks.length === 0) return false;
  for (const block of blocks) {
    if (block.type !== 'paragraph') return false;
    const children = block.children ?? [];
    if (children.length === 0) return false;
    for (const child of children) {
      if (child.type !== 'text') return false;
      if (child.marks && child.marks.length > 0) return false;
    }
  }
  return true;
}

export function extractSimplePlainText(message: RoomMessage): string {
  return (message.blocks ?? [])
    .filter(
      (block): block is Extract<RoomBlock, { type: 'paragraph' }> => block.type === 'paragraph',
    )
    .map((block) =>
      (block.children ?? []).map((child) => (child.type === 'text' ? child.text : '')).join(''),
    )
    .join('\n');
}

export function extractFirstImageMedia(
  blocks: readonly RoomBlock[] | null | undefined,
): MediaSourceValue | undefined {
  if (!blocks?.length) return undefined;
  for (const block of blocks) {
    if (block.type === 'image' && block.source) {
      return block.source;
    }
  }
  return undefined;
}

export function isMessageUnveiled(
  message: Pick<RoomMessage, 'audience' | 'createdAt'>,
  spaceUnveiledAt?: string | null,
): boolean {
  if (!spaceUnveiledAt || message.audience.kind === 'room') return false;
  const msgMs = Date.parse(message.createdAt);
  const unveilMs = Date.parse(spaceUnveiledAt);
  if (Number.isFinite(msgMs) && Number.isFinite(unveilMs)) {
    return msgMs <= unveilMs;
  }
  return message.createdAt <= spaceUnveiledAt;
}

export function audienceBadgeLabel(
  audience: MessageAudienceValue,
  memberNames?: ReadonlyMap<string, string>,
  ownerId?: string,
): string | null {
  if (audience.kind === 'room') return null;
  if (audience.kind === 'kp') return '仅 KP 可见';
  if (audience.kind === 'members') {
    if (!audience.memberIds.length) return '指定成员可见';
    const names = audience.memberIds.map((id) => memberNames?.get(id) ?? id);
    const ownerIncluded = Boolean(ownerId && audience.memberIds.includes(ownerId));
    if (audience.memberIds.length === 1) {
      if (ownerIncluded) return '仅 KP 可见';
      return `暗骰：${names[0]} 与 KP`;
    }
    return ownerIncluded ? `私语：${names.join('、')}` : `私语：${names.join('、')}（含 KP）`;
  }
  return null;
}

export function formatSendTime(value: string | undefined): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}
