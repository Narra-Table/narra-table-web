import {
  AtSign,
  Check,
  ChevronDown,
  Dice5,
  Eye,
  ImagePlus,
  SendHorizontal,
  Settings2,
  Smile,
  User,
  UserPen,
  VenetianMask,
  X,
} from 'lucide-react';
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type DragEvent,
  type ReactNode,
} from 'react';
import {
  deletePersonaPreference,
  getRoomMasksQueryKey,
  setPersonaPreference,
  setRoomMaskActiveCharacter,
  useRoomMasks,
} from '@/api';
import type { Member, RoomCharacter, RoomMaskCharacterSummary, RoomMaskView } from '@/api/model';
import { ActionTooltip } from '@/components/ui/tooltip';
import { uploadMediaFile, useMediaSource } from '@/features/resources';
import { unwrapApiResponse } from '@/lib/apiClient';
import { cn } from '@/lib/classNames';
import { queryClient } from '@/lib/queryClient';
import {
  dispatchShortcutCommand,
  setActiveWindowInstance,
  useShortcutLayer,
} from '@/lib/shortcuts';
import { useAutoBracketOoc } from '@/lib/useWindowBehaviorSettings';
import { CHAT_SHORTCUT_SCOPE, ensureChatShortcutsRegistered } from '../../model/chatShortcuts';
import {
  exportComposerDoc,
  runsToDoc,
  type ComposerExport,
  type ComposerNode,
} from '../../model/richText';
import {
  extractMaskId,
  readRememberedMaskAvatar,
  readRememberedRoomIdentity,
  roomDraftStore,
  toMaskIdentity,
  useRoomComposeDraft,
} from '../../model/roomDraftStore';
import {
  MESSAGE_DRAG_MIME,
  type EditingDraft,
  type MediaSourceValue,
  type MentionCandidate,
  type MessageAudienceValue,
  type PresentationValue,
  type StagedAttachment,
} from '../../model/types';
import { AnchoredPopover } from './AnchoredPopover';
import {
  CommandAutocomplete,
  formatCommandDisplay,
  useCommandAutocomplete,
} from './CommandAutocomplete';
import { RichField, type RichFieldHandle } from './RichField';

const FACES = ['(´▽`)', '(；′⌒`)', 'Σ(°△°)', '(￣▽￣)', '（＞人＜）', '(｀・ω・´)'];

const SUPPORTED_MEDIA_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'audio/wav',
  'audio/x-wav',
  'audio/ogg',
  'audio/mpeg',
  'audio/mp3',
  'audio/mp4',
  'audio/webm',
]);

const MAX_ATTACHMENTS_PER_MESSAGE = 8;

