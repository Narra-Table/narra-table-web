import { AtSign, Dice5, Eye, ImagePlus, Smile, UserPen, X } from 'lucide-react';
import { useEffect, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import type { Member, RoomCharacter } from '@/api/model';
import { uploadMediaFile, useMediaSource } from '@/features/resources';
import { cn } from '@/lib/classNames';
import {
  exportComposerDoc,
  runsToDoc,
  type ComposerExport,
  type ComposerNode,
} from '../../model/richText';
import { roomDraftStore, useRoomComposeDraft } from '../../model/roomDraftStore';
import type {
  EditingDraft,
  MediaSourceValue,
  MentionCandidate,
  MessageAudienceValue,
  PresentationValue,
  StagedAttachment,
} from '../../model/types';
import { RichField, type RichFieldHandle } from './RichField';

const FACES = ['(´▽`)', '(；′⌒`)', 'Σ(°△°)', '(￣▽￣)', '（＞人＜）', '(｀・ω・´)'];
const DICE = [
  { label: '公开暗骰 d100', text: '.r 1d100' },
  { label: '暗骰 .rh', text: '.rh 1d100' },
  { label: '技能检定 .ra', text: '.ra 侦查' },
  { label: '理智检定 .sc', text: '.sc 0/1d3' },
  { label: '属性调整 .st', text: '.st 生命值-1' },
];

export interface ComposerSubmitPayload {
  roomId: string;
  draft: ComposerExport;
  attachments: StagedAttachment[];
  presentation: PresentationValue;
  audience: MessageAudienceValue;
  quoteMessageId?: string;
}

interface ComposerProps {
  roomId: string;
  currentUserName: string;
  currentUserId: string;
  presentableCharacters: RoomCharacter[];
  roomMembers: Member[];
  mentionCandidates: MentionCandidate[];
  canSend: boolean;
  frozen: boolean;
  loading: boolean;
  editing: EditingDraft | null;
  onCancelEdit: () => void;
  onSubmit: (payload: ComposerSubmitPayload) => void;
  onSaveEdit: (roomId: string, draft: ComposerExport, attachments: StagedAttachment[]) => void;
}

interface ActiveEditBuffer {
  roomId: string;
  messageId: string;
  doc: ComposerNode;
  exported: ComposerExport;
  attachments: StagedAttachment[];
  uploadingCount: number;
  uploadError: string | null;
}

export function Composer({
  roomId,
  currentUserName,
  currentUserId,
  presentableCharacters,
  roomMembers,
  mentionCandidates,
  canSend,
  frozen,
  loading,
  editing,
  onCancelEdit,
  onSubmit,
  onSaveEdit,
}: ComposerProps) {
  const fieldRef = useRef<RichFieldHandle>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const overrideAvatarInputRef = useRef<HTMLInputElement>(null);
  const barRef = useRef<HTMLDivElement>(null);

  const roomDraft = useRoomComposeDraft(roomId);
  const [editBuffer, setEditBuffer] = useState<ActiveEditBuffer | null>(null);

  const [menu, setMenu] = useState<
    'identity' | 'override' | 'mention' | 'face' | 'dice' | 'audience' | null
  >(null);

  // Close transient popovers on room switch
  useEffect(() => {
    setMenu(null);
  }, [roomId]);

  // Keep selected character valid once room characters have synced
  useEffect(() => {
    if (loading) return;
    if (
      roomDraft.selectedIdentity !== 'account' &&
      !presentableCharacters.some((c) => c.roomCharacterId === roomDraft.selectedIdentity)
    ) {
      roomDraftStore.setIdentity(roomId, 'account');
    }
  }, [loading, presentableCharacters, roomDraft.selectedIdentity, roomId]);

  // Initialize isolated edit buffer only when entering edit mode or changing edited message
  const editingMessageId = editing?.messageId ?? null;
  useEffect(() => {
    if (!editing) {
      setEditBuffer(null);
      return;
    }
    setEditBuffer((prev) => {
      if (prev && prev.roomId === roomId && prev.messageId === editing.messageId) {
        return prev;
      }
      const doc = runsToDoc(editing.runs);
      return {
        roomId,
        messageId: editing.messageId,
        doc,
        exported: exportComposerDoc(doc),
        attachments: [...editing.attachments],
        uploadingCount: 0,
        uploadError: null,
      };
    });
  }, [editing, editingMessageId, roomId]);

  useEffect(() => {
    if (!menu) return;
    function onPointerDown(event: PointerEvent) {
      if (barRef.current?.contains(event.target as Node)) return;
      setMenu(null);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setMenu(null);
    }
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menu]);

  const composeSessionKey = `${roomId}:compose`;
  const activeEdit =
    editing &&
    editBuffer &&
    editBuffer.roomId === roomId &&
    editBuffer.messageId === editing.messageId
      ? editBuffer
      : null;
  const sessionKey = editing ? `${roomId}:edit:${editing.messageId}` : composeSessionKey;

  const initialDoc = editing
    ? activeEdit
      ? activeEdit.doc
      : runsToDoc(editing.runs)
    : roomDraft.doc;

  const activeAttachments = editing
    ? (activeEdit?.attachments ?? editing.attachments)
    : roomDraft.attachments;
  const activeExported = editing
    ? (activeEdit?.exported ?? exportComposerDoc(runsToDoc(editing.runs)))
    : roomDraft.exported;
  const uploadingMedia = editing
    ? (activeEdit?.uploadingCount ?? 0) > 0
    : roomDraft.uploadingCount > 0;
  const uploadError = editing ? (activeEdit?.uploadError ?? null) : roomDraft.uploadError;

  const disabled = !canSend || frozen || loading;

  const activeCharacter =
    roomDraft.selectedIdentity === 'account'
      ? undefined
      : presentableCharacters.find((c) => c.roomCharacterId === roomDraft.selectedIdentity);

  const effectiveDisplayName =
    roomDraft.nameOverride.trim() ||
    (activeCharacter ? activeCharacter.presentation.name : currentUserName || '账号');

  const effectiveAvatarSource: MediaSourceValue | undefined =
    roomDraft.overrideAvatarMedia ??
    activeCharacter?.presentation.avatarMedia ??
    (activeCharacter?.presentation.avatar
      ? { kind: 'external', url: activeCharacter.presentation.avatar }
      : undefined);

  const placeholder = frozen
    ? '该空间插件版本已冻结，当前仅供只读浏览'
    : loading
      ? '正在同步房间…'
      : editing
        ? '编辑发言内容（支持选中文字加粗/着色/注音）'
        : canSend
          ? '输入叙事发言，或以 .r / .ra / .sc / .st 触发规则指令'
          : '请先加入房间以参与发言';

  const canSubmitNow =
    !disabled &&
    !uploadingMedia &&
    (Boolean(activeExported.plain) || activeAttachments.length > 0) &&
    (roomDraft.audienceKind !== 'members' ||
      roomDraft.selectedMemberIds.length > 0 ||
      Boolean(editing));

  function handleDocumentChange(
    targetSessionKey: string,
    doc: ComposerNode,
    exported: ComposerExport,
  ) {
    if (targetSessionKey.endsWith(':compose')) {
      const targetRoomId = targetSessionKey.slice(0, -':compose'.length);
      if (targetRoomId) {
        roomDraftStore.setDocument(targetRoomId, doc, exported);
      }
      return;
    }
    const editMarker = ':edit:';
    const markerIdx = targetSessionKey.indexOf(editMarker);
    if (markerIdx > 0) {
      const targetRoomId = targetSessionKey.slice(0, markerIdx);
      const targetMsgId = targetSessionKey.slice(markerIdx + editMarker.length);
      setEditBuffer((prev) =>
        prev && prev.roomId === targetRoomId && prev.messageId === targetMsgId
          ? { ...prev, doc, exported }
          : prev,
      );
    }
  }

  function buildPresentation(forRoomId: string): PresentationValue {
    const snap = roomDraftStore.getDraft(forRoomId);
    const trimmedOverride = snap.nameOverride.trim();
    const char =
      snap.selectedIdentity === 'account'
        ? undefined
        : presentableCharacters.find((c) => c.roomCharacterId === snap.selectedIdentity);

    if (snap.selectedIdentity === 'account' || !char) {
      return {
        kind: 'account',
        ...(trimmedOverride ? { nameOverride: trimmedOverride } : {}),
        ...(snap.overrideAvatarMedia ? { avatarMedia: snap.overrideAvatarMedia } : {}),
      };
    }
    return {
      kind: 'roomCharacter',
      roomCharacterId: char.roomCharacterId,
      ...(trimmedOverride ? { nameOverride: trimmedOverride } : {}),
      ...(snap.overrideAvatarMedia ? { avatarMedia: snap.overrideAvatarMedia } : {}),
    };
  }

  function buildAudience(forRoomId: string): MessageAudienceValue {
    const snap = roomDraftStore.getDraft(forRoomId);
    if (snap.audienceKind === 'kp') return { kind: 'kp' };
    if (snap.audienceKind === 'members') {
      const ids = Array.from(new Set([currentUserId, ...snap.selectedMemberIds])).filter(Boolean);
      return { kind: 'members', memberIds: ids };
    }
    return { kind: 'room' };
  }

  function handleFieldSubmit(submittedSessionKey: string, next: ComposerExport) {
    if (disabled || uploadingMedia) return;
    if (submittedSessionKey !== sessionKey) return;

    if (editing) {
      if (!next.plain && activeAttachments.length === 0) return;
      onSaveEdit(roomId, next, activeAttachments);
      return;
    }

    const snap = roomDraftStore.getDraft(roomId);
    if (!next.plain && snap.attachments.length === 0) return;
    if (snap.audienceKind === 'members' && snap.selectedMemberIds.length === 0) {
      setMenu('audience');
      return;
    }

    onSubmit({
      roomId,
      draft: next,
      attachments: snap.attachments,
      presentation: buildPresentation(roomId),
      audience: buildAudience(roomId),
      ...(snap.reply ? { quoteMessageId: snap.reply.messageId } : {}),
    });
    roomDraftStore.clearSubmittedCompose(roomId);
  }

  async function handleFileSelect(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    // Bind upload strictly to the room (and edit session, if active) where upload was initiated!
    const originRoomId = roomId;
    const originEditMessageId = editing?.messageId ?? null;

    if (originEditMessageId) {
      if (activeAttachments.length >= 8) {
        setEditBuffer((prev) =>
          prev && prev.roomId === originRoomId && prev.messageId === originEditMessageId
            ? { ...prev, uploadError: '单条消息最多附加 8 个媒体块' }
            : prev,
        );
        return;
      }
      setEditBuffer((prev) =>
        prev && prev.roomId === originRoomId && prev.messageId === originEditMessageId
          ? { ...prev, uploadingCount: prev.uploadingCount + 1, uploadError: null }
          : prev,
      );
      try {
        const asset = await uploadMediaFile(file);
        const isAudio = asset.mimeType.startsWith('audio/');
        const attachment: StagedAttachment = {
          id: crypto.randomUUID(),
          kind: isAudio ? 'audio' : 'image',
          source: { kind: 'asset', assetId: asset.assetId },
          label: file.name.slice(0, 80),
        };
        setEditBuffer((prev) => {
          if (!prev || prev.roomId !== originRoomId || prev.messageId !== originEditMessageId) {
            return prev;
          }
          const nextCount = Math.max(0, prev.uploadingCount - 1);
          if (prev.attachments.length >= 8) {
            return {
              ...prev,
              uploadingCount: nextCount,
              uploadError: '单条消息最多附加 8 个媒体块',
            };
          }
          return {
            ...prev,
            uploadingCount: nextCount,
            attachments: [...prev.attachments, attachment],
          };
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : '媒体上传失败';
        setEditBuffer((prev) =>
          prev && prev.roomId === originRoomId && prev.messageId === originEditMessageId
            ? {
                ...prev,
                uploadingCount: Math.max(0, prev.uploadingCount - 1),
                uploadError: message,
              }
            : prev,
        );
      }
      return;
    }

    const originSnap = roomDraftStore.getDraft(originRoomId);
    if (originSnap.attachments.length >= 8) {
      roomDraftStore.setUploadError(originRoomId, '单条消息最多附加 8 个媒体块');
      return;
    }

    const epoch = roomDraftStore.beginUpload(originRoomId);
    try {
      const asset = await uploadMediaFile(file);
      const isAudio = asset.mimeType.startsWith('audio/');
      roomDraftStore.completeAttachmentUpload(originRoomId, epoch, {
        id: crypto.randomUUID(),
        kind: isAudio ? 'audio' : 'image',
        source: { kind: 'asset', assetId: asset.assetId },
        label: file.name.slice(0, 80),
      });
    } catch (err) {
      roomDraftStore.failUpload(
        originRoomId,
        epoch,
        err instanceof Error ? err.message : '媒体上传失败',
      );
    }
  }

  async function handleOverrideAvatarUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const originRoomId = roomId;
    const epoch = roomDraftStore.beginUpload(originRoomId);
    try {
      const asset = await uploadMediaFile(file);
      roomDraftStore.completeOverrideAvatarUpload(originRoomId, epoch, {
        kind: 'asset',
        assetId: asset.assetId,
      });
    } catch (err) {
      roomDraftStore.failUpload(
        originRoomId,
        epoch,
        err instanceof Error ? err.message : '头像上传失败',
      );
    }
  }

  function handleRemoveAttachment(attachmentId: string) {
    if (editing) {
      setEditBuffer((prev) =>
        prev && prev.roomId === roomId && prev.messageId === editing.messageId
          ? { ...prev, attachments: prev.attachments.filter((att) => att.id !== attachmentId) }
          : prev,
      );
      return;
    }
    roomDraftStore.removeAttachment(roomId, attachmentId);
  }

  const audienceButtonText =
    roomDraft.audienceKind === 'room'
      ? '全员可见'
      : roomDraft.audienceKind === 'kp'
        ? '仅 KP'
        : `私语 (${roomDraft.selectedMemberIds.length})`;

  return (
    <div className="shrink-0 border-t border-border-subtle bg-surface px-3 pt-1.5 pb-3">
      <div ref={barRef} className="mx-auto flex w-full max-w-2xl flex-col gap-2">
        {editing ? (
          <div className="flex items-center justify-between gap-3 border border-accent/40 bg-surface-muted px-3 py-1.5">
            <p className="text-xs font-medium text-accent">正在编辑消息</p>
            <button
              type="button"
              className="shrink-0 cursor-pointer text-xs font-medium text-text-muted hover:text-text"
              onClick={onCancelEdit}
            >
              取消编辑
            </button>
          </div>
        ) : null}

        {roomDraft.reply && !editing ? (
          <div className="flex items-start justify-between gap-3 border-l-2 border-accent bg-surface-muted px-3 py-1.5">
            <p className="min-w-0 truncate text-xs text-text-muted">
              <span className="font-semibold text-text">回复 {roomDraft.reply.senderName}：</span>
              <span>{roomDraft.reply.previewText}</span>
            </p>
            <button
              type="button"
              className="shrink-0 cursor-pointer text-xs font-medium text-text-muted hover:text-text"
              onClick={() => roomDraftStore.setReply(roomId, null)}
            >
              取消
            </button>
          </div>
        ) : null}

        {activeAttachments.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {activeAttachments.map((att) => (
              <span
                key={att.id}
                className="inline-flex items-center gap-1.5 border border-border-subtle bg-surface-muted px-2.5 py-1 text-xs text-text"
              >
                <span className="text-accent">{att.kind === 'audio' ? '[音频]' : '[图片]'}</span>
                <span className="max-w-40 truncate">{att.label}</span>
                <button
                  type="button"
                  aria-label={`移除附件 ${att.label}`}
                  className="cursor-pointer text-text-muted hover:text-danger"
                  onClick={() => handleRemoveAttachment(att.id)}
                >
                  <X className="icon-stroke size-3.5" />
                </button>
              </span>
            ))}
          </div>
        ) : null}

        {uploadError ? <p className="text-xs text-danger">{uploadError}</p> : null}

        <div className="flex flex-wrap items-center gap-1.5 border-b border-border-subtle pb-1.5">
          {/* Identity Switcher */}
          <div className="relative flex items-center gap-1.5">
            <button
              type="button"
              aria-label="切换发言身份"
              aria-expanded={menu === 'identity'}
              disabled={disabled || Boolean(editing)}
              onClick={() => setMenu((current) => (current === 'identity' ? null : 'identity'))}
              className="flex cursor-pointer items-center gap-1.5 border border-border-subtle bg-surface-muted px-2 py-1 text-xs font-medium text-text hover:border-accent disabled:opacity-50"
            >
              <IdentityAvatar source={effectiveAvatarSource} name={effectiveDisplayName} />
              <span className="max-w-28 truncate">{effectiveDisplayName}</span>
            </button>

            {menu === 'identity' ? (
              <div className="absolute bottom-full left-0 z-30 mb-2 max-h-64 w-56 overflow-y-auto border border-border bg-surface p-1 shadow-lg">
                <button
                  type="button"
                  onClick={() => {
                    roomDraftStore.setIdentity(roomId, 'account');
                    setMenu(null);
                  }}
                  className={cn(
                    'flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-left text-xs hover:bg-surface-muted',
                    roomDraft.selectedIdentity === 'account'
                      ? 'font-semibold text-accent'
                      : 'text-text',
                  )}
                >
                  <span>账号：{currentUserName || '当前用户'}</span>
                </button>
                {presentableCharacters.map((char) => (
                  <button
                    key={char.roomCharacterId}
                    type="button"
                    onClick={() => {
                      roomDraftStore.setIdentity(roomId, char.roomCharacterId);
                      setMenu(null);
                    }}
                    className={cn(
                      'flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-left text-xs hover:bg-surface-muted',
                      roomDraft.selectedIdentity === char.roomCharacterId
                        ? 'font-semibold text-accent'
                        : 'text-text',
                    )}
                  >
                    <IdentityAvatar
                      source={
                        char.presentation.avatarMedia ??
                        (char.presentation.avatar
                          ? { kind: 'external', url: char.presentation.avatar }
                          : undefined)
                      }
                      name={char.presentation.name}
                    />
                    <span className="truncate">{char.presentation.name}</span>
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          {/* Temporary Name/Avatar Override */}
          <div className="relative">
            <IconButton
              label="临时覆写名字与头像"
              pressed={
                menu === 'override' ||
                Boolean(roomDraft.nameOverride.trim() || roomDraft.overrideAvatarMedia)
              }
              disabled={disabled || Boolean(editing)}
              onClick={() => setMenu((current) => (current === 'override' ? null : 'override'))}
            >
              <UserPen className="icon-stroke size-4" />
            </IconButton>
            {menu === 'override' ? (
              <div className="absolute bottom-full left-0 z-30 mb-2 flex w-64 flex-col gap-2 border border-border bg-surface p-3 shadow-lg">
                <p className="text-xs font-semibold text-text">单次/临时外显覆写</p>
                <input
                  type="text"
                  aria-label="临时发言名称"
                  maxLength={80}
                  value={roomDraft.nameOverride}
                  onChange={(e) => roomDraftStore.setNameOverride(roomId, e.target.value)}
                  placeholder="留空则使用角色/账号原名"
                  className="border border-border bg-app-bg px-2.5 py-1.5 text-xs text-text outline-none focus:border-accent"
                />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => overrideAvatarInputRef.current?.click()}
                    className="cursor-pointer border border-border px-2.5 py-1 text-xs text-text hover:bg-surface-muted"
                  >
                    上传临时头像
                  </button>
                  {roomDraft.nameOverride || roomDraft.overrideAvatarMedia ? (
                    <button
                      type="button"
                      onClick={() => {
                        roomDraftStore.setNameOverride(roomId, '');
                        roomDraftStore.setOverrideAvatarMedia(roomId, undefined);
                      }}
                      className="cursor-pointer text-xs text-text-muted hover:text-danger"
                    >
                      重置覆写
                    </button>
                  ) : null}
                </div>
                <input
                  ref={overrideAvatarInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/gif,image/webp"
                  className="hidden"
                  onChange={(e) => void handleOverrideAvatarUpload(e)}
                />
              </div>
            ) : null}
          </div>

          {/* @Mention Picker */}
          <div className="relative">
            <IconButton
              label="提及成员或角色"
              pressed={menu === 'mention'}
              disabled={disabled}
              onClick={() => setMenu((current) => (current === 'mention' ? null : 'mention'))}
            >
              <AtSign className="icon-stroke size-4" />
            </IconButton>
            {menu === 'mention' ? (
              <div className="absolute bottom-full left-0 z-30 mb-2 max-h-56 w-52 overflow-y-auto border border-border bg-surface p-1 shadow-lg">
                {mentionCandidates.length === 0 ? (
                  <p className="px-3 py-2 text-xs text-text-muted">暂无可提及对象</p>
                ) : (
                  mentionCandidates.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        fieldRef.current?.insertMention(item.id, item.label);
                        setMenu(null);
                      }}
                      className="flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-1.5 text-left text-xs text-text hover:bg-surface-muted"
                    >
                      <span className="truncate font-medium">@{item.label}</span>
                      {item.subtitle ? (
                        <span className="shrink-0 text-2xs text-text-muted">{item.subtitle}</span>
                      ) : null}
                    </button>
                  ))
                )}
              </div>
            ) : null}
          </div>

          {/* Media Upload */}
          <IconButton
            label="上传图片或音频"
            pressed={uploadingMedia}
            disabled={disabled || uploadingMedia}
            onClick={() => fileInputRef.current?.click()}
          >
            <ImagePlus className="icon-stroke size-4" />
          </IconButton>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/gif,image/webp,audio/wav,audio/ogg,audio/mpeg,audio/mp4,audio/webm"
            className="hidden"
            onChange={(e) => void handleFileSelect(e)}
          />

          {/* Faces */}
          <div className="relative">
            <IconButton
              label="颜文字"
              pressed={menu === 'face'}
              disabled={disabled}
              onClick={() => setMenu((current) => (current === 'face' ? null : 'face'))}
            >
              <Smile className="icon-stroke size-4" />
            </IconButton>
            {menu === 'face' ? (
              <div className="absolute bottom-full left-0 z-30 mb-2 grid w-56 grid-cols-2 gap-1 border border-border bg-surface p-2 shadow-lg">
                {FACES.map((face) => (
                  <button
                    key={face}
                    type="button"
                    className="cursor-pointer px-2 py-1.5 text-xs text-text hover:bg-surface-muted"
                    onClick={() => {
                      fieldRef.current?.insertText(face);
                      setMenu(null);
                    }}
                  >
                    {face}
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          {/* Quick Dice */}
          <div className="relative">
            <IconButton
              label="快捷检定指令"
              pressed={menu === 'dice'}
              disabled={disabled || Boolean(editing)}
              onClick={() => setMenu((current) => (current === 'dice' ? null : 'dice'))}
            >
              <Dice5 className="icon-stroke size-4" />
            </IconButton>
            {menu === 'dice' ? (
              <div className="absolute bottom-full left-0 z-30 mb-2 flex w-44 flex-col border border-border bg-surface p-1 shadow-lg">
                {DICE.map((item) => (
                  <button
                    key={item.text}
                    type="button"
                    className="cursor-pointer px-3 py-1.5 text-left text-xs text-text hover:bg-surface-muted"
                    onClick={() => {
                      fieldRef.current?.insertText(item.text);
                      setMenu(null);
                    }}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          {/* Audience Selector */}
          {!editing ? (
            <div className="relative ml-auto">
              <button
                type="button"
                aria-label="切换可见受众"
                aria-expanded={menu === 'audience'}
                disabled={disabled}
                onClick={() => setMenu((current) => (current === 'audience' ? null : 'audience'))}
                className={cn(
                  'inline-flex cursor-pointer items-center gap-1 border px-2.5 py-1 text-xs font-medium disabled:opacity-50',
                  roomDraft.audienceKind === 'room'
                    ? 'border-border-subtle text-text-muted hover:text-text'
                    : 'border-warning/50 bg-warning/10 text-warning',
                )}
              >
                <Eye className="icon-stroke size-3.5" />
                {audienceButtonText}
              </button>

              {menu === 'audience' ? (
                <div className="absolute right-0 bottom-full z-30 mb-2 flex w-56 flex-col gap-1 border border-border bg-surface p-2 shadow-lg">
                  <button
                    type="button"
                    onClick={() => {
                      roomDraftStore.setAudienceKind(roomId, 'room');
                      setMenu(null);
                    }}
                    className={cn(
                      'cursor-pointer px-2.5 py-1.5 text-left text-xs hover:bg-surface-muted',
                      roomDraft.audienceKind === 'room' ? 'font-semibold text-accent' : 'text-text',
                    )}
                  >
                    全员可见（默认公开）
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      roomDraftStore.setAudienceKind(roomId, 'kp');
                      setMenu(null);
                    }}
                    className={cn(
                      'cursor-pointer px-2.5 py-1.5 text-left text-xs hover:bg-surface-muted',
                      roomDraft.audienceKind === 'kp' ? 'font-semibold text-accent' : 'text-text',
                    )}
                  >
                    仅守密人（KP）可见
                  </button>
                  <button
                    type="button"
                    onClick={() => roomDraftStore.setAudienceKind(roomId, 'members')}
                    className={cn(
                      'cursor-pointer px-2.5 py-1.5 text-left text-xs hover:bg-surface-muted',
                      roomDraft.audienceKind === 'members'
                        ? 'font-semibold text-accent'
                        : 'text-text',
                    )}
                  >
                    指定房间成员私语…
                  </button>
                  {roomDraft.audienceKind === 'members' ? (
                    <div className="mt-1 max-h-36 overflow-y-auto border-t border-border-subtle pt-1">
                      {roomMembers
                        .filter((m) => m.userId !== currentUserId)
                        .map((member) => {
                          const checked = roomDraft.selectedMemberIds.includes(member.userId);
                          return (
                            <label
                              key={member.userId}
                              className="flex cursor-pointer items-center gap-2 px-2 py-1 text-xs text-text hover:bg-surface-muted"
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() =>
                                  roomDraftStore.toggleAudienceMember(roomId, member.userId)
                                }
                              />
                              <span className="truncate">{member.name}</span>
                            </label>
                          );
                        })}
                      {roomMembers.filter((m) => m.userId !== currentUserId).length === 0 ? (
                        <p className="px-2 py-1 text-2xs text-text-muted">暂无其他已加入成员</p>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="flex items-end gap-2">
          <RichField
            ref={fieldRef}
            sessionKey={sessionKey}
            initialDoc={initialDoc}
            isEditing={Boolean(editing)}
            disabled={disabled}
            allowEmptySubmit={activeAttachments.length > 0}
            placeholder={placeholder}
            onDocument={handleDocumentChange}
            onSubmit={handleFieldSubmit}
          />
          <button
            type="button"
            disabled={!canSubmitNow}
            onClick={() => fieldRef.current?.submit()}
            className="cursor-pointer rounded-control bg-accent px-5 py-2.5 text-sm font-semibold text-accent-text transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {uploadingMedia ? '上传中' : editing ? '保存' : '发送'}
          </button>
        </div>
      </div>
    </div>
  );
}

function IconButton({
  label,
  pressed,
  disabled,
  onClick,
  children,
}: {
  label: string;
  pressed: boolean;
  disabled: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'grid size-7 cursor-pointer place-items-center text-text-muted hover:bg-surface-muted hover:text-text disabled:cursor-not-allowed disabled:opacity-40',
        pressed && 'bg-surface-muted text-accent',
      )}
    >
      {children}
    </button>
  );
}

function IdentityAvatar({ source, name }: { source: MediaSourceValue | undefined; name: string }) {
  const media = useMediaSource(source);
  return (
    <span className="grid size-5 shrink-0 place-items-center overflow-hidden bg-surface text-2xs font-semibold text-text">
      {media.url ? (
        <img src={media.url} alt="" className="size-full object-cover" />
      ) : (
        (name || '账').slice(0, 1)
      )}
    </span>
  );
}
