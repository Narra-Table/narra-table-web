import { useCallback, useSyncExternalStore } from 'react';
import { onAuthCleared } from '@/lib/authSession';
import type { ComposerExport, ComposerNode } from './richText';
import type { MediaSourceValue, StagedAttachment, StagedReply } from './types';

export type ComposerAudienceKind = 'room' | 'secret' | 'kp' | 'members';

export interface RoomComposeDraft {
  doc: ComposerNode | null;
  exported: ComposerExport;
  attachments: StagedAttachment[];
  uploadingCount: number;
  uploadError: string | null;
  reply: StagedReply | null;
  selectedIdentity: string;
  selectedMaskAvatarId?: string;
  selectedMaskCharacterId?: string;
  identityExplicitlyChosen: boolean;
  nameOverride: string;
  overrideAvatarMedia?: MediaSourceValue;
  audienceKind: ComposerAudienceKind;
  selectedMemberIds: string[];
  oocMode: boolean;
  quickText: string;
}

const ROOM_IDENTITY_STORAGE_PREFIX = 'narratable:room-identity:';
const MASK_AVATAR_STORAGE_PREFIX = 'narratable:mask-avatar:';

function getSafeStorage(): Pick<Storage, 'getItem' | 'setItem'> | null {
  try {
    const storage = globalThis.localStorage;
    if (storage && typeof storage.getItem === 'function' && typeof storage.setItem === 'function') {
      return storage;
    }
  } catch {
    // Ignore restricted storage access.
  }
  return null;
}

export function readRememberedRoomIdentity(roomId: string): string | null {
  if (!roomId) return null;
  try {
    return getSafeStorage()?.getItem(`${ROOM_IDENTITY_STORAGE_PREFIX}${roomId}`) ?? null;
  } catch {
    return null;
  }
}

export function writeRememberedRoomIdentity(roomId: string, identity: string): void {
  if (!roomId) return;
  try {
    getSafeStorage()?.setItem(`${ROOM_IDENTITY_STORAGE_PREFIX}${roomId}`, identity);
  } catch {
    // Ignore storage quota or private mode errors.
  }
}

export function readRememberedMaskAvatar(maskId: string): string | null {
  if (!maskId) return null;
  try {
    return getSafeStorage()?.getItem(`${MASK_AVATAR_STORAGE_PREFIX}${maskId}`) ?? null;
  } catch {
    return null;
  }
}

export function writeRememberedMaskAvatar(maskId: string, avatarId: string): void {
  if (!maskId || !avatarId) return;
  try {
    getSafeStorage()?.setItem(`${MASK_AVATAR_STORAGE_PREFIX}${maskId}`, avatarId);
  } catch {
    // Ignore storage quota or private mode errors.
  }
}

export function isMaskIdentity(identity: string): boolean {
  return identity.startsWith('mask:');
}

export function extractMaskId(identity: string): string | null {
  return isMaskIdentity(identity) ? identity.slice('mask:'.length) : null;
}

export function toMaskIdentity(maskId: string): string {
  return `mask:${maskId}`;
}

const EMPTY_EXPORT: ComposerExport = { plain: '', rawPlain: '', nodes: [], command: false };

function createEmptyDraft(): RoomComposeDraft {
  return {
    doc: null,
    exported: EMPTY_EXPORT,
    attachments: [],
    uploadingCount: 0,
    uploadError: null,
    reply: null,
    selectedIdentity: 'account',
    selectedMaskAvatarId: undefined,
    selectedMaskCharacterId: undefined,
    identityExplicitlyChosen: false,
    nameOverride: '',
    overrideAvatarMedia: undefined,
    audienceKind: 'room',
    selectedMemberIds: [],
    oocMode: false,
    quickText: '',
  };
}

const EMPTY_FROZEN_DRAFT: RoomComposeDraft = Object.freeze(createEmptyDraft());

export class RoomDraftStore {
  private drafts = new Map<string, RoomComposeDraft>();
  private listeners = new Map<string, Set<() => void>>();
  private epoch = 0;

  getEpoch(): number {
    return this.epoch;
  }