function normalizeMimeType(mime: string | undefined): string {
  return (mime ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
}

export function isSupportedMediaFile(file: File): boolean {
  const mime = normalizeMimeType(file.type);
  return SUPPORTED_MEDIA_MIME_TYPES.has(mime);
}

const WINDOW_DRAG_MIME = 'application/x-narratable-window-id';

export function hasDraggedFiles(event: DragEvent): boolean {
  const types = event.dataTransfer?.types;
  if (!types) return false;
  const list = Array.from(types);
  if (list.includes(MESSAGE_DRAG_MIME) || list.includes(WINDOW_DRAG_MIME)) return false;
  return list.includes('Files');
}

export interface ComposerHandle {
  uploadFiles: (files: readonly File[]) => void;
}

export interface ComposerSubmitPayload {
  roomId: string;
  draft: ComposerExport;
  attachments: StagedAttachment[];
  presentation: PresentationValue;
  audience: MessageAudienceValue;
  ooc: boolean;
  quoteMessageId?: string;
}

export function sortUsableMasks(masks: readonly RoomMaskView[]): RoomMaskView[] {
  return masks
    .filter((mask) => mask.canUse)
    .sort((a, b) => {
      if (a.kind === 'self' && b.kind !== 'self') return -1;
      if (a.kind !== 'self' && b.kind === 'self') return 1;
      return 0;
    });
}

export function resolveDefaultMask(usableMasks: readonly RoomMaskView[]): RoomMaskView | undefined {
  return usableMasks.find((mask) => mask.kind === 'self') ?? usableMasks[0];
}

export function resolveDefaultRoleMask(
  roleMasks: readonly RoomMaskView[],
): RoomMaskView | undefined {
  return roleMasks[0];
}

export function resolveMaskActiveCharacter(
  mask: RoomMaskView,
  preferredCharacterId?: string,
): RoomMaskCharacterSummary | undefined {
  const characters = mask.characters ?? [];
  if (characters.length === 0) return undefined;
  if (preferredCharacterId) {
    const preferred = characters.find((c) => c.roomCharacterId === preferredCharacterId);
    if (preferred) return preferred;
  }
  if (mask.activeRoomCharacterId) {
    const active = characters.find((c) => c.roomCharacterId === mask.activeRoomCharacterId);
    if (active) return active;
  }
  return characters.find((c) => c.isActive) ?? characters[0];
}

export function formatMaskRuleLabel(ruleId: string): string {
  return ruleId.trim();
}

export function resolveMaskAvatarId(mask: RoomMaskView): string | undefined {
  const avatars = mask.avatars ?? [];
  if (avatars.length === 0) return undefined;
  const remembered = readRememberedMaskAvatar(mask.maskId);
  if (remembered && avatars.some((a) => a.avatarId === remembered)) return remembered;
  if (
    mask.preference?.tempAvatarId &&
    avatars.some((a) => a.avatarId === mask.preference?.tempAvatarId)
  ) {
    return mask.preference.tempAvatarId;
  }
  if (mask.defaultAvatarId && avatars.some((a) => a.avatarId === mask.defaultAvatarId)) {
    return mask.defaultAvatarId;
  }
  return avatars[0]?.avatarId;
}

export function resolveMaskAvatarSource(
  mask: RoomMaskView,
  avatarId?: string,
): MediaSourceValue | undefined {
  const avatars = mask.avatars ?? [];
  if (avatarId) {
    const matched = avatars.find((a) => a.avatarId === avatarId);
    if (matched) return matched.source;
  }
  const fallbackId = resolveMaskAvatarId(mask);
  const fallback = fallbackId ? avatars.find((a) => a.avatarId === fallbackId) : avatars[0];
  return fallback?.source;
}

interface ComposerProps {
  windowId?: string;
  roomId: string;
  currentUserName: string;
  currentUserId: string;
  presentableCharacters?: RoomCharacter[];
  roomMasks?: RoomMaskView[];
  roomMasksLoaded?: boolean;
  roomMembers: Member[];
  mentionCandidates: MentionCandidate[];
  canSend: boolean;
  frozen: boolean;
  isObserver?: boolean;
  spaceArchived?: boolean;
  loading: boolean;
  editing: EditingDraft | null;
  externalDropHandled?: boolean;
  onCancelEdit: () => void;
  onSubmit: (payload: ComposerSubmitPayload) => void;
  onSaveEdit: (roomId: string, draft: ComposerExport, attachments: StagedAttachment[]) => void;
  onOpenMaskManager?: () => void;
  onTypingActivity?: () => void;
  onTypingCleared?: () => void;
  presenceSlot?: ReactNode;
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

export const Composer = forwardRef<ComposerHandle, ComposerProps>(function Composer(
  {
    windowId,
    roomId,
    currentUserName,
    currentUserId,
    roomMasks: roomMasksProp,
    roomMasksLoaded,
    roomMembers,
    mentionCandidates,
    canSend,
    frozen,
    isObserver = false,
    spaceArchived = false,
    loading,
    editing,
    externalDropHandled = false,
    onCancelEdit,
    onSubmit,
    onSaveEdit,
    onOpenMaskManager,
    onTypingActivity,
    onTypingCleared,
    presenceSlot,
  },
  ref,
) {
  const fieldRef = useRef<RichFieldHandle>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const overrideAvatarInputRef = useRef<HTMLInputElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const activePopoverRef = useRef<HTMLDivElement>(null);
  const identityAnchorRef = useRef<HTMLDivElement>(null);
  const overrideAnchorRef = useRef<HTMLDivElement>(null);
  const mentionAnchorRef = useRef<HTMLDivElement>(null);
  const faceAnchorRef = useRef<HTMLDivElement>(null);
  const diceAnchorRef = useRef<HTMLDivElement>(null);
  const audienceAnchorRef = useRef<HTMLDivElement>(null);
  const inputRowRef = useRef<HTMLDivElement>(null);
  const dragDepthRef = useRef(0);
  const [dragOver, setDragOver] = useState(false);

  const roomDraft = useRoomComposeDraft(roomId);
  const autoBracketOoc = useAutoBracketOoc();
  const [suppressBracketOoc, setSuppressBracketOoc] = useState(false);
  const [editBuffer, setEditBuffer] = useState<ActiveEditBuffer | null>(null);
  const [prefStatus, setPrefStatus] = useState<string | null>(null);
  const [savingPref, setSavingPref] = useState(false);
  const [switchingCharacterId, setSwitchingCharacterId] = useState<string | null>(null);
  const [characterSwitchError, setCharacterSwitchError] = useState<string | null>(null);

  const [menu, setMenu] = useState<
    'identity' | 'override' | 'mention' | 'face' | 'dice' | 'audience' | null
  >(null);

  const roomMasksQuery = useRoomMasks(
    roomId,
    {
      query: {
        enabled: roomMasksProp === undefined && Boolean(roomId && canSend),
        staleTime: 10_000,
      },
    },
    queryClient,
  );

  const allRoomMasks = useMemo<RoomMaskView[]>(() => {
    if (roomMasksProp !== undefined) return roomMasksProp;
    return roomMasksQuery.data?.status === 200 ? (roomMasksQuery.data.data ?? []) : [];
  }, [roomMasksProp, roomMasksQuery.data]);

  const usableMasks = useMemo(() => sortUsableMasks(allRoomMasks), [allRoomMasks]);
  const selfMask = useMemo(() => usableMasks.find((m) => m.kind === 'self'), [usableMasks]);
  const roleMasks = useMemo(() => usableMasks.filter((m) => m.kind !== 'self'), [usableMasks]);
  const hasRoleMask = roleMasks.length > 0;
  const masksLoaded = roomMasksLoaded ?? (roomMasksProp !== undefined || !roomMasksQuery.isPending);

  // Close transient popovers on room switch
  useEffect(() => {
    setMenu(null);
    setSuppressBracketOoc(false);
    setPrefStatus(null);
    setSwitchingCharacterId(null);
    setCharacterSwitchError(null);
    dragDepthRef.current = 0;
    setDragOver(false);
  }, [roomId]);

  // Hydrate remembered role mask (or first role mask) once masks are ready
  useEffect(() => {
    if (loading || !masksLoaded || roomDraft.identityExplicitlyChosen) return;
    const remembered = readRememberedRoomIdentity(roomId);
    const rememberedMaskId = remembered ? extractMaskId(remembered) : null;
    if (rememberedMaskId) {
      const rememberedMask = roleMasks.find((m) => m.maskId === rememberedMaskId);
      if (rememberedMask) {
        roomDraftStore.hydrateIdentity(roomId, toMaskIdentity(rememberedMask.maskId), {
          maskAvatarId: resolveMaskAvatarId(rememberedMask),
          nameOverride: rememberedMask.preference?.tempName ?? '',
          overrideAvatarMedia: rememberedMask.preference?.tempMedia,
        });
        return;
      }
    }
    const defaultRoleMask = resolveDefaultRoleMask(roleMasks);
    if (defaultRoleMask) {
      roomDraftStore.hydrateIdentity(roomId, toMaskIdentity(defaultRoleMask.maskId), {
        maskAvatarId: resolveMaskAvatarId(defaultRoleMask),
        nameOverride: defaultRoleMask.preference?.tempName ?? '',
        overrideAvatarMedia: defaultRoleMask.preference?.tempMedia,
      });
    }
  }, [loading, masksLoaded, roleMasks, roomDraft.identityExplicitlyChosen, roomId]);

  // Keep selected role mask identity valid once room masks have synced
  useEffect(() => {
    if (loading || !masksLoaded) return;
    const defaultRoleMask = resolveDefaultRoleMask(roleMasks);
    const maskId = extractMaskId(roomDraft.selectedIdentity);
    if (maskId) {
      if (!roleMasks.some((m) => m.maskId === maskId)) {
        if (defaultRoleMask) {
          roomDraftStore.setIdentity(roomId, toMaskIdentity(defaultRoleMask.maskId), {
            maskAvatarId: resolveMaskAvatarId(defaultRoleMask),
            persist: false,
            nameOverride: defaultRoleMask.preference?.tempName ?? '',
            overrideAvatarMedia: defaultRoleMask.preference?.tempMedia,
          });
        } else {
          roomDraftStore.setIdentity(roomId, 'account', { persist: false });
        }
      }
      return;
    }
    if (defaultRoleMask) {
      roomDraftStore.setIdentity(roomId, toMaskIdentity(defaultRoleMask.maskId), {
        maskAvatarId: resolveMaskAvatarId(defaultRoleMask),
        persist: false,
        nameOverride: defaultRoleMask.preference?.tempName ?? '',
        overrideAvatarMedia: defaultRoleMask.preference?.tempMedia,
      });
    } else if (roomDraft.selectedIdentity !== 'account') {
      roomDraftStore.setIdentity(roomId, 'account', { persist: false });
    }
  }, [loading, masksLoaded, roleMasks, roomDraft.selectedIdentity, roomId]);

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

  // Focus RichField whenever Composer enters edit mode
  useEffect(() => {
    if (!editingMessageId) return;
    fieldRef.current?.focus?.();
  }, [editingMessageId]);

  useEffect(() => {
    if (!menu) return;
    function onPointerDown(event: PointerEvent) {
      const target = event.target as Node | null;
      if (
        target &&
        (barRef.current?.contains(target) || activePopoverRef.current?.contains(target))
      ) {
        return;
      }
      setMenu(null);
    }
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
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

  const readOnly = frozen || isObserver || spaceArchived;
  const disabled = !canSend || readOnly || loading;

  const activeMaskId = extractMaskId(roomDraft.selectedIdentity);
  const activeMask =
    (activeMaskId ? roleMasks.find((m) => m.maskId === activeMaskId) : undefined) ??
    resolveDefaultRoleMask(roleMasks);
  const activeMaskAvatarId = activeMask
    ? activeMaskId === activeMask.maskId &&
      roomDraft.selectedMaskAvatarId &&
      (activeMask.avatars ?? []).some((a) => a.avatarId === roomDraft.selectedMaskAvatarId)
      ? roomDraft.selectedMaskAvatarId
      : resolveMaskAvatarId(activeMask)
    : undefined;
  const activeMaskCharacter = activeMask
    ? resolveMaskActiveCharacter(
        activeMask,
        activeMaskId === activeMask.maskId ? roomDraft.selectedMaskCharacterId : undefined,
      )
    : undefined;

  const selfMaskAvatarId = selfMask ? resolveMaskAvatarId(selfMask) : undefined;
  const selfMemberAvatar = useMemo(
    () => roomMembers.find((member) => member.userId === currentUserId)?.avatarMedia,
    [currentUserId, roomMembers],
  );

  const bracketTriggeredOoc =
    !editing &&
    autoBracketOoc &&
    !activeExported.command &&
    (activeExported.plain.startsWith('(') || activeExported.plain.startsWith('（'));

  useEffect(() => {
    if (!bracketTriggeredOoc && suppressBracketOoc) {
      setSuppressBracketOoc(false);
    }
  }, [bracketTriggeredOoc, suppressBracketOoc]);

  const effectiveOoc =
    !editing && (!hasRoleMask || roomDraft.oocMode || (bracketTriggeredOoc && !suppressBracketOoc));

  const selfDisplayName = selfMask?.name || currentUserName || '本人';
  const selfAvatarSource: MediaSourceValue | undefined =
    (selfMask ? resolveMaskAvatarSource(selfMask, selfMaskAvatarId) : undefined) ??
    selfMemberAvatar;

  const roleDisplayName =
    roomDraft.nameOverride.trim() || (activeMask ? activeMask.name : currentUserName || '账号');
  const roleAvatarSource: MediaSourceValue | undefined =
    roomDraft.overrideAvatarMedia ??
    (activeMask ? resolveMaskAvatarSource(activeMask, activeMaskAvatarId) : undefined);

  const effectiveDisplayName = effectiveOoc ? selfDisplayName : roleDisplayName;
  const effectiveAvatarSource: MediaSourceValue | undefined = effectiveOoc
    ? selfAvatarSource
    : roleAvatarSource;

  const commandAutocomplete = useCommandAutocomplete({
    text: activeExported.rawPlain ?? activeExported.plain,
    enabled: !disabled && !editing,
    onComplete: (nextText) => {
      fieldRef.current?.setText(nextText);
    },
  });

  const pluginCommands = commandAutocomplete.commands;
  const commandHint = useMemo(() => {
    if (pluginCommands.length === 0) return '';
    return pluginCommands
      .slice(0, 3)
      .map((cmd) => formatCommandDisplay(cmd.name))
      .join(' / ');
  }, [pluginCommands]);

  const placeholder = isObserver
    ? '你当前为观战（OB）身份，仅可阅读'
    : spaceArchived
      ? '空间已归档，当前仅供只读浏览'
      : frozen
        ? '该空间插件版本已冻结，当前仅供只读浏览'
        : loading
          ? '正在同步房间…'
          : editing
            ? '编辑发言内容'
            : canSend
              ? commandHint
                ? `输入发言内容，或以 ${commandHint} 触发指令`
                : '输入发言内容'
              : '请先加入房间以参与发言';

  const canSubmitNow =
    !disabled &&
    !uploadingMedia &&
    (Boolean(activeExported.plain) || activeAttachments.length > 0) &&
    (roomDraft.audienceKind !== 'members' ||
      roomDraft.selectedMemberIds.length > 0 ||
      Boolean(editing));

  const resolvedWindowId = windowId ?? roomId;
  ensureChatShortcutsRegistered();

  useShortcutLayer({
    scopeId: CHAT_SHORTCUT_SCOPE.id,
    tier: 'window',
    instanceId: resolvedWindowId,
    handlers: {
      'chat.focusComposer': () => {
        if (disabled) return false;
        fieldRef.current?.focus();
        return true;
      },
      'chat.toggleOoc': () => {
        if (disabled || Boolean(editing) || !hasRoleMask) return false;
        if (effectiveOoc) {
          roomDraftStore.setOocMode(roomId, false);
          if (bracketTriggeredOoc) {
            setSuppressBracketOoc(true);
          }
        } else {
          setSuppressBracketOoc(false);
          roomDraftStore.setOocMode(roomId, true);
        }
        return true;
      },
      'chat.openMaskPicker': () => {
        if (disabled || Boolean(editing)) return false;
        setMenu((current) => (current === 'identity' ? null : 'identity'));
        return true;
      },
      'chat.toggleAudience': () => {
        if (disabled || Boolean(editing)) return false;
        setMenu((current) => (current === 'audience' ? null : 'audience'));
        return true;
      },
    },
  });

  function handleDocumentChange(
    targetSessionKey: string,
    doc: ComposerNode,
    exported: ComposerExport,
  ) {
    if (targetSessionKey.endsWith(':compose')) {
      const targetRoomId = targetSessionKey.slice(0, -':compose'.length);
      if (targetRoomId) {
        roomDraftStore.setDocument(targetRoomId, doc, exported);
        if (!disabled) {
          if (exported.plain.length > 0) {
            onTypingActivity?.();
          } else {
            onTypingCleared?.();
          }
        }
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

  function buildPresentation(forRoomId: string, ooc: boolean): PresentationValue {
    if (ooc) {
      if (selfMask) {
        return {
          kind: 'mask',
          maskId: selfMask.maskId,
          ...(selfMaskAvatarId ? { avatarId: selfMaskAvatarId } : {}),
        };
      }
      return { kind: 'account' };
    }

    const snap = roomDraftStore.getDraft(forRoomId);
    const trimmedOverride = snap.nameOverride.trim();
    const maskId = extractMaskId(snap.selectedIdentity);
    const mask =
      (maskId ? roleMasks.find((m) => m.maskId === maskId) : undefined) ??
      resolveDefaultRoleMask(roleMasks);

    if (mask) {
      const avatarId =
        maskId === mask.maskId &&
        snap.selectedMaskAvatarId &&
        (mask.avatars ?? []).some((a) => a.avatarId === snap.selectedMaskAvatarId)
          ? snap.selectedMaskAvatarId
          : resolveMaskAvatarId(mask);
      const activeCard = resolveMaskActiveCharacter(
        mask,
        maskId === mask.maskId ? snap.selectedMaskCharacterId : undefined,
      );
      return {
        kind: 'mask',
        maskId: mask.maskId,
        ...(avatarId ? { avatarId } : {}),
        ...(activeCard ? { roomCharacterId: activeCard.roomCharacterId } : {}),
        ...(trimmedOverride ? { nameOverride: trimmedOverride } : {}),
        ...(snap.overrideAvatarMedia ? { avatarMedia: snap.overrideAvatarMedia } : {}),
      };
    }

    return {
      kind: 'account',
      ...(trimmedOverride ? { nameOverride: trimmedOverride } : {}),
      ...(snap.overrideAvatarMedia ? { avatarMedia: snap.overrideAvatarMedia } : {}),
    };
  }

  function buildAudience(forRoomId: string): MessageAudienceValue {
    const snap = roomDraftStore.getDraft(forRoomId);
    if (snap.audienceKind === 'kp') return { kind: 'kp' };
    if (snap.audienceKind === 'secret') {
      return { kind: 'members', memberIds: currentUserId ? [currentUserId] : [] };
    }
    if (snap.audienceKind === 'members') {
      const ids = Array.from(new Set([currentUserId, ...snap.selectedMemberIds])).filter(Boolean);
      return { kind: 'members', memberIds: ids };
    }
    return { kind: 'room' };
  }

  function selectMaskIdentity(mask: RoomMaskView, explicitAvatarId?: string, closeMenu = false) {
    const nextAvatarId = explicitAvatarId ?? resolveMaskAvatarId(mask);
    const switchingMask = activeMask?.maskId !== mask.maskId;
    roomDraftStore.setIdentity(roomId, toMaskIdentity(mask.maskId), {
      maskAvatarId: nextAvatarId,
      ...(switchingMask
        ? {
            maskCharacterId: undefined,
            nameOverride: mask.preference?.tempName ?? '',
            overrideAvatarMedia: mask.preference?.tempMedia,
          }
        : {}),
    });
    if (roomDraftStore.getDraft(roomId).oocMode) {
      roomDraftStore.setOocMode(roomId, false);
    }
    if (bracketTriggeredOoc) {
      setSuppressBracketOoc(true);
    }
    setPrefStatus(null);
    setCharacterSwitchError(null);
    if (closeMenu) {
      setMenu(null);
    }
  }

  async function handleSelectMaskCharacter(
    mask: RoomMaskView,
    character: RoomMaskCharacterSummary,
  ) {
    if (switchingCharacterId) return;
    const isCurrentMask = activeMaskId === mask.maskId;
    const previousCharacterId = resolveMaskActiveCharacter(
      mask,
      isCurrentMask ? roomDraft.selectedMaskCharacterId : undefined,
    )?.roomCharacterId;

    if (!isCurrentMask) {
      roomDraftStore.setIdentity(roomId, toMaskIdentity(mask.maskId), {
        maskAvatarId: resolveMaskAvatarId(mask),
        maskCharacterId: character.roomCharacterId,
      });
    } else {
      roomDraftStore.setMaskCharacterId(roomId, mask.maskId, character.roomCharacterId);
    }
    if (roomDraftStore.getDraft(roomId).oocMode) {
      roomDraftStore.setOocMode(roomId, false);
    }

    if (previousCharacterId === character.roomCharacterId) {
      setCharacterSwitchError(null);
      return;
    }

    setSwitchingCharacterId(character.roomCharacterId);
    setCharacterSwitchError(null);
    try {
      unwrapApiResponse(
        await setRoomMaskActiveCharacter(roomId, mask.maskId, {
          roomCharacterId: character.roomCharacterId,
        }),
      );
      await queryClient.invalidateQueries({ queryKey: getRoomMasksQueryKey(roomId) });
    } catch (err) {
      roomDraftStore.setMaskCharacterId(roomId, mask.maskId, previousCharacterId);
      setCharacterSwitchError(err instanceof Error ? err.message : '切换激活角色卡失败');
    } finally {
      setSwitchingCharacterId(null);
    }
  }

  async function handleSaveMaskPreference() {
    if (!activeMask || savingPref) return;
    setSavingPref(true);
    setPrefStatus(null);
    try {
      const trimmedName = roomDraft.nameOverride.trim();
      unwrapApiResponse(
        await setPersonaPreference(roomId, activeMask.maskId, {
          ...(trimmedName ? { tempName: trimmedName } : {}),
          ...(activeMaskAvatarId ? { tempAvatarId: activeMaskAvatarId } : {}),
          ...(roomDraft.overrideAvatarMedia ? { tempMedia: roomDraft.overrideAvatarMedia } : {}),
        }),
      );
      await queryClient.invalidateQueries({ queryKey: getRoomMasksQueryKey(roomId) });
      setPrefStatus('已保存为本房面具偏好');
    } catch (err) {
      setPrefStatus(err instanceof Error ? err.message : '保存偏好失败');
    } finally {
      setSavingPref(false);
    }
  }

  async function handleClearMaskPreference() {
    if (!activeMask || savingPref) return;
    setSavingPref(true);
    setPrefStatus(null);
    try {
      unwrapApiResponse(await deletePersonaPreference(roomId, activeMask.maskId));
      roomDraftStore.setNameOverride(roomId, '');
      roomDraftStore.setOverrideAvatarMedia(roomId, undefined);
      await queryClient.invalidateQueries({ queryKey: getRoomMasksQueryKey(roomId) });
      setPrefStatus('已清除本房面具偏好');
    } catch (err) {
      setPrefStatus(err instanceof Error ? err.message : '清除偏好失败');
    } finally {
      setSavingPref(false);
    }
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

    const nextBracketOoc =
      autoBracketOoc &&
      !next.command &&
      (next.plain.startsWith('(') || next.plain.startsWith('（'));
    const submitOoc = !hasRoleMask || snap.oocMode || (nextBracketOoc && !suppressBracketOoc);

    onSubmit({
      roomId,
      draft: next,
      attachments: snap.attachments,
      presentation: buildPresentation(roomId, submitOoc),
      audience: buildAudience(roomId),
      ooc: submitOoc,
      ...(snap.reply ? { quoteMessageId: snap.reply.messageId } : {}),
    });
    roomDraftStore.clearSubmittedCompose(roomId);
    setSuppressBracketOoc(false);
  }

  async function uploadFiles(rawFiles: readonly File[]) {
    if (disabled || rawFiles.length === 0) return;

    // Bind upload strictly to the room (and edit session, if active) where upload was initiated!
    const originRoomId = roomId;
    const originEditMessageId = editing?.messageId ?? null;

    const validFiles = rawFiles.filter((file) => isSupportedMediaFile(file));
    const skippedUnsupported = validFiles.length < rawFiles.length;

    if (validFiles.length === 0) {
      const errorMsg = '仅支持上传 PNG/JPEG/GIF/WebP 图片或常见音频文件';
      if (originEditMessageId) {
        setEditBuffer((prev) =>
          prev && prev.roomId === originRoomId && prev.messageId === originEditMessageId
            ? { ...prev, uploadError: errorMsg }
            : prev,
        );
      } else {
        roomDraftStore.setUploadError(originRoomId, errorMsg);
      }
      return;
    }

    if (originEditMessageId) {
      const remaining = Math.max(0, MAX_ATTACHMENTS_PER_MESSAGE - activeAttachments.length);
      if (remaining === 0) {
        setEditBuffer((prev) =>
          prev && prev.roomId === originRoomId && prev.messageId === originEditMessageId
            ? { ...prev, uploadError: `单条消息最多附加 ${MAX_ATTACHMENTS_PER_MESSAGE} 个媒体块` }
            : prev,
        );
        return;
      }

      const filesToUpload = validFiles.slice(0, remaining);
      const truncated = validFiles.length > remaining;

      setEditBuffer((prev) =>
        prev && prev.roomId === originRoomId && prev.messageId === originEditMessageId
          ? {
              ...prev,
              uploadingCount: prev.uploadingCount + filesToUpload.length,
              uploadError: null,
            }
          : prev,
      );

      let hadFailure = false;
      await Promise.all(
        filesToUpload.map(async (file) => {
          try {
            const asset = await uploadMediaFile(file);
            const isAudio = asset.mimeType.startsWith('audio/');
            const fallbackLabel = isAudio ? '音频文件' : '粘贴图片.png';
            const attachment: StagedAttachment = {
              id: crypto.randomUUID(),
              kind: isAudio ? 'audio' : 'image',
              source: { kind: 'asset', assetId: asset.assetId },
              label: (file.name || fallbackLabel).slice(0, 80),
            };
            setEditBuffer((prev) => {
              if (!prev || prev.roomId !== originRoomId || prev.messageId !== originEditMessageId) {
                return prev;
              }
              const nextCount = Math.max(0, prev.uploadingCount - 1);
              if (prev.attachments.length >= MAX_ATTACHMENTS_PER_MESSAGE) {
                return {
                  ...prev,
                  uploadingCount: nextCount,
                  uploadError: `单条消息最多附加 ${MAX_ATTACHMENTS_PER_MESSAGE} 个媒体块`,
                };
              }
              return {
                ...prev,
                uploadingCount: nextCount,
                attachments: [...prev.attachments, attachment],
              };
            });
          } catch (err) {
            hadFailure = true;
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
        }),
      );

      if (!hadFailure && (truncated || skippedUnsupported)) {
        const note = truncated
          ? `单条消息最多附加 ${MAX_ATTACHMENTS_PER_MESSAGE} 个媒体块，超出部分已忽略`
          : '已忽略不支持的文件类型，仅上传图片和音频';
        setEditBuffer((prev) =>
          prev && prev.roomId === originRoomId && prev.messageId === originEditMessageId
            ? { ...prev, uploadError: note }
            : prev,
        );
      }
      return;
    }

    const originSnap = roomDraftStore.getDraft(originRoomId);
    const remaining = Math.max(0, MAX_ATTACHMENTS_PER_MESSAGE - originSnap.attachments.length);
    if (remaining === 0) {
      roomDraftStore.setUploadError(
        originRoomId,
        `单条消息最多附加 ${MAX_ATTACHMENTS_PER_MESSAGE} 个媒体块`,
      );
      return;
    }

    const filesToUpload = validFiles.slice(0, remaining);
    const truncated = validFiles.length > remaining;
    const uploadBatch = filesToUpload.map((file) => ({
      file,
      epoch: roomDraftStore.beginUpload(originRoomId),
    }));

    let hadFailure = false;
    await Promise.all(
      uploadBatch.map(async ({ file, epoch }) => {
        try {
          const asset = await uploadMediaFile(file);
          const isAudio = asset.mimeType.startsWith('audio/');
          const fallbackLabel = isAudio ? '音频文件' : '粘贴图片.png';
          roomDraftStore.completeAttachmentUpload(originRoomId, epoch, {
            id: crypto.randomUUID(),
            kind: isAudio ? 'audio' : 'image',
            source: { kind: 'asset', assetId: asset.assetId },
            label: (file.name || fallbackLabel).slice(0, 80),
          });
        } catch (err) {
          hadFailure = true;
          roomDraftStore.failUpload(
            originRoomId,
            epoch,
            err instanceof Error ? err.message : '媒体上传失败',
          );
        }
      }),
    );

    if (
      !hadFailure &&
      (truncated || skippedUnsupported) &&
      uploadBatch[0] &&
      roomDraftStore.getEpoch() === uploadBatch[0].epoch
    ) {
      roomDraftStore.setUploadError(
        originRoomId,
        truncated
          ? `单条消息最多附加 ${MAX_ATTACHMENTS_PER_MESSAGE} 个媒体块，超出部分已忽略`
          : '已忽略不支持的文件类型，仅上传图片和音频',
      );
    }
  }

  const uploadFilesRef = useRef(uploadFiles);
  uploadFilesRef.current = uploadFiles;

  useImperativeHandle(
    ref,
    () => ({
      uploadFiles: (files: readonly File[]) => {
        void uploadFilesRef.current(files);
      },
    }),
    [],
  );

  function handleFileSelect(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (files.length === 0) return;
    void uploadFiles(files);
  }

  function handleContainerPaste(event: ClipboardEvent<HTMLDivElement>) {
    if (event.defaultPrevented || disabled) return;
    const files: File[] = [];
    if (event.clipboardData?.items?.length) {
      for (const item of Array.from(event.clipboardData.items)) {
        if (item.kind !== 'file' || !item.type.startsWith('image/')) continue;
        const file = item.getAsFile();
        if (file) files.push(file);
      }
    }
    if (files.length === 0 && event.clipboardData?.files?.length) {
      for (const file of Array.from(event.clipboardData.files)) {
        if (file.type.startsWith('image/')) files.push(file);
      }
    }
    if (files.length === 0) return;
    event.preventDefault();
    void uploadFiles(files);
  }

  function handleDragEnter(event: DragEvent<HTMLDivElement>) {
    if (externalDropHandled || disabled || !hasDraggedFiles(event)) return;
    event.preventDefault();
    dragDepthRef.current += 1;
    setDragOver(true);
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    if (externalDropHandled || disabled || !hasDraggedFiles(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  }

  function handleDragLeave(event: DragEvent<HTMLDivElement>) {
    if (externalDropHandled || disabled || !hasDraggedFiles(event)) return;
    event.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setDragOver(false);
    }
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    if (externalDropHandled || disabled || !hasDraggedFiles(event)) return;
    event.preventDefault();
    dragDepthRef.current = 0;
    setDragOver(false);
    const files = Array.from(event.dataTransfer?.files ?? []);
    if (files.length > 0) {
      void uploadFiles(files);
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
      ? '公开'
      : roomDraft.audienceKind === 'secret'
        ? '暗骰（本人 + KP）'
        : roomDraft.audienceKind === 'kp'
          ? '盲骰（仅 KP）'
          : `私语（${roomDraft.selectedMemberIds.length}）`;

  return (
    <div
      onPointerDownCapture={() => setActiveWindowInstance(resolvedWindowId)}
      onFocusCapture={() => setActiveWindowInstance(resolvedWindowId)}
      onPaste={handleContainerPaste}
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={cn(
        'shrink-0 border-t bg-surface px-3 pt-2 pb-3 transition-colors sm:px-4',
        dragOver ? 'border-accent bg-surface-muted/35' : 'border-border-subtle',
      )}
    >
      <div ref={barRef} className="@container mx-auto flex w-full max-w-3xl flex-col gap-2">
        {dragOver ? (
          <div className="rounded-control border border-dashed border-accent bg-accent/10 px-3 py-1.5 text-center text-xs font-medium text-accent">
            松开鼠标即可上传图片或音频文件
          </div>
        ) : null}

        {editing ? (
          <div className="flex items-center justify-between gap-3 rounded-r-control border-l-2 border-accent bg-accent/10 px-3 py-1.5">
            <p className="text-xs font-medium text-accent">正在编辑消息</p>
            <button
              type="button"
              className="shrink-0 cursor-pointer rounded-control px-2 py-0.5 text-xs font-medium text-text-muted transition-colors hover:bg-surface hover:text-text"
              onClick={onCancelEdit}
            >
              取消编辑
            </button>
          </div>
        ) : null}

        {roomDraft.reply && !editing ? (
          <div className="flex items-start justify-between gap-3 rounded-r-control border-l-2 border-accent/70 bg-surface-muted/45 px-3 py-1.5">
            <p className="min-w-0 truncate text-xs text-text-muted">
              <span className="font-semibold text-text">回复 {roomDraft.reply.senderName}：</span>
              <span>{roomDraft.reply.previewText}</span>
            </p>
            <button
              type="button"
              className="shrink-0 cursor-pointer rounded-control px-1.5 py-0.5 text-xs font-medium text-text-muted transition-colors hover:bg-surface hover:text-text"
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
                className="inline-flex items-center gap-1.5 rounded-control bg-surface-muted/70 px-2 py-0.5 text-xs text-text"
              >
                <span className="font-medium text-accent">
                  {att.kind === 'audio' ? '[音频]' : '[图片]'}
                </span>
                <span className="max-w-40 truncate">{att.label}</span>
                <button
                  type="button"
                  aria-label={`移除附件 ${att.label}`}
                  className="cursor-pointer rounded-sm p-0.5 text-text-muted transition-colors hover:bg-surface hover:text-danger"
                  onClick={() => handleRemoveAttachment(att.id)}
                >
                  <X className="icon-stroke size-3.5" />
                </button>
              </span>
            ))}
          </div>
        ) : null}

        {uploadError ? <p className="px-1 text-xs text-danger">{uploadError}</p> : null}

        {/* Flat Bottom-Docked Composer Layout */}
        <div className="flex flex-col">
          {/* Top Lightweight Toolbar: Fixed single-line presence + compact actions to prevent vertical CLS */}
          <div className="flex flex-col gap-1 pb-2 @md:flex-row @md:items-center @md:justify-between @md:gap-2">
            {presenceSlot ? (
              <div className="flex h-7 min-w-0 flex-1 items-center">{presenceSlot}</div>
            ) : null}

            <div className="flex h-7 shrink-0 items-center justify-end gap-1 @md:ml-auto">
              {/* Temporary Name/Avatar Override */}
              <div ref={overrideAnchorRef} className="relative">
                <IconButton
                  label="临时覆写名字与头像"
                  tooltip="临时覆写"
                  pressed={
                    menu === 'override' ||
                    Boolean(roomDraft.nameOverride.trim() || roomDraft.overrideAvatarMedia)
                  }
                  disabled={disabled || Boolean(editing)}
                  onClick={() => setMenu((current) => (current === 'override' ? null : 'override'))}
                >
                  <UserPen className="icon-stroke size-4" />
                </IconButton>
                <input
                  ref={overrideAvatarInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/gif,image/webp"
                  className="hidden"
                  onChange={(e) => void handleOverrideAvatarUpload(e)}
                />
                {menu === 'override' ? (
                  <AnchoredPopover
                    anchorRef={overrideAnchorRef}
                    popoverRef={activePopoverRef}
                    align="right"
                    onEscape={() => setMenu(null)}
                    className="flex w-64 max-w-[calc(100vw-1rem)] flex-col gap-2.5 p-3"
                  >
                    <p className="text-xs font-semibold text-text">单次/临时外显覆写</p>
                    <input
                      type="text"
                      aria-label="临时发言名称"
                      maxLength={80}
                      value={roomDraft.nameOverride}
                      onChange={(e) => roomDraftStore.setNameOverride(roomId, e.target.value)}
                      placeholder="留空则使用当前面具原名"
                      className="rounded-control border border-border bg-app-bg px-2.5 py-1.5 text-xs text-text outline-none transition-colors focus:border-accent"
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => overrideAvatarInputRef.current?.click()}
                        className="cursor-pointer rounded-control border border-border-subtle bg-surface-muted/60 px-2.5 py-1 text-xs font-medium text-text transition-colors hover:border-border hover:bg-surface-muted"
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
                          className="cursor-pointer rounded-control px-2 py-1 text-xs font-medium text-text-muted transition-colors hover:bg-surface-muted hover:text-danger"
                        >
                          重置覆写
                        </button>
                      ) : null}
                    </div>
                    {activeMask ? (
                      <div className="flex flex-col gap-1.5 border-t border-border-subtle pt-2">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={savingPref}
                            onClick={() => void handleSaveMaskPreference()}
                            className="flex-1 cursor-pointer rounded-control bg-accent px-2.5 py-1 text-xs font-medium text-accent-text transition hover:brightness-105 disabled:opacity-50"
                          >
                            {savingPref ? '保存中…' : '保存为房间偏好'}
                          </button>
                          <button
                            type="button"
                            disabled={savingPref}
                            onClick={() => void handleClearMaskPreference()}
                            className="cursor-pointer rounded-control border border-border-subtle px-2 py-1 text-xs font-medium text-text-muted transition-colors hover:bg-surface-muted hover:text-danger disabled:opacity-50"
                          >
                            清除偏好
                          </button>
                        </div>
                        {prefStatus ? (
                          <p className="text-2xs text-text-muted">{prefStatus}</p>
                        ) : null}
                      </div>
                    ) : null}
                  </AnchoredPopover>
                ) : null}
              </div>

              {/* @Mention Picker */}
              <div ref={mentionAnchorRef} className="relative">
                <IconButton
                  label="提及成员或角色"
                  tooltip="提及对象"
                  pressed={menu === 'mention'}
                  disabled={disabled}
                  onClick={() => setMenu((current) => (current === 'mention' ? null : 'mention'))}
                >
                  <AtSign className="icon-stroke size-4" />
                </IconButton>
                {menu === 'mention' ? (
                  <AnchoredPopover
                    anchorRef={mentionAnchorRef}
                    popoverRef={activePopoverRef}
                    align="right"
                    role="listbox"
                    ariaLabel="提及对象列表"
                    onEscape={() => setMenu(null)}
                    className="scroll-thin flex max-h-72 w-64 max-w-[calc(100vw-1rem)] flex-col gap-1 overflow-y-auto p-2"
                  >
                    {mentionCandidates.length === 0 ? (
                      <p className="px-3 py-2 text-xs text-text-muted">暂无可提及对象</p>
                    ) : (
                      (() => {
                        const roleCandidates = mentionCandidates.filter(
                          (item) =>
                            item.targetKind === 'roleMask' || item.targetKind === 'roomCharacter',
                        );
                        const selfCandidates = mentionCandidates.filter(
                          (item) => item.targetKind === 'selfMask' || item.targetKind === 'account',
                        );
                        return (
                          <>
                            {roleCandidates.length > 0 ? (
                              <div className="flex flex-col gap-0.5">
                                <p className="flex items-center gap-1.5 px-2 pt-0.5 pb-1 text-2xs font-semibold text-accent">
                                  <VenetianMask
                                    aria-hidden="true"
                                    className="icon-stroke size-3 shrink-0"
                                  />
                                  <span>角色面具（场内 / 代骰）</span>
                                </p>
                                {roleCandidates.map((item) => (
                                  <button
                                    key={`${item.targetKind}:${item.id}`}
                                    type="button"
                                    role="option"
                                    aria-selected={false}
                                    onClick={() => {
                                      fieldRef.current?.insertMention(
                                        item.id,
                                        item.label,
                                        item.targetKind,
                                      );
                                      setMenu(null);
                                    }}
                                    className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-control px-2 py-1.5 text-left text-xs font-medium text-text outline-none transition-colors hover:bg-accent/10 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
                                  >
                                    <span className="flex min-w-0 items-center gap-1.5">
                                      <IdentityAvatar
                                        source={item.avatarSource}
                                        name={item.label}
                                      />
                                      <span className="truncate text-accent">@{item.label}</span>
                                    </span>
                                    {item.subtitle ? (
                                      <span className="max-w-24 shrink-0 truncate rounded-sm bg-accent/10 px-1.5 py-0.5 text-2xs text-accent">
                                        {item.subtitle}
                                      </span>
                                    ) : null}
                                  </button>
                                ))}
                              </div>
                            ) : null}

                            {roleCandidates.length > 0 && selfCandidates.length > 0 ? (
                              <div className="my-0.5 border-t border-border-subtle" />
                            ) : null}

                            {selfCandidates.length > 0 ? (
                              <div className="flex flex-col gap-0.5">
                                <p className="flex items-center gap-1.5 px-2 pt-0.5 pb-1 text-2xs font-semibold text-info">
                                  <User
                                    aria-hidden="true"
                                    className="icon-stroke size-3 shrink-0"
                                  />
                                  <span>成员本人（场外提醒）</span>
                                </p>
                                {selfCandidates.map((item) => (
                                  <button
                                    key={`${item.targetKind}:${item.id}`}
                                    type="button"
                                    role="option"
                                    aria-selected={false}
                                    onClick={() => {
                                      fieldRef.current?.insertMention(
                                        item.id,
                                        item.label,
                                        item.targetKind,
                                      );
                                      setMenu(null);
                                    }}
                                    className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-control px-2 py-1.5 text-left text-xs font-medium text-text outline-none transition-colors hover:bg-info/10 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
                                  >
                                    <span className="flex min-w-0 items-center gap-1.5">
                                      <IdentityAvatar
                                        source={item.avatarSource}
                                        name={item.label}
                                      />
                                      <span className="truncate text-info">@{item.label}</span>
                                    </span>
                                    {item.subtitle ? (
                                      <span className="shrink-0 rounded-sm bg-info/10 px-1.5 py-0.5 text-2xs text-info">
                                        {item.subtitle}
                                      </span>
                                    ) : null}
                                  </button>
                                ))}
                              </div>
                            ) : null}
                          </>
                        );
                      })()
                    )}
                  </AnchoredPopover>
                ) : null}
              </div>

              {/* Media Upload */}
              <IconButton
                label="上传图片或音频"
                tooltip="上传媒体"
                pressed={uploadingMedia}
                disabled={disabled || uploadingMedia}
                onClick={() => fileInputRef.current?.click()}
              >
                <ImagePlus className="icon-stroke size-4" />
              </IconButton>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept="image/png,image/jpeg,image/gif,image/webp,audio/wav,audio/ogg,audio/mpeg,audio/mp4,audio/webm"
                className="hidden"
                onChange={(e) => handleFileSelect(e)}
              />

              {/* Faces */}
              <div ref={faceAnchorRef} className="relative">
                <IconButton
                  label="颜文字"
                  pressed={menu === 'face'}
                  disabled={disabled}
                  onClick={() => setMenu((current) => (current === 'face' ? null : 'face'))}
                >
                  <Smile className="icon-stroke size-4" />
                </IconButton>
                {menu === 'face' ? (
                  <AnchoredPopover
                    anchorRef={faceAnchorRef}
                    popoverRef={activePopoverRef}
                    align="right"
                    onEscape={() => setMenu(null)}
                    className="grid w-56 max-w-[calc(100vw-1rem)] grid-cols-2 gap-1 p-2"
                  >
                    {FACES.map((face) => (
                      <button
                        key={face}
                        type="button"
                        className="cursor-pointer rounded-control px-2 py-1.5 text-xs font-medium text-text transition-colors hover:bg-surface-muted"
                        onClick={() => {
                          fieldRef.current?.insertText(face);
                          setMenu(null);
                        }}
                      >
                        {face}
                      </button>
                    ))}
                  </AnchoredPopover>
                ) : null}
              </div>

              {/* Dynamic Plugin Quick Commands */}
              <div ref={diceAnchorRef} className="relative">
                <IconButton
                  label="快捷指令"
                  pressed={menu === 'dice'}
                  disabled={disabled || Boolean(editing)}
                  onClick={() => setMenu((current) => (current === 'dice' ? null : 'dice'))}
                >
                  <Dice5 className="icon-stroke size-4" />
                </IconButton>
                {menu === 'dice' ? (
                  <AnchoredPopover
                    anchorRef={diceAnchorRef}
                    popoverRef={activePopoverRef}
                    align="right"
                    onEscape={() => setMenu(null)}
                    className="flex w-60 max-w-[calc(100vw-1rem)] flex-col gap-0.5 p-1.5"
                  >
                    {pluginCommands.length > 0 ? (
                      <div className="scroll-thin flex max-h-56 flex-col gap-0.5 overflow-y-auto">
                        {pluginCommands.map((cmd) => {
                          const display = formatCommandDisplay(cmd.name);
                          return (
                            <button
                              key={cmd.name}
                              type="button"
                              className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-control px-2.5 py-1.5 text-left text-xs font-medium text-text outline-none transition-colors hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
                              onClick={() => {
                                fieldRef.current?.insertText(`${display} `);
                                setMenu(null);
                              }}
                            >
                              <span className="shrink-0 font-mono text-accent">{display}</span>
                              {cmd.summary ? (
                                <span className="truncate text-2xs font-normal text-text-muted">
                                  {cmd.summary}
                                </span>
                              ) : null}
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="px-2.5 py-2 text-xs text-text-muted">当前暂无可用快捷指令</p>
                    )}
                    <p className="mt-1 border-t border-border-subtle px-2.5 pt-1.5 pb-1 text-2xs/relaxed text-text-muted">
                      暗骰或盲骰请切换右侧受众范围
                    </p>
                  </AnchoredPopover>
                ) : null}
              </div>

              {/* 4-tier Audience Veil Trigger */}
              {!editing ? (
                <div ref={audienceAnchorRef} className="relative ml-0.5">
                  <button
                    type="button"
                    aria-label="切换可见受众"
                    aria-expanded={menu === 'audience'}
                    disabled={disabled}
                    onClick={() =>
                      dispatchShortcutCommand('chat.toggleAudience', {
                        instanceId: resolvedWindowId,
                      })
                    }
                    className={cn(
                      'inline-flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-control px-2 py-1 text-xs font-medium transition-colors disabled:opacity-50',
                      roomDraft.audienceKind === 'room'
                        ? 'text-text-muted hover:bg-surface-muted hover:text-text'
                        : 'bg-warning/15 text-warning hover:bg-warning/20',
                    )}
                  >
                    <Eye className="icon-stroke size-3.5 shrink-0" />
                    <span>{audienceButtonText}</span>
                  </button>

                  {menu === 'audience' ? (
                    <AnchoredPopover
                      anchorRef={audienceAnchorRef}
                      popoverRef={activePopoverRef}
                      align="right"
                      ariaLabel="切换可见受众"
                      onEscape={() => setMenu(null)}
                      className="flex h-80 w-64 max-w-[calc(100vw-1rem)] flex-col overflow-hidden p-2"
                    >
                      <div className="flex shrink-0 flex-col gap-0.5">
                        <button
                          type="button"
                          onClick={() => {
                            roomDraftStore.setAudienceKind(roomId, 'room');
                            setMenu(null);
                          }}
                          className={cn(
                            'flex cursor-pointer flex-col rounded-control px-2.5 py-1.5 text-left outline-none transition-colors hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent',
                            roomDraft.audienceKind === 'room'
                              ? 'bg-accent/15 text-accent'
                              : 'text-text',
                          )}
                        >
                          <span className="text-xs font-medium">公开（全房间）</span>
                          <span className="text-2xs text-text-muted">房间内所有成员与观战可见</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            roomDraftStore.setAudienceKind(roomId, 'secret');
                            setMenu(null);
                          }}
                          className={cn(
                            'flex cursor-pointer flex-col rounded-control px-2.5 py-1.5 text-left outline-none transition-colors hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent',
                            roomDraft.audienceKind === 'secret'
                              ? 'bg-accent/15 text-accent'
                              : 'text-text',
                          )}
                        >
                          <span className="text-xs font-medium">暗骰（本人 + KP）</span>
                          <span className="text-2xs text-text-muted">仅你本人与守密人可见</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            roomDraftStore.setAudienceKind(roomId, 'kp');
                            setMenu(null);
                          }}
                          className={cn(
                            'flex cursor-pointer flex-col rounded-control px-2.5 py-1.5 text-left outline-none transition-colors hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent',
                            roomDraft.audienceKind === 'kp'
                              ? 'bg-accent/15 text-accent'
                              : 'text-text',
                          )}
                        >
                          <span className="text-xs font-medium">盲骰（仅 KP）</span>
                          <span className="text-2xs text-text-muted">
                            仅守密人可见，发送者不可见结果
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => roomDraftStore.setAudienceKind(roomId, 'members')}
                          className={cn(
                            'flex cursor-pointer flex-col rounded-control px-2.5 py-1.5 text-left outline-none transition-colors hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent',
                            roomDraft.audienceKind === 'members'
                              ? 'bg-accent/15 text-accent'
                              : 'text-text',
                          )}
                        >
                          <span className="text-xs font-medium">私语（指定成员）</span>
                          <span className="text-2xs text-text-muted">
                            本人、KP 与下方勾选成员可见
                          </span>
                        </button>
                      </div>
                      <div className="scroll-thin mt-1.5 flex min-h-0 flex-1 flex-col overflow-y-auto border-t border-border-subtle pt-1.5">
                        {roomDraft.audienceKind === 'members' ? (
                          <>
                            {roomMembers
                              .filter((m) => m.userId !== currentUserId)
                              .map((member) => {
                                const checked = roomDraft.selectedMemberIds.includes(member.userId);
                                return (
                                  <label
                                    key={member.userId}
                                    className="flex cursor-pointer items-center gap-2 rounded-control px-2 py-1 text-xs text-text hover:bg-surface-muted"
                                  >
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={() =>
                                        roomDraftStore.toggleAudienceMember(roomId, member.userId)
                                      }
                                      className="accent-accent"
                                    />
                                    <span className="truncate">{member.name}</span>
                                  </label>
                                );
                              })}
                            {roomMembers.filter((m) => m.userId !== currentUserId).length === 0 ? (
                              <p className="px-2 py-1 text-2xs text-text-muted">
                                暂无其他已加入成员
                              </p>
                            ) : null}
                          </>
                        ) : (
                          <div className="flex flex-1 items-center px-2 py-1 text-2xs/relaxed text-text-muted">
                            {roomDraft.audienceKind === 'room'
                              ? '当前为公开可见，所有房间成员与观战者都能看到消息与判定。'
                              : roomDraft.audienceKind === 'secret'
                                ? '当前为暗骰帷幕，仅你本人与守密人可见消息与判定。'
                                : '当前为盲骰帷幕，仅守密人可见，你本人不会看到结果。'}
                          </div>
                        )}
                      </div>
                    </AnchoredPopover>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>

          {/* Main Input Row: Left = Identity Switcher / Center = Single-Layer Input / Right = Send */}
          <div ref={inputRowRef} className="relative flex items-end gap-2">
            <CommandAutocomplete controller={commandAutocomplete} anchorRef={inputRowRef} />

            {/* Avatar Identity Switcher */}
            <div
              ref={identityAnchorRef}
              className="relative flex h-10 shrink-0 items-center gap-1.5"
            >
              <ActionTooltip
                content={
                  !effectiveOoc && activeMaskCharacter
                    ? `${effectiveDisplayName} · ${activeMaskCharacter.name}`
                    : effectiveDisplayName
                }
              >
                <button
                  type="button"
                  aria-label="切换发言身份"
                  aria-expanded={menu === 'identity'}
                  data-speaker-name={effectiveDisplayName}
                  disabled={disabled || Boolean(editing)}
                  onClick={() =>
                    dispatchShortcutCommand('chat.openMaskPicker', {
                      instanceId: resolvedWindowId,
                    })
                  }
                  className={cn(
                    'group relative flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full border bg-surface transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50',
                    menu === 'identity' ? 'border-accent ring-2 ring-accent/25' : 'border-border',
                  )}
                >
                  <ComposerAvatarBadge source={effectiveAvatarSource} name={effectiveDisplayName} />
                  {!effectiveOoc && activeMask && activeMaskCharacter ? (
                    <span
                      aria-hidden="true"
                      className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-accent ring-2 ring-surface @md:hidden"
                    />
                  ) : null}
                  <span
                    aria-hidden="true"
                    className="absolute -right-0.5 -bottom-0.5 grid size-3.5 place-items-center rounded-full border border-surface bg-surface-muted text-text-muted transition-colors group-hover:bg-accent group-hover:text-accent-text"
                  >
                    <ChevronDown className="icon-stroke size-2.5" />
                  </span>
                </button>
              </ActionTooltip>

              {!editing ? (
                <ActionTooltip
                  content={!hasRoleMask ? '暂无角色面具' : effectiveOoc ? '切换场内' : '切换场外'}
                >
                  <button
                    type="button"
                    aria-label="切换场内/场外"
                    aria-pressed={effectiveOoc}
                    disabled={disabled || !hasRoleMask}
                    onClick={() =>
                      dispatchShortcutCommand('chat.toggleOoc', {
                        instanceId: resolvedWindowId,
                      })
                    }
                    className={cn(
                      'inline-flex h-7 w-11 shrink-0 cursor-pointer items-center justify-center rounded-control border text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50',
                      effectiveOoc
                        ? 'border-info/35 bg-info/12 text-info hover:bg-info/18'
                        : 'border-border-subtle bg-surface-muted/50 text-text-muted hover:border-border hover:bg-surface-muted hover:text-text',
                    )}
                  >
                    {effectiveOoc ? '场外' : '场内'}
                  </button>
                </ActionTooltip>
              ) : null}

              {!effectiveOoc && activeMask && activeMaskCharacter ? (
                <ActionTooltip content={`${effectiveDisplayName} · ${activeMaskCharacter.name}`}>
                  <button
                    type="button"
                    aria-label={`当前激活角色卡：${effectiveDisplayName} · ${activeMaskCharacter.name}`}
                    disabled={disabled || Boolean(editing)}
                    onClick={() =>
                      dispatchShortcutCommand('chat.openMaskPicker', {
                        instanceId: resolvedWindowId,
                      })
                    }
                    className="hidden max-w-44 cursor-pointer items-center gap-1 rounded-control px-2 py-1 text-xs text-text-muted outline-none transition-colors hover:bg-surface-muted hover:text-text focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50 @md:inline-flex"
                  >
                    <Dice5
                      aria-hidden="true"
                      className="icon-stroke size-3 shrink-0 text-text-muted"
                    />
                    <span className="truncate font-medium">
                      {effectiveDisplayName} · {activeMaskCharacter.name}
                    </span>
                  </button>
                </ActionTooltip>
              ) : null}

              {menu === 'identity' ? (
                <AnchoredPopover
                  anchorRef={identityAnchorRef}
                  popoverRef={activePopoverRef}
                  align="left"
                  gap={10}
                  ariaLabel="切换面具与差分头像"
                  onEscape={() => setMenu(null)}
                  className="flex h-[min(26rem,70dvh)] w-[min(30rem,calc(100vw-1rem))] flex-col overflow-hidden sm:h-96"
                >
                  <div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-2 divide-y divide-border-subtle overflow-hidden sm:grid-cols-12 sm:grid-rows-1 sm:divide-x sm:divide-y-0">
                    {/* Left column: Role Masks only (self mask is decoupled into IC/OOC toggle) */}
                    <div className="scroll-thin flex min-h-0 flex-col gap-0.5 overflow-y-auto p-2.5 sm:col-span-5">
                      <p className="px-2 pt-0.5 pb-1 text-2xs font-medium text-text-muted">
                        房间面具
                      </p>
                      {roleMasks.length > 0 ? (
                        roleMasks.map((mask) => {
                          const selected = activeMask?.maskId === mask.maskId;
                          const maskChars = mask.characters ?? [];
                          const maskActiveCard = resolveMaskActiveCharacter(
                            mask,
                            selected ? roomDraft.selectedMaskCharacterId : undefined,
                          );
                          return (
                            <ActionTooltip
                              key={mask.maskId}
                              side="right"
                              content={
                                maskActiveCard
                                  ? `${mask.name} · ${formatMaskRuleLabel(maskActiveCard.ruleId)} · ${maskActiveCard.name}`
                                  : mask.name
                              }
                            >
                              <button
                                type="button"
                                onClick={() => selectMaskIdentity(mask, undefined, false)}
                                className={cn(
                                  'flex w-full shrink-0 cursor-pointer items-center gap-2 rounded-control px-2 py-1.5 text-left text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent',
                                  selected
                                    ? 'bg-accent/15 text-accent'
                                    : 'text-text hover:bg-surface-muted',
                                )}
                              >
                                <IdentityAvatar
                                  source={resolveMaskAvatarSource(mask)}
                                  name={mask.name}
                                />
                                <span className="flex min-w-0 flex-1 flex-col">
                                  <span className="flex items-center gap-1.5">
                                    <span className="truncate">{mask.name}</span>
                                  </span>
                                  {maskChars.length > 0 && maskActiveCard ? (
                                    <span className="mt-0.5 flex items-center gap-1 text-2xs font-normal text-text-muted">
                                      <span className="truncate">
                                        {formatMaskRuleLabel(maskActiveCard.ruleId)} ·{' '}
                                        {maskActiveCard.name}
                                      </span>
                                      {maskChars.length > 1 ? (
                                        <span className="shrink-0 rounded-xs bg-accent/12 px-1 text-2xs font-medium text-accent">
                                          {maskChars.length} 张卡
                                        </span>
                                      ) : null}
                                    </span>
                                  ) : null}
                                </span>
                              </button>
                            </ActionTooltip>
                          );
                        })
                      ) : (
                        <p className="px-2 py-4 text-center text-xs text-text-muted">
                          当前房间暂无角色面具
                        </p>
                      )}
                    </div>

                    {/* Right column: Avatar variants grid + Bound character sheet switcher */}
                    <div className="scroll-thin flex min-h-0 flex-col gap-3 overflow-y-auto p-2.5 sm:col-span-7">
                      {activeMask ? (
                        <>
                          <div className="flex shrink-0 flex-col">
                            <div className="mb-2 flex shrink-0 items-center justify-between gap-2">
                              <span className="truncate text-xs font-semibold text-text">
                                {activeMask.name} · 差分头像
                              </span>
                              <span className="shrink-0 rounded-sm bg-surface-muted px-2 py-0.5 text-2xs text-text-muted">
                                {(activeMask.avatars ?? []).length} 个
                              </span>
                            </div>
                            {(activeMask.avatars ?? []).length > 0 ? (
                              <div className="grid grid-cols-3 gap-2">
                                {(activeMask.avatars ?? []).map((avatar) => {
                                  const isSelected = activeMaskAvatarId === avatar.avatarId;
                                  return (
                                    <button
                                      key={avatar.avatarId}
                                      type="button"
                                      onClick={() =>
                                        selectMaskIdentity(activeMask, avatar.avatarId, true)
                                      }
                                      className={cn(
                                        'flex cursor-pointer flex-col items-center gap-1.5 rounded-card border p-2 text-center outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent',
                                        isSelected
                                          ? 'border-accent bg-accent/12 text-accent ring-1 ring-accent/30'
                                          : 'border-border-subtle bg-surface-muted/30 text-text hover:border-accent/50 hover:bg-surface-muted/70',
                                      )}
                                    >
                                      <MaskAvatarThumb
                                        source={avatar.source}
                                        label={avatar.label}
                                      />
                                      <span className="w-full truncate text-2xs font-medium">
                                        {avatar.label || '默认'}
                                      </span>
                                    </button>
                                  );
                                })}
                              </div>
                            ) : (
                              <p className="py-4 text-center text-xs text-text-muted">
                                该面具暂无差分头像，将使用默认外观发言
                              </p>
                            )}
                          </div>

                          {(activeMask.characters ?? []).length > 0 ? (
                            <div className="flex shrink-0 flex-col gap-1.5 border-t border-border-subtle pt-2.5">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-semibold text-text">关联角色卡</span>
                                <span className="shrink-0 rounded-sm bg-surface-muted px-2 py-0.5 text-2xs text-text-muted">
                                  {(activeMask.characters ?? []).length} 张
                                </span>
                              </div>
                              <div className="flex flex-col gap-1.5">
                                {(activeMask.characters ?? []).map((character) => {
                                  const isSelected =
                                    activeMaskCharacter?.roomCharacterId ===
                                    character.roomCharacterId;
                                  const isSwitching =
                                    switchingCharacterId === character.roomCharacterId;
                                  return (
                                    <button
                                      key={character.roomCharacterId}
                                      type="button"
                                      aria-pressed={isSelected}
                                      disabled={Boolean(switchingCharacterId)}
                                      onClick={() =>
                                        void handleSelectMaskCharacter(activeMask, character)
                                      }
                                      className={cn(
                                        'flex w-full cursor-pointer items-center justify-between gap-2 rounded-control border px-2.5 py-1.5 text-left text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent disabled:cursor-wait disabled:opacity-60',
                                        isSelected
                                          ? 'border-accent bg-accent/12 text-accent ring-1 ring-accent/30'
                                          : 'border-border-subtle bg-surface-muted/30 text-text hover:border-accent/50 hover:bg-surface-muted/70',
                                      )}
                                    >
                                      <span className="flex min-w-0 items-center gap-1.5">
                                        <span className="shrink-0 rounded-sm bg-surface-muted px-1.5 py-0.5 text-2xs font-medium text-text-muted">
                                          {formatMaskRuleLabel(character.ruleId)}
                                        </span>
                                        <span className="truncate">{character.name}</span>
                                      </span>
                                      <span className="inline-flex shrink-0 items-center gap-1 text-2xs font-medium">
                                        {isSwitching ? (
                                          '切换中…'
                                        ) : isSelected ? (
                                          <>
                                            <Check
                                              aria-hidden="true"
                                              className="icon-stroke size-3"
                                            />
                                            <span>当前激活</span>
                                          </>
                                        ) : (
                                          <span className="text-text-muted">切换</span>
                                        )}
                                      </span>
                                    </button>
                                  );
                                })}
                              </div>
                              {characterSwitchError ? (
                                <p className="text-2xs text-danger">{characterSwitchError}</p>
                              ) : null}
                            </div>
                          ) : null}
                        </>
                      ) : (
                        <div className="flex h-full flex-col items-center justify-center gap-1.5 py-6 text-center">
                          <MaskAvatarThumb
                            source={effectiveAvatarSource}
                            label={effectiveDisplayName}
                          />
                          <p className="text-xs font-semibold text-text">{effectiveDisplayName}</p>
                          <p className="text-2xs text-text-muted">
                            {roleMasks.length > 0
                              ? '选择左侧面具切换差分头像'
                              : '当前房间暂无角色面具'}
                          </p>
                        </div>
                      )}
                    </div>
                  </div>

                  {onOpenMaskManager ? (
                    <div className="flex shrink-0 items-center justify-between gap-2 border-t border-border-subtle bg-surface-muted/30 px-3 py-2">
                      <span className="truncate text-2xs text-text-muted">
                        {activeMask ? '已自动记忆本房面具与差分' : '可为房间挂载与配置面具'}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setMenu(null);
                          onOpenMaskManager();
                        }}
                        className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-control px-2.5 py-1 text-xs font-medium text-accent transition-colors hover:bg-accent/15"
                      >
                        <Settings2 className="icon-stroke size-3.5" />
                        管理面具
                      </button>
                    </div>
                  ) : null}
                </AnchoredPopover>
              ) : null}
            </div>

            <div className="min-w-0 flex-1 rounded-control border border-border-subtle bg-app-bg px-2 transition-colors focus-within:border-accent">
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
                onPasteFiles={(files) => void uploadFiles(files)}
                onKeyDown={commandAutocomplete.handleKeyDown}
              />
            </div>

            <button
              type="button"
              disabled={!canSubmitNow}
              onClick={() => fieldRef.current?.submit()}
              className="inline-flex h-10 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-control bg-accent px-3 text-sm font-semibold text-accent-text transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-45 @sm:px-4"
            >
              {!uploadingMedia ? (
                <SendHorizontal aria-hidden="true" className="icon-stroke size-3.5" />
              ) : null}
              <span>{uploadingMedia ? '上传中' : editing ? '保存' : '发送'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
});

function IconButton({
  label,
  tooltip,
  pressed,
  disabled,
  onClick,
  children,
}: {
  label: string;
  tooltip?: string;
  pressed: boolean;
  disabled: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <ActionTooltip content={tooltip ?? label}>
      <button
        type="button"
        aria-label={label}
        aria-pressed={pressed}
        disabled={disabled}
        onClick={onClick}
        className={cn(
          'grid size-7 cursor-pointer place-items-center rounded-control text-text-muted outline-none transition-colors hover:bg-surface-muted hover:text-text focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-40',
          pressed && 'bg-accent/15 text-accent hover:bg-accent/20 hover:text-accent',
        )}
      >
        {children}
      </button>
    </ActionTooltip>
  );
}

function ComposerAvatarBadge({
  source,
  name,
}: {
  source: MediaSourceValue | undefined;
  name: string;
}) {
  const media = useMediaSource(source);
  return (
    <span className="grid size-full select-none place-items-center overflow-hidden rounded-full bg-surface-muted text-sm font-semibold text-text">
      {media.url ? (
        <img
          src={media.url}
          alt=""
          draggable={false}
          onDragStart={(event) => event.preventDefault()}
          className="size-full select-none object-cover"
        />
      ) : (
        (name || '账').slice(0, 1)
      )}
    </span>
  );
}

function IdentityAvatar({ source, name }: { source: MediaSourceValue | undefined; name: string }) {
  const media = useMediaSource(source);
  return (
    <span className="grid size-6 shrink-0 select-none place-items-center overflow-hidden rounded-full border border-border-subtle/70 bg-surface-muted text-2xs font-semibold text-text">
      {media.url ? (
        <img
          src={media.url}
          alt=""
          draggable={false}
          onDragStart={(event) => event.preventDefault()}
          className="size-full select-none object-cover"
        />
      ) : (
        (name || '账').slice(0, 1)
      )}
    </span>
  );
}

function MaskAvatarThumb({
  source,
  label,
}: {
  source: MediaSourceValue | undefined;
  label: string;
}) {
  const media = useMediaSource(source);
  return (
    <span className="grid size-11 shrink-0 select-none place-items-center overflow-hidden rounded-full border border-border-subtle bg-surface-muted text-xs font-semibold text-text">
      {media.url ? (
        <img
          src={media.url}
          alt=""
          draggable={false}
          onDragStart={(event) => event.preventDefault()}
          className="size-full select-none object-cover"
        />
      ) : (
        (label || '头').slice(0, 1)
      )}
    </span>
  );
}
