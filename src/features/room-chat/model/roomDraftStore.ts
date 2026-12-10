import { useCallback, useSyncExternalStore } from 'react';
import { onAuthCleared } from '@/lib/authSession';
import type { ComposerExport, ComposerNode } from './richText';
import type { MediaSourceValue, StagedAttachment, StagedReply } from './types';

export interface RoomComposeDraft {
  doc: ComposerNode | null;
  exported: ComposerExport;
  attachments: StagedAttachment[];
  uploadingCount: number;
  uploadError: string | null;
  reply: StagedReply | null;
  selectedIdentity: string;
  nameOverride: string;
  overrideAvatarMedia?: MediaSourceValue;
  audienceKind: 'room' | 'kp' | 'members';
  selectedMemberIds: string[];
  quickText: string;
}

const EMPTY_EXPORT: ComposerExport = { plain: '', nodes: [], command: false };

function createEmptyDraft(): RoomComposeDraft {
  return {
    doc: null,
    exported: EMPTY_EXPORT,
    attachments: [],
    uploadingCount: 0,
    uploadError: null,
    reply: null,
    selectedIdentity: 'account',
    nameOverride: '',
    overrideAvatarMedia: undefined,
    audienceKind: 'room',
    selectedMemberIds: [],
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

  setIdentity(roomId: string, selectedIdentity: string) {
    this.update(roomId, (prev) => {
      if (prev.selectedIdentity === selectedIdentity) return prev;
      return { ...prev, selectedIdentity };
    });
  }

  setNameOverride(roomId: string, nameOverride: string) {
    this.update(roomId, (prev) => ({ ...prev, nameOverride }));
  }

  setOverrideAvatarMedia(roomId: string, overrideAvatarMedia: MediaSourceValue | undefined) {
    this.update(roomId, (prev) => ({ ...prev, overrideAvatarMedia }));
  }

  setAudienceKind(roomId: string, audienceKind: 'room' | 'kp' | 'members') {
    this.update(roomId, (prev) => ({ ...prev, audienceKind }));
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