  getDraft(roomId: string | undefined): RoomComposeDraft {
    if (!roomId) return EMPTY_FROZEN_DRAFT;
    return this.drafts.get(roomId) ?? EMPTY_FROZEN_DRAFT;
  }

  subscribe(roomId: string | undefined, listener: () => void): () => void {
    if (!roomId) return () => {};
    let set = this.listeners.get(roomId);
    if (!set) {
      set = new Set();
      this.listeners.set(roomId, set);
    }
    set.add(listener);
    return () => {
      const current = this.listeners.get(roomId);
      if (!current) return;
      current.delete(listener);
      if (current.size === 0) {
        this.listeners.delete(roomId);
      }
    };
  }

  private emit(roomId: string) {
    const set = this.listeners.get(roomId);
    if (!set) return;
    for (const listener of set) listener();
  }

  private update(roomId: string, updater: (prev: RoomComposeDraft) => RoomComposeDraft) {
    if (!roomId) return;
    const prev = this.drafts.get(roomId) ?? createEmptyDraft();
    const next = updater(prev);
    this.drafts.set(roomId, next);
    this.emit(roomId);
  }

  setDocument(roomId: string, doc: ComposerNode | null, exported: ComposerExport) {
    this.update(roomId, (prev) => ({
      ...prev,
      doc,
      exported,
    }));
  }

  setReply(roomId: string, reply: StagedReply | null) {
    this.update(roomId, (prev) => ({
      ...prev,
      reply,
    }));
  }

  setIdentity(
    roomId: string,
    selectedIdentity: string,
    options?: {
      maskAvatarId?: string;
      maskCharacterId?: string;
      persist?: boolean;
      nameOverride?: string;
      overrideAvatarMedia?: MediaSourceValue;
    },
  ) {
    const maskId = extractMaskId(selectedIdentity);
    if (options?.persist !== false) {
      writeRememberedRoomIdentity(roomId, selectedIdentity);
      if (maskId && options?.maskAvatarId) {
        writeRememberedMaskAvatar(maskId, options.maskAvatarId);
      }
    }
    this.update(roomId, (prev) => ({
      ...prev,
      selectedIdentity,
      selectedMaskAvatarId: maskId ? options?.maskAvatarId : undefined,
      selectedMaskCharacterId: !maskId
        ? undefined
        : options && 'maskCharacterId' in options
          ? options.maskCharacterId
          : prev.selectedIdentity === selectedIdentity
            ? prev.selectedMaskCharacterId
            : undefined,
      identityExplicitlyChosen: true,
      ...(options && 'nameOverride' in options ? { nameOverride: options.nameOverride ?? '' } : {}),
      ...(options && 'overrideAvatarMedia' in options
        ? { overrideAvatarMedia: options.overrideAvatarMedia }
        : {}),
    }));
  }

  hydrateIdentity(
    roomId: string,
    selectedIdentity: string,
    options?: {
      maskAvatarId?: string;
      maskCharacterId?: string;
      nameOverride?: string;
      overrideAvatarMedia?: MediaSourceValue;
    },
  ) {
    const maskId = extractMaskId(selectedIdentity);
    this.update(roomId, (prev) => {
      if (prev.identityExplicitlyChosen) return prev;
      return {
        ...prev,
        selectedIdentity,
        selectedMaskAvatarId: maskId ? options?.maskAvatarId : undefined,
        selectedMaskCharacterId: maskId ? options?.maskCharacterId : undefined,
        ...(options && 'nameOverride' in options
          ? { nameOverride: options.nameOverride ?? '' }
          : {}),
        ...(options && 'overrideAvatarMedia' in options
          ? { overrideAvatarMedia: options.overrideAvatarMedia }
          : {}),
      };
    });
  }

  setMaskAvatarId(roomId: string, maskId: string, avatarId: string | undefined, persist = true) {
    if (persist && avatarId) {
      writeRememberedMaskAvatar(maskId, avatarId);
    }
    this.update(roomId, (prev) => {
      if (prev.selectedIdentity !== toMaskIdentity(maskId)) return prev;
      if (prev.selectedMaskAvatarId === avatarId) return prev;
      return { ...prev, selectedMaskAvatarId: avatarId };
    });
  }

