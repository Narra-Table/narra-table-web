import { AtSign, Dice5, Eye, ImagePlus, Smile, UserPen, X } from 'lucide-react';
import { useEffect, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import type { Member, RoomCharacter } from '@/api/model';
import { uploadMediaFile, useMediaSource } from '@/features/resources';
import { cn } from '@/lib/classNames';
import type { ComposerExport } from '../../model/richText';
import type {
  EditingDraft,
  MediaSourceValue,
  MentionCandidate,
  MessageAudienceValue,
  PresentationValue,
  StagedAttachment,
  StagedReply,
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
  draft: ComposerExport;
  attachments: StagedAttachment[];
  presentation: PresentationValue;
  audience: MessageAudienceValue;
}

interface ComposerProps {
  currentUserName: string;
  currentUserId: string;
  presentableCharacters: RoomCharacter[];
  roomMembers: Member[];
  mentionCandidates: MentionCandidate[];
  canSend: boolean;
  frozen: boolean;
  loading: boolean;
  reply: StagedReply | null;
  onClearReply: () => void;
  editing: EditingDraft | null;
  onCancelEdit: () => void;
  onSubmit: (payload: ComposerSubmitPayload) => void;
  onSaveEdit: (draft: ComposerExport, attachments: StagedAttachment[]) => void;
}

export function Composer({
  currentUserName,
  currentUserId,
  presentableCharacters,
  roomMembers,
  mentionCandidates,
  canSend,
  frozen,
  loading,
  reply,
  onClearReply,
  editing,
  onCancelEdit,
  onSubmit,
  onSaveEdit,
}: ComposerProps) {
  const fieldRef = useRef<RichFieldHandle>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const overrideAvatarInputRef = useRef<HTMLInputElement>(null);
  const barRef = useRef<HTMLDivElement>(null);

  const [draft, setDraft] = useState<ComposerExport>({ plain: '', nodes: [], command: false });
  const [attachments, setAttachments] = useState<StagedAttachment[]>([]);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const [selectedIdentity, setSelectedIdentity] = useState<string>('account');
  const [nameOverride, setNameOverride] = useState('');
  const [overrideAvatarMedia, setOverrideAvatarMedia] = useState<MediaSourceValue | undefined>(
    undefined,
  );

  const [audienceKind, setAudienceKind] = useState<'room' | 'kp' | 'members'>('room');
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[]>([]);

  const [menu, setMenu] = useState<
    'identity' | 'override' | 'mention' | 'face' | 'dice' | 'audience' | null
  >(null);

  const disabled = !canSend || frozen || loading;

  // Keep selected character valid when characters list updates
  useEffect(() => {
    if (
      selectedIdentity !== 'account' &&
      !presentableCharacters.some((c) => c.roomCharacterId === selectedIdentity)
    ) {
      setSelectedIdentity('account');
    }
  }, [presentableCharacters, selectedIdentity]);

  // Sync attachments only when entering/leaving edit mode or switching target message
  const prevEditingIdRef = useRef<string | null>(null);
  useEffect(() => {
    const nextId = editing?.messageId ?? null;
    if (prevEditingIdRef.current !== nextId) {
      prevEditingIdRef.current = nextId;
      setAttachments(editing ? editing.attachments : []);
    }
  }, [editing]);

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

  const activeCharacter =
    selectedIdentity === 'account'
      ? undefined
      : presentableCharacters.find((c) => c.roomCharacterId === selectedIdentity);

  const effectiveDisplayName =
    nameOverride.trim() ||
    (activeCharacter ? activeCharacter.presentation.name : currentUserName || '账号');

  const effectiveAvatarSource: MediaSourceValue | undefined =
    overrideAvatarMedia ??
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
    (Boolean(draft.plain) || attachments.length > 0) &&
    (audienceKind !== 'members' || selectedMemberIds.length > 0 || Boolean(editing));

  function buildPresentation(): PresentationValue {
    const trimmedOverride = nameOverride.trim();
    if (selectedIdentity === 'account' || !activeCharacter) {
      return {
        kind: 'account',
        ...(trimmedOverride ? { nameOverride: trimmedOverride } : {}),
        ...(overrideAvatarMedia ? { avatarMedia: overrideAvatarMedia } : {}),
      };
    }
    return {
      kind: 'roomCharacter',
      roomCharacterId: activeCharacter.roomCharacterId,
      ...(trimmedOverride ? { nameOverride: trimmedOverride } : {}),
      ...(overrideAvatarMedia ? { avatarMedia: overrideAvatarMedia } : {}),
    };
  }

  function buildAudience(): MessageAudienceValue {
    if (audienceKind === 'kp') return { kind: 'kp' };
    if (audienceKind === 'members') {
      const ids = Array.from(new Set([currentUserId, ...selectedMemberIds])).filter(Boolean);
      return { kind: 'members', memberIds: ids };
    }
    return { kind: 'room' };
  }

  function handleFieldSubmit(next: ComposerExport) {
    if (disabled || uploadingMedia) return;
    if (!next.plain && attachments.length === 0) return;
    if (editing) {
      onSaveEdit(next, attachments);
      return;
    }
    if (audienceKind === 'members' && selectedMemberIds.length === 0) {
      setMenu('audience');
      return;
    }
    onSubmit({
      draft: next,
      attachments,
      presentation: buildPresentation(),
      audience: buildAudience(),
    });
    setAttachments([]);
  }

  async function handleFileSelect(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (attachments.length >= 8) {
      setUploadError('单条消息最多附加 8 个媒体块');
      return;
    }
    setUploadingMedia(true);
    setUploadError(null);
    try {
      const asset = await uploadMediaFile(file);
      const isAudio = asset.mimeType.startsWith('audio/');
      setAttachments((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          kind: isAudio ? 'audio' : 'image',
          source: { kind: 'asset', assetId: asset.assetId },
          label: file.name.slice(0, 80),
        },
      ]);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : '媒体上传失败');
    } finally {
      setUploadingMedia(false);
    }
  }

  async function handleOverrideAvatarUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setUploadingMedia(true);
    setUploadError(null);
    try {
      const asset = await uploadMediaFile(file);
      setOverrideAvatarMedia({ kind: 'asset', assetId: asset.assetId });
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : '头像上传失败');
    } finally {
      setUploadingMedia(false);
    }
  }

  function toggleAudienceMember(userId: string) {
    setSelectedMemberIds((current) =>
      current.includes(userId) ? current.filter((id) => id !== userId) : [...current, userId],
    );
  }

  const audienceButtonText =
    audienceKind === 'room'
      ? '全员可见'
      : audienceKind === 'kp'
        ? '仅 KP'
        : `私语 (${selectedMemberIds.length})`;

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

        {reply && !editing ? (
          <div className="flex items-start justify-between gap-3 border-l-2 border-accent bg-surface-muted px-3 py-1.5">
            <p className="min-w-0 truncate text-xs text-text-muted">
              <span className="font-semibold text-text">回复 {reply.senderName}：</span>
              <span>{reply.previewText}</span>
            </p>
            <button
              type="button"
              className="shrink-0 cursor-pointer text-xs font-medium text-text-muted hover:text-text"
              onClick={onClearReply}
            >
              取消
            </button>
          </div>
        ) : null}

        {attachments.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {attachments.map((att) => (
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
                  onClick={() =>
                    setAttachments((prev) => prev.filter((candidate) => candidate.id !== att.id))
                  }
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
                    setSelectedIdentity('account');
                    setMenu(null);
                  }}
                  className={cn(
                    'flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-left text-xs hover:bg-surface-muted',
                    selectedIdentity === 'account' ? 'font-semibold text-accent' : 'text-text',
                  )}
                >
                  <span>账号：{currentUserName || '当前用户'}</span>
                </button>
                {presentableCharacters.map((char) => (
                  <button
                    key={char.roomCharacterId}
                    type="button"
                    onClick={() => {
                      setSelectedIdentity(char.roomCharacterId);
                      setMenu(null);
                    }}
                    className={cn(
                      'flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-left text-xs hover:bg-surface-muted',
                      selectedIdentity === char.roomCharacterId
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
              pressed={menu === 'override' || Boolean(nameOverride.trim() || overrideAvatarMedia)}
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
                  value={nameOverride}
                  onChange={(e) => setNameOverride(e.target.value)}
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
                  {nameOverride || overrideAvatarMedia ? (
                    <button
                      type="button"
                      onClick={() => {
                        setNameOverride('');
                        setOverrideAvatarMedia(undefined);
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
                  audienceKind === 'room'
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
                      setAudienceKind('room');
                      setMenu(null);
                    }}
                    className={cn(
                      'cursor-pointer px-2.5 py-1.5 text-left text-xs hover:bg-surface-muted',
                      audienceKind === 'room' ? 'font-semibold text-accent' : 'text-text',
                    )}
                  >
                    全员可见（默认公开）
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAudienceKind('kp');
                      setMenu(null);
                    }}
                    className={cn(
                      'cursor-pointer px-2.5 py-1.5 text-left text-xs hover:bg-surface-muted',
                      audienceKind === 'kp' ? 'font-semibold text-accent' : 'text-text',
                    )}
                  >
                    仅守密人（KP）可见
                  </button>
                  <button
                    type="button"
                    onClick={() => setAudienceKind('members')}
                    className={cn(
                      'cursor-pointer px-2.5 py-1.5 text-left text-xs hover:bg-surface-muted',
                      audienceKind === 'members' ? 'font-semibold text-accent' : 'text-text',
                    )}
                  >
                    指定房间成员私语…
                  </button>
                  {audienceKind === 'members' ? (
                    <div className="mt-1 max-h-36 overflow-y-auto border-t border-border-subtle pt-1">
                      {roomMembers
                        .filter((m) => m.userId !== currentUserId)
                        .map((member) => {
                          const checked = selectedMemberIds.includes(member.userId);
                          return (
                            <label
                              key={member.userId}
                              className="flex cursor-pointer items-center gap-2 px-2 py-1 text-xs text-text hover:bg-surface-muted"
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleAudienceMember(member.userId)}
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
            disabled={disabled}
            allowEmptySubmit={attachments.length > 0}
            placeholder={placeholder}
            editing={editing ? { messageId: editing.messageId, runs: editing.runs } : null}
            onDocument={setDraft}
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
