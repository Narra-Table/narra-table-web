import { ImagePlus } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import type { RoomCharacter, RoomMaskView, UpdateMessagePresentation } from '@/api/model';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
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
  onConfirm: (message: RoomMessage, presentation: UpdateMessagePresentation, ooc: boolean) => void;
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
  const [isOoc, setIsOoc] = useState<boolean>(() => Boolean(message.ooc));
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
      onConfirm(
        message,
        {
          kind: 'mask',
          maskId: activeMask.maskId,
          ...(selectedAvatarId ? { avatarId: selectedAvatarId } : {}),
          ...(uploadedMedia ? { avatarMedia: uploadedMedia } : {}),
          ...(trimmedName ? { nameOverride: trimmedName } : {}),
        },
        isOoc,
      );
      return;
    }
    onConfirm(
      message,
      {
        kind: 'account',
        ...(uploadedMedia ? { avatarMedia: uploadedMedia } : {}),
        ...(trimmedName ? { nameOverride: trimmedName } : {}),
      },
      isOoc,
    );
  }

  return (
    <Dialog
      open
      label="更换消息面具与差分头像"
      title="更换消息面具 / 差分头像"
      description={`当前发言人：${message.senderSnapshot.name}`}
      closeDisabled={saving}
      onClose={onClose}
      className="h-[min(36rem,82dvh)] max-w-lg"
      bodyClassName="flex min-h-0 flex-col overflow-hidden p-0"
      footer={
        <div className="flex items-center justify-end gap-2">
          <Button variant="secondary" size="sm" onClick={onClose} disabled={saving}>
            取消
          </Button>
          <Button
            variant="primary"
            size="sm"
            disabled={saving || uploadingAvatar}
            onClick={handleConfirm}
          >
            {saving ? '保存中…' : '确认更换'}
          </Button>
        </div>
      }
    >
      <div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-2 divide-y divide-border-subtle overflow-hidden sm:grid-cols-5 sm:grid-rows-1 sm:divide-x sm:divide-y-0">
        <div className="scroll-thin flex min-h-0 flex-col gap-0.5 overflow-y-auto p-2.5 sm:col-span-2">
          <p className="px-2 pt-0.5 pb-1 text-2xs font-medium text-text-muted">房间面具</p>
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
                    setIsOoc(mask.kind === 'self');
                  }}
                  className={cn(
                    'flex w-full shrink-0 cursor-pointer items-center gap-2 rounded-control px-2 py-1.5 text-left text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent',
                    selected ? 'bg-accent/15 text-accent' : 'text-text hover:bg-surface-muted',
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

        <div className="scroll-thin flex min-h-0 flex-col gap-2.5 overflow-y-auto p-3 sm:col-span-3">
          {activeMask ? (
            <>
              <div className="flex shrink-0 items-center justify-between gap-2">
                <p className="truncate text-xs font-semibold text-text">
                  {activeMask.name} · 差分头像
                </p>
                <span className="shrink-0 rounded-sm bg-surface-muted px-2 py-0.5 text-2xs text-text-muted">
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
                          'flex cursor-pointer flex-col items-center gap-1.5 rounded-card border p-2 text-center outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent',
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
            <div className="flex items-center justify-between gap-2">
              <span className="text-2xs text-text-muted">发言类型</span>
              <div
                role="group"
                aria-label="发言类型"
                className="inline-flex rounded-control border border-border-subtle bg-surface-muted/50 p-0.5"
              >
                <button
                  type="button"
                  aria-pressed={!isOoc}
                  disabled={saving}
                  onClick={() => setIsOoc(false)}
                  className={cn(
                    'w-12 cursor-pointer rounded-sm py-0.5 text-center text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent disabled:opacity-50',
                    !isOoc ? 'bg-surface text-text shadow-xs' : 'text-text-muted hover:text-text',
                  )}
                >
                  场内
                </button>
                <button
                  type="button"
                  aria-pressed={isOoc}
                  disabled={saving}
                  onClick={() => setIsOoc(true)}
                  className={cn(
                    'w-12 cursor-pointer rounded-sm py-0.5 text-center text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent disabled:opacity-50',
                    isOoc ? 'bg-info/15 text-info shadow-xs' : 'text-text-muted hover:text-text',
                  )}
                >
                  场外
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={uploadingAvatar || saving}
                onClick={() => avatarInputRef.current?.click()}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-control border border-border-subtle bg-surface-muted/50 px-2.5 py-1 text-xs font-medium text-text outline-none transition-colors hover:border-border hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent disabled:opacity-50"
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
                    className="cursor-pointer rounded-sm px-1 text-2xs font-medium text-text-muted outline-none transition-colors hover:text-danger focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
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

            <div className="flex flex-col gap-1">
              <label className="text-2xs text-text-muted" htmlFor="presentation-name-override">
                临时覆写名称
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

            <p role={uploadError ? 'alert' : undefined} className="min-h-4 text-2xs text-danger">
              {uploadError ?? ''}
            </p>
          </div>
        </div>
      </div>
    </Dialog>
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