  setMaskCharacterId(roomId: string, maskId: string, roomCharacterId: string | undefined) {
    this.update(roomId, (prev) => {
      if (prev.selectedIdentity !== toMaskIdentity(maskId)) return prev;
      if (prev.selectedMaskCharacterId === roomCharacterId) return prev;
      return { ...prev, selectedMaskCharacterId: roomCharacterId };
    });
  }

  setNameOverride(roomId: string, nameOverride: string) {
    this.update(roomId, (prev) => ({ ...prev, nameOverride }));
  }

  setOverrideAvatarMedia(roomId: string, overrideAvatarMedia: MediaSourceValue | undefined) {
    this.update(roomId, (prev) => ({ ...prev, overrideAvatarMedia }));
  }

  setAudienceKind(roomId: string, audienceKind: ComposerAudienceKind) {
    this.update(roomId, (prev) => ({ ...prev, audienceKind }));
  }

  setOocMode(roomId: string, oocMode: boolean) {
    this.update(roomId, (prev) => (prev.oocMode === oocMode ? prev : { ...prev, oocMode }));
  }

  toggleOocMode(roomId: string) {
    this.update(roomId, (prev) => ({ ...prev, oocMode: !prev.oocMode }));
  }

  toggleAudienceMember(roomId: string, userId: string) {
    this.update(roomId, (prev) => ({
      ...prev,
      selectedMemberIds: prev.selectedMemberIds.includes(userId)
        ? prev.selectedMemberIds.filter((id) => id !== userId)
        : [...prev.selectedMemberIds, userId],
    }));
  }

  setUploadError(roomId: string, uploadError: string | null) {
    this.update(roomId, (prev) => ({ ...prev, uploadError }));
  }

  removeAttachment(roomId: string, attachmentId: string) {
    this.update(roomId, (prev) => ({
      ...prev,
      attachments: prev.attachments.filter((att) => att.id !== attachmentId),
    }));
  }

  beginUpload(roomId: string): number {
    this.update(roomId, (prev) => ({
      ...prev,
      uploadingCount: prev.uploadingCount + 1,
      uploadError: null,
    }));
    return this.epoch;
  }

  completeAttachmentUpload(roomId: string, epoch: number, attachment: StagedAttachment) {
    if (epoch !== this.epoch) return;
    this.update(roomId, (prev) => {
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
  }

  completeOverrideAvatarUpload(roomId: string, epoch: number, source: MediaSourceValue) {
    if (epoch !== this.epoch) return;
    this.update(roomId, (prev) => ({
      ...prev,
      uploadingCount: Math.max(0, prev.uploadingCount - 1),
      overrideAvatarMedia: source,
    }));
  }

  failUpload(roomId: string, epoch: number, message: string) {
    if (epoch !== this.epoch) return;
    this.update(roomId, (prev) => ({
      ...prev,
      uploadingCount: Math.max(0, prev.uploadingCount - 1),
      uploadError: message,
    }));
  }

  clearSubmittedCompose(roomId: string) {
    this.update(roomId, (prev) => ({
      ...prev,
      doc: null,
      exported: EMPTY_EXPORT,
      attachments: [],
      uploadError: null,
      reply: null,
    }));
  }

  setQuickText(roomId: string, quickText: string) {
    this.update(roomId, (prev) => {
      if (prev.quickText === quickText) return prev;
      return { ...prev, quickText };
    });
  }

  clearAll() {
    this.epoch += 1;
    const keys = Array.from(this.drafts.keys());
    this.drafts.clear();
    for (const key of keys) {
      this.emit(key);
    }
  }
}

export const roomDraftStore = new RoomDraftStore();

onAuthCleared(() => {
  roomDraftStore.clearAll();
});

export function useRoomComposeDraft(roomId: string | undefined): RoomComposeDraft {
  const subscribe = useCallback(
    (listener: () => void) => roomDraftStore.subscribe(roomId, listener),
    [roomId],
  );
  const getSnapshot = useCallback(() => roomDraftStore.getDraft(roomId), [roomId]);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
