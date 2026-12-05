import { useQueryClient } from '@tanstack/react-query';
import { ChevronDown, ChevronRight, Upload } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import {
  characters as fetchCharacters,
  createCharacter,
  getCharactersQueryKey,
  updateCharacter,
  useCapabilities,
} from '@/api';
import type { Character } from '@/api/model';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { uploadMediaFile, useMediaSource, type MediaSource } from '@/features/resources';
import { ApiError, unwrapApiResponse } from '@/lib/apiClient';
import { formatRuleDataJson, parseRuleDataJson } from '../model/characterData';

export function CharacterEditorDialog({
  initial,
  onClose,
}: {
  initial?: Character;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const isEdit = Boolean(initial);

  const [name, setName] = useState(initial?.presentation.name ?? '');
  const [avatarMedia, setAvatarMedia] = useState<
    Extract<MediaSource, { kind: 'asset' }> | undefined
  >(
    initial?.presentation.avatarMedia?.kind === 'asset'
      ? initial.presentation.avatarMedia
      : undefined,
  );
  const [avatarUrl, setAvatarUrl] = useState(
    initial?.presentation.avatarMedia?.kind === 'external'
      ? initial.presentation.avatarMedia.url
      : (initial?.presentation.avatar ?? ''),
  );
  const [selectedRuleId, setSelectedRuleId] = useState(initial?.ruleId ?? '');
  const [expectedRevision, setExpectedRevision] = useState(initial?.revision ?? '');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [jsonText, setJsonText] = useState(() => formatRuleDataJson(initial?.data));
  const [jsonDirty, setJsonDirty] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  const { data: capsRes } = useCapabilities();
  const rulePlugins = useMemo(
    () =>
      (capsRes?.status === 200 ? (capsRes.data.plugins ?? []) : []).filter(
        (plugin) => plugin.pluginId !== 'builtin.chat',
      ),
    [capsRes],
  );

  const effectiveRuleId = initial
    ? initial.ruleId
    : selectedRuleId || rulePlugins[0]?.pluginId || '';

  const previewSource: MediaSource | undefined =
    avatarMedia ?? (avatarUrl.trim() ? { kind: 'external', url: avatarUrl.trim() } : undefined);
  const mediaPreview = useMediaSource(previewSource);
  const resolvedAvatar = mediaPreview.url;

  async function handleAvatarUpload(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    setError('');
    try {
      const asset = await uploadMediaFile(file);
      setAvatarMedia({ kind: 'asset', assetId: asset.assetId });
      setAvatarUrl('');
    } catch (err) {
      setError(
        err instanceof ApiError
          ? `头像上传失败：${err.message}`
          : '头像上传失败，请检查图片格式与大小',
      );
    } finally {
      setUploading(false);
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const cleanName = name.trim();
    if (!cleanName) {
      setError('请填写角色名称');
      return;
    }

    const cleanRuleId = effectiveRuleId.trim();
    if (!initial && !cleanRuleId) {
      setError('请选择所属规则系统');
      return;
    }

    const cleanAvatarUrl = avatarUrl.trim();
    if (!avatarMedia && cleanAvatarUrl && !/^https?:\/\//i.test(cleanAvatarUrl)) {
      setError('头像外链需以 http:// 或 https:// 开头');
      return;
    }

    let nextData: unknown;
    if (initial && !jsonDirty) {
      nextData = initial.data;
    } else if (!initial && !jsonDirty) {
      nextData = {};
    } else {
      const parsed = parseRuleDataJson(jsonText);
      if (!parsed.ok) {
        setShowAdvanced(true);
        setError(parsed.error);
        return;
      }
      nextData = parsed.value;
    }

    setPending(true);
    setError('');
    try {
      const presentation = avatarMedia
        ? { name: cleanName, avatar: '', avatarMedia }
        : { name: cleanName, avatar: cleanAvatarUrl };

      if (initial) {
        unwrapApiResponse(
          await updateCharacter(initial.characterId, {
            expectedRevision,
            presentation,
            data: nextData,
          }),
        );
      } else {
        unwrapApiResponse(
          await createCharacter({
            ruleId: cleanRuleId,
            presentation,
            data: nextData,
          }),
        );
      }
      await queryClient.invalidateQueries({ queryKey: getCharactersQueryKey() });
      onClose();
    } catch (err) {
      if (initial && err instanceof ApiError && err.status === 409) {
        try {
          const latestList = unwrapApiResponse(await fetchCharacters());
          const latest = latestList?.find((c) => c.characterId === initial.characterId);
          if (latest) {
            setExpectedRevision(latest.revision);
          }
        } catch {
          // Keep existing revision if refresh fails
        }
        void queryClient.invalidateQueries({ queryKey: getCharactersQueryKey() });
        setError('角色卡已在其他窗口更新，已同步最新版本号并保留当前修改，请确认后再次保存');
      } else {
        setError(err instanceof ApiError ? `保存失败：${err.message}` : '保存角色卡失败');
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog
      label={isEdit ? '编辑角色' : '新建角色'}
      closeDisabled={pending}
      onClose={onClose}
      className="max-h-[90vh] max-w-xl overflow-y-auto p-6"
    >
      <div className="border-b border-border-subtle pb-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xl font-semibold text-text">
            {isEdit ? `编辑角色 · ${initial?.presentation.name}` : '新建角色'}
          </h2>
          {initial ? <Badge variant="info">{initial.ruleId}</Badge> : null}
        </div>
        <p className="mt-1 text-xs text-text-muted">
          个人角色库保存通用角色身份与规则绑定；具体规则属性请在导入房间后通过插件窗口或聊天指令维护。
        </p>
      </div>

      <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 flex flex-col gap-5">
        <div className="flex items-center gap-4">
          <Avatar className="size-16 shrink-0 border border-border">
            {resolvedAvatar ? <AvatarImage src={resolvedAvatar} alt={name || '角色头像'} /> : null}
            <AvatarFallback className="text-lg font-semibold text-accent">
              {(name || '角').slice(0, 1)}
            </AvatarFallback>
          </Avatar>
          <div className="flex flex-col gap-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5 border border-border bg-surface-muted px-3 py-1.5 text-xs font-medium text-text hover:border-accent">
              <Upload className="icon-stroke size-3.5 text-accent" />
              {uploading ? '上传中...' : '上传受权头像图片'}
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                className="hidden"
                disabled={uploading || pending}
                onChange={(e) => void handleAvatarUpload(e.target.files?.[0])}
              />
            </label>
            {avatarMedia ? (
              <button
                type="button"
                onClick={() => setAvatarMedia(undefined)}
                className="cursor-pointer text-left text-xs text-text-muted hover:text-danger"
              >
                清除已上传头像（改用外链或默认头像）
              </button>
            ) : null}
          </div>
        </div>

        <div>
          <FieldLabel htmlFor="char-name">角色名称</FieldLabel>
          <Input
            id="char-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="输入角色显示名称"
            disabled={pending}
            required
          />
        </div>

        <div>
          <FieldLabel htmlFor="char-avatar-url">头像外链（可选）</FieldLabel>
          <Input
            id="char-avatar-url"
            value={avatarUrl}
            onChange={(e) => {
              setAvatarUrl(e.target.value);
              if (e.target.value.trim()) {
                setAvatarMedia(undefined);
              }
            }}
            placeholder={
              avatarMedia ? '当前使用已上传的受权图片' : 'https://example.com/avatar.png'
            }
            disabled={pending || uploading}
          />
        </div>

        {initial ? (
          <div>
            <FieldLabel>绑定规则系统（创建后不可更改）</FieldLabel>
            <div className="flex items-center gap-2 border border-border-subtle bg-surface-muted px-3 py-2 text-sm text-text">
              <Badge>{initial.ruleId}</Badge>
              <span className="text-xs text-text-muted">rev {expectedRevision}</span>
            </div>
          </div>
        ) : (
          <div>
            <FieldLabel htmlFor="char-rule-select">所属规则系统</FieldLabel>
            {rulePlugins.length > 0 ? (
              <select
                id="char-rule-select"
                value={effectiveRuleId}
                onChange={(e) => setSelectedRuleId(e.target.value)}
                disabled={pending}
                className="w-full rounded-control border border-border bg-surface-muted px-4 py-2 text-sm text-text focus:border-accent focus:outline-none"
              >
                {rulePlugins.map((plugin) => (
                  <option key={plugin.pluginId} value={plugin.pluginId}>
                    {plugin.pluginId} (v{plugin.implementationVersion})
                  </option>
                ))}
              </select>
            ) : (
              <Input
                id="char-rule-select"
                value={selectedRuleId}
                onChange={(e) => setSelectedRuleId(e.target.value)}
                placeholder="输入规则插件 ID"
                disabled={pending}
                required
              />
            )}
          </div>
        )}

        <div className="border border-border-subtle bg-surface-muted/50">
          <button
            type="button"
            aria-expanded={showAdvanced}
            onClick={() => setShowAdvanced((prev) => !prev)}
            className="flex w-full cursor-pointer items-center justify-between px-3 py-2 text-left text-xs font-medium text-text hover:text-accent"
          >
            <span>高级规则数据 (JSON)</span>
            {showAdvanced ? (
              <ChevronDown className="icon-stroke size-4 text-text-muted" />
            ) : (
              <ChevronRight className="icon-stroke size-4 text-text-muted" />
            )}
          </button>

          {showAdvanced ? (
            <div className="border-t border-border-subtle p-3">
              <Textarea
                aria-label="高级规则数据 (JSON)"
                value={jsonText}
                onChange={(e) => {
                  setJsonText(e.target.value);
                  setJsonDirty(true);
                }}
                rows={6}
                disabled={pending}
                className="font-mono text-xs"
              />
              <p className="mt-1.5 text-2xs text-text-muted">
                请填写合法的 JSON 对象（默认为 {'{}'}）。未改动此项时将原样保留已有规则数据。
              </p>
            </div>
          ) : null}
        </div>

        {error ? (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        ) : null}

        <div className="flex justify-end gap-2 border-t border-border-subtle pt-4">
          <Button type="button" variant="secondary" onClick={onClose} disabled={pending}>
            取消
          </Button>
          <Button type="submit" disabled={pending || uploading}>
            {pending ? '保存中...' : isEdit ? '保存修改' : '创建角色'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
