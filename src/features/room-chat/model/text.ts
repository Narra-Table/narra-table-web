import type { MessageAudienceValue, RoomBlock, RoomMessage } from './types';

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

export function messageExcerpt(
  message: RoomMessage,
  mentionLabels?: ReadonlyMap<string, string>,
): string {
  return blockPlainText(message.blocks, mentionLabels);
}

export function audienceBadgeLabel(
  audience: MessageAudienceValue,
  memberNames?: ReadonlyMap<string, string>,
): string | null {
  if (audience.kind === 'room') return null;
  if (audience.kind === 'kp') return '仅 KP 可见';
  if (audience.kind === 'members') {
    if (!audience.memberIds.length) return '指定成员可见';
    const names = audience.memberIds.map((id) => memberNames?.get(id) ?? id);
    return `私语：${names.join('、')}`;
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
