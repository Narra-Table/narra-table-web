import type {
  Member,
  Message,
  MessageAudience,
  MessageBlocksItem,
  MessageSubmitPresentation,
  RoomCharacter,
  SenderSnapshotAvatarMedia,
} from '@/api/model';
import type { PendingRoomOperation } from '@/lib/realtimeClient';

export type RoomMessage = Message;
export type RoomBlock = MessageBlocksItem;
export type MediaSourceValue = SenderSnapshotAvatarMedia;
export type MessageAudienceValue = MessageAudience;
export type PresentationValue = MessageSubmitPresentation;

export interface TextRun {
  type: 'text';
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strikethrough?: boolean;
  color?: string;
  background?: string;
  ruby?: string;
}

export interface MentionRun {
  type: 'mention';
  targetId: string;
  label?: string;
}

export type ComposerRun = TextRun | MentionRun;

export type InlineChild = NonNullable<
  Extract<MessageBlocksItem, { type: 'paragraph' }>['children']
>[number];

export type InlineMark = NonNullable<Extract<InlineChild, { type: 'text' }>['marks']>[number];

export interface StagedReply {
  messageId: string;
  senderName: string;
  previewText: string;
}

export interface StagedAttachment {
  id: string;
  kind: 'image' | 'audio';
  source: MediaSourceValue;
  label: string;
}

export interface EditingDraft {
  messageId: string;
  expectedRevision: string;
  runs: ComposerRun[];
  attachments: StagedAttachment[];
}

export interface MentionCandidate {
  id: string;
  label: string;
  subtitle?: string;
}

export interface MessageGroup {
  kind: 'speech';
  messages: RoomMessage[];
}

export type StreamItem =
  | { kind: 'group'; group: MessageGroup }
  | { kind: 'pending'; pending: PendingRoomOperation };

export interface RoomChatContextData {
  currentUserId: string;
  currentUserName: string;
  isOwner: boolean;
  joined: boolean;
  frozen: boolean;
  roomMembers: Member[];
  roomCharacters: RoomCharacter[];
}
