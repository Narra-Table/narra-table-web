import { ImagePlus, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import type { RoomCharacter, RoomMaskView, UpdateMessagePresentation } from '@/api/model';
import { uploadMediaFile, useMediaSource } from '@/features/resources';
import { cn } from '@/lib/classNames';
import type { MediaSourceValue, RoomMessage } from '../../model/types';
import {
  formatMaskRuleLabel,
  resolveDefaultMask,
  resolveMaskActiveCharacter,
  resolveMaskAvatarId,
  resolveMaskAvatarSource,
  sortUsableMasks,
} from '../composer/Composer';

export interface MessagePresentationPopoverProps {
  message: RoomMessage;
  roomMasks: RoomMaskView[];
  isOwner?: boolean;
  presentableCharacters?: RoomCharacter[];
  currentUserName?: string;
  saving: boolean;
  onConfirm: (message: RoomMessage, presentation: UpdateMessagePresentation) => void;
  onClose: () => void;
}

function matchCurrentAvatarId(
  mask: RoomMaskView,
  senderSnapshot: RoomMessage['senderSnapshot'],
): string | undefined {
  const avatars = mask.avatars ?? [];
  if (avatars.length === 0) return undefined;
  const media = senderSnapshot.avatarMedia;
  if (media) {
    const matched = avatars.find((avatar) => {
      if (media.kind === 'asset' && avatar.source.kind === 'asset') {
        return avatar.source.assetId === media.assetId;
      }
      if (media.kind === 'external' && avatar.source.kind === 'external') {
        return avatar.source.url === media.url;
      }
      return false;
    });
    if (matched) return matched.avatarId;
  }
  if (senderSnapshot.avatar) {
    const matchedByUrl = avatars.find(
      (avatar) => avatar.source.kind === 'external' && avatar.source.url === senderSnapshot.avatar,
    );
    if (matchedByUrl) return matchedByUrl.avatarId;
  }
  return resolveMaskAvatarId(mask);
}

export function MessagePresentationPopover({
  message,
  roomMasks,
  isOwner = false,
  saving,
  onConfirm,
  onClose,
}: MessagePresentationPopoverProps) {
  const selectableMasks = useMemo(() => {
    const usable = sortUsableMasks(roomMasks);
    if (isOwner && message.maskId && !usable.some((m) => m.maskId === message.maskId)) {
      const original = roomMasks.find((m) => m.maskId === message.maskId);
      if (original) {
        return [original, ...usable];
      }
    }
    return usable;
  }, [isOwner, message.maskId, roomMasks]);

  const initialSelection = useMemo(() => {
    if (message.maskId) {
      const matched = selectableMasks.find((m) => m.maskId === message.maskId);
      if (matched) {
        const prefilledName =
          message.senderSnapshot.name && message.senderSnapshot.name !== matched.name
            ? message.senderSnapshot.name
            : '';
        return {
          maskId: matched.maskId,
          avatarId: matchCurrentAvatarId(matched, message.senderSnapshot),
          nameOverride: prefilledName,
        };
      }
    }
    const defaultMask = resolveDefaultMask(selectableMasks);
    if (defaultMask) {
      return {
        maskId: defaultMask.maskId,
        avatarId: resolveMaskAvatarId(defaultMask),
        nameOverride: '',
      };
    }
    return { maskId: null as string | null, avatarId: undefined, nameOverride: '' };
  }, [message.maskId, message.senderSnapshot, selectableMasks]);

  const [selectedMaskId, setSelectedMaskId] = useState<string | null>(initialSelection.maskId);
  const [selectedAvatarId, setSelectedAvatarId] = useState<string | undefined>(
    initialSelection.avatarId,
  );
  const [nameOverride, setNameOverride] = useState(initialSelection.nameOverride);
  const [uploadedMedia, setUploadedMedia] = useState<MediaSourceValue | undefined>(undefined);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const avatarInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (selectedMaskId && selectableMasks.some((m) => m.maskId === selectedMaskId)) return;
    const fallback = resolveDefaultMask(selectableMasks);
    if (fallback) {
      setSelectedMaskId(fallback.maskId);
      setSelectedAvatarId(resolveMaskAvatarId(fallback));
    } else {
      setSelectedMaskId(null);
      setSelectedAvatarId(undefined);
    }
  }, [selectedMaskId, selectableMasks]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const activeMask = selectedMaskId
    ? selectableMasks.find((m) => m.maskId === selectedMaskId)
    : undefined;

  async function handleUploadAvatar(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || uploadingAvatar) return;
    setUploadingAvatar(true);
    setUploadError(null);
    try {
      const asset = await uploadMediaFile(file);
      setUploadedMedia({ kind: 'asset', assetId: asset.assetId });
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : '头像上传失败');
    } finally {
      setUploadingAvatar(false);
    }
  }

  function handleConfirm() {
    const trimmedName = nameOverride.trim();
    if (activeMask) {
      onConfirm(message, {
        kind: 'mask',
        maskId: activeMask.maskId,
        ...(selectedAvatarId ? { avatarId: selectedAvatarId } : {}),
        ...(uploadedMedia ? { avatarMedia: uploadedMedia } : {}),
        ...(trimmedName ? { nameOverride: trimmedName } : {}),
      });
      return;
    }
    onConfirm(message, {
      kind: 'account',
      ...(uploadedMedia ? { avatarMedia: uploadedMedia } : {}),
      ...(trimmedName ? { nameOverride: trimmedName } : {}),
    });
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="更换消息面具与差分头像"
      className="fixed inset-0 z-50 flex items-center justify-center bg-app-bg/70 p-4 backdrop-blur-xs"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-overlay border border-border bg-surface shadow-md">
        <div className="flex shrink-0 items-center justify-between border-b border-border-subtle px-4 py-3">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-text">更换消息面具 / 差分头像</h2>
            <p className="truncate text-xs text-text-muted">
              当前发言人：{message.senderSnapshot.name}（仅更换外观，不修改正文）
            </p>
          </div>
          <button
            type="button"
            aria-label="关闭"
            onClick={onClose}
            className="grid size-7 cursor-pointer place-items-center rounded-control text-text-muted transition-colors hover:bg-surface-muted hover:text-text"
          >
            <X className="icon-stroke size-4" />
          </button>
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-5 grid-rows-1 divide-x divide-border-subtle overflow-hidden">
          <div className="col-span-2 flex min-h-0 flex-col gap-0.5 overflow-y-auto p-2.5">
            <p className="px-2 pt-0.5 pb-1 text-2xs font-semibold text-text-muted">房间面具</p>
            {selectableMasks.length > 0 ? (
              selectableMasks.map((mask) => {
                const selected = selectedMaskId === mask.maskId;
                const maskChars = mask.characters ?? [];
                const maskActiveCard = resolveMaskActiveCharacter(mask);
                const isOriginalPlayerMask = !mask.canUse && mask.maskId === message.maskId;
                return (
                  <button
                    key={mask.maskId}
                    type="button"
                    onClick={() => {
                      setSelectedMaskId(mask.maskId);
                      setSelectedAvatarId(
                        mask.maskId === message.maskId
                          ? matchCurrentAvatarId(mask, message.senderSnapshot)
                          : resolveMaskAvatarId(mask),
                      );
                    }}
                    className={cn(
                      'flex w-full shrink-0 cursor-pointer items-center gap-2 rounded-control px-2 py-1.5 text-left text-xs transition-colors',
                      selected
                        ? 'bg-accent/15 font-semibold text-accent'
                        : 'text-text hover:bg-surface-muted',
                    )}
                  >
                    <PickerAvatar source={resolveMaskAvatarSource(mask)} label={mask.name} />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="flex items-center gap-1.5">
                        <span className="truncate">{mask.name}</span>
                        {isOriginalPlayerMask ? (
                          <span className="shrink-0 rounded-sm bg-accent/12 px-1 py-0.5 text-2xs font-medium text-accent">
                            原发言
                          </span>
                        ) : mask.kind === 'self' ? (
                          <span className="shrink-0 rounded-sm bg-surface-muted px-1 py-0.5 text-2xs font-medium text-text-muted">
                            本人
                          </span>
                        ) : null}
                      </span>
                      {maskChars.length > 0 && maskActiveCard ? (
                        <span className="mt-0.5 truncate text-2xs font-normal text-text-muted">
                          {formatMaskRuleLabel(maskActiveCard.ruleId)} · {maskActiveCard.name}
                        </span>
                      ) : null}
                    </span>
                  </button>
                );
              })
            ) : (
              <p className="px-2 py-4 text-center text-xs text-text-muted">当前房间暂无可用面具</p>
            )}
          </div>

          <div className="col-span-3 flex min-h-0 flex-col gap-2.5 overflow-y-auto p-3">
            {activeMask ? (
              <>
                <div className="flex shrink-0 items-center justify-between gap-2">
                  <p className="truncate text-xs font-semibold text-text">
                    {activeMask.name} · 差分头像
                  </p>
                  <span className="shrink-0 rounded-full bg-surface-muted px-2 py-0.5 text-2xs text-text-muted">
                    {(activeMask.avatars ?? []).length} 个
                  </span>
                </div>
                {(activeMask.avatars ?? []).length > 0 ? (
                  <div className="grid grid-cols-3 gap-2">
                    {(activeMask.avatars ?? []).map((avatar) => {
                      const active = !uploadedMedia && selectedAvatarId === avatar.avatarId;
                      return (
                        <button
                          key={avatar.avatarId}
                          type="button"
                          onClick={() => {
                            setSelectedAvatarId(avatar.avatarId);
                            setUploadedMedia(undefined);
                          }}
                          className={cn(
                            'flex cursor-pointer flex-col items-center gap-1.5 rounded-card border p-2 text-center transition-all',
                            active
                              ? 'border-accent bg-accent/12 text-accent ring-1 ring-accent/30'
                              : 'border-border-subtle bg-surface-muted/30 text-text hover:border-accent/50 hover:bg-surface-muted/70',
                          )}
                        >
                          <PickerAvatarLarge source={avatar.source} label={avatar.label} />
                          <span className="w-full truncate text-2xs font-medium">
                            {avatar.label || '默认'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className="py-4 text-center text-xs text-text-muted">该面具暂无差分头像</p>
                )}
              </>
            ) : (
              <p className="py-6 text-center text-xs text-text-muted">
                当前房间暂无可用面具，将回退为账号外观
              </p>
            )}

            <div className="mt-auto flex shrink-0 flex-col gap-2 border-t border-border-subtle pt-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={uploadingAvatar || saving}
                  onClick={() => avatarInputRef.current?.click()}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-control border border-border-subtle bg-surface-muted/50 px-2.5 py-1 text-xs text-text transition-colors hover:border-border hover:bg-surface-muted disabled:opacity-50"
                >
                  <ImagePlus aria-hidden="true" className="icon-stroke size-3.5 text-text-muted" />
                  <span>{uploadingAvatar ? '上传中…' : '上传临时立绘 / 头像'}</span>
                </button>
                {uploadedMedia ? (
                  <div className="flex items-center gap-1.5 rounded-control border border-accent/40 bg-accent/10 px-2 py-0.5">
                    <PickerAvatar source={uploadedMedia} label="临时" />
                    <span className="text-2xs font-medium text-accent">已上传</span>
                    <button
                      type="button"
                      onClick={() => setUploadedMedia(undefined)}
                      className="cursor-pointer rounded-sm px-1 text-2xs text-text-muted transition-colors hover:text-danger"
                    >
                      清除上传
                    </button>
                  </div>
                ) : null}
                <input
                  ref={avatarInputRef}
                  type="file"
                  aria-label="上传临时立绘或头像文件"
                  accept="image/png,image/jpeg,image/gif,image/webp"
                  className="hidden"
                  onChange={(e) => void handleUploadAvatar(e)}
                />
              </div>
              {uploadError ? <p className="text-2xs text-danger">{uploadError}</p> : null}

              <div className="flex flex-col gap-1">
                <label className="text-2xs text-text-muted" htmlFor="presentation-name-override">
                  临时覆写名称（可选）
                </label>
                <input
                  id="presentation-name-override"
                  type="text"
                  maxLength={80}
                  value={nameOverride}
                  onChange={(e) => setNameOverride(e.target.value)}
                  placeholder="留空则使用所选面具原名"
                  className="rounded-control border border-border bg-app-bg px-2.5 py-1.5 text-xs text-text outline-none transition-colors focus:border-accent"
                />
              </div>
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-border-subtle bg-surface-muted/25 px-4 py-3">
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded-control border border-border-subtle bg-surface px-3 py-1.5 text-xs text-text-muted transition-colors hover:bg-surface-muted hover:text-text"
          >
            取消
          </button>
          <button
            type="button"
            disabled={saving || uploadingAvatar}
            onClick={handleConfirm}
            className="cursor-pointer rounded-control bg-accent px-4 py-1.5 text-xs font-semibold text-accent-text transition hover:brightness-105 disabled:opacity-50"
          >
            {saving ? '保存中…' : '确认更换'}
          </button>
        </div>
      </div>
    </div>
  );
}

function PickerAvatar({ source, label }: { source: MediaSourceValue | undefined; label: string }) {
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
        (label || '面').slice(0, 1)
      )}
    </span>
  );
}

function PickerAvatarLarge({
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
