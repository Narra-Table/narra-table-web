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
import { CharacterInputKind, type Character } from '@/api/model';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { uploadMediaFile, useMediaSource, type MediaSource } from '@/features/resources';
import { ApiError, unwrapApiResponse } from '@/lib/apiClient';
import { cn } from '@/lib/classNames';
import {
  createDefaultCoc7Data,
  normalizeCoc7Data,
  serializeCoc7Data,
  validateCoc7Data,
  type Coc7CharacterData,
} from '../lib/coc7Sheet';
import {
  createDefaultDicemaidData,
  normalizeDicemaidData,
  serializeDicemaidData,
  validateDicemaidData,
  type DicemaidCardData,
} from '../lib/dicemaidCopywriting';
import { formatRuleDataJson, parseRuleDataJson } from '../model/characterData';
import { Coc7CharacterEditor, type Coc7EditorTab } from './Coc7CharacterEditor';
import { DicemaidCardEditor, type DicemaidEditorTab } from './DicemaidCardEditor';

export function CharacterEditorDialog({
  initial,
  kind,
  defaultName,
  defaultRuleId,
  lockRuleId = false,
  onCreated,
  onSaved,
  onClose,
}: {
  initial?: Character;
  kind?: CharacterInputKind;
  defaultName?: string;
  defaultRuleId?: string;
  lockRuleId?: boolean;
  onCreated?: (character: Character) => void | Promise<void>;
  onSaved?: (character: Character) => void | Promise<void>;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const isEdit = Boolean(initial);
  const effectiveKind: CharacterInputKind = initial?.kind ?? kind ?? CharacterInputKind.character;
  const isDicemaid = effectiveKind === CharacterInputKind.dicemaid;

  const [name, setName] = useState(initial?.presentation.name ?? defaultName ?? '');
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
  const [selectedRuleId, setSelectedRuleId] = useState(initial?.ruleId ?? defaultRuleId ?? '');
  const [expectedRevision, setExpectedRevision] = useState(initial?.revision ?? '');
  const [showAdvanced, setShowAdvanced] = useState(false);

  const [coc7Tab, setCoc7Tab] = useState<Coc7EditorTab>('visual');
  const [coc7Data, setCoc7Data] = useState<Coc7CharacterData>(() =>
    !isDicemaid && initial?.ruleId === 'coc7'
      ? normalizeCoc7Data(initial.data)
      : createDefaultCoc7Data(),
  );

  const [dicemaidTab, setDicemaidTab] = useState<DicemaidEditorTab>('visual');
  const [dicemaidData, setDicemaidData] = useState<DicemaidCardData>(() =>
    isDicemaid && initial ? normalizeDicemaidData(initial.data) : createDefaultDicemaidData(),
  );

  const [jsonText, setJsonText] = useState(() => {
    if (isDicemaid) {
      const base = initial ? normalizeDicemaidData(initial.data) : createDefaultDicemaidData();
      return formatRuleDataJson(serializeDicemaidData(base));
    }
    return initial?.ruleId === 'coc7'
      ? formatRuleDataJson(serializeCoc7Data(normalizeCoc7Data(initial.data)))
      : formatRuleDataJson(initial?.data);
  });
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
    : lockRuleId && defaultRuleId
      ? defaultRuleId
      : selectedRuleId || rulePlugins[0]?.pluginId || '';

  const selectedPlugin = useMemo(
    () => rulePlugins.find((plugin) => plugin.pluginId === effectiveRuleId),
    [effectiveRuleId, rulePlugins],
  );
  const copywritingKeys = useMemo(() => selectedPlugin?.copywritingKeys ?? [], [selectedPlugin]);

  const isCoc7Character = !isDicemaid && effectiveRuleId === 'coc7';

  const previewSource: MediaSource | undefined =
    avatarMedia ?? (avatarUrl.trim() ? { kind: 'external', url: avatarUrl.trim() } : undefined);
  const mediaPreview = useMediaSource(previewSource);
  const resolvedAvatar = mediaPreview.url;

  function handleCoc7DataChange(next: Coc7CharacterData) {
    setCoc7Data(next);
    setJsonText(formatRuleDataJson(serializeCoc7Data(next)));
    setJsonDirty(false);
    setError('');
  }

  function handleCoc7TabChange(nextTab: Coc7EditorTab) {
    if (nextTab === coc7Tab) return;
    if (coc7Tab === 'json' && jsonDirty) {
      const parsed = parseRuleDataJson(jsonText);
      if (!parsed.ok) {
        setError(parsed.error);
        return;
      }
      const checked = validateCoc7Data(parsed.value);
      if (!checked.valid) {
        setError(`CoC7 数据校验未通过：${checked.errors[0]}`);
        return;
      }
      const normalized = normalizeCoc7Data(parsed.value);
      setCoc7Data(normalized);
      setJsonText(formatRuleDataJson(serializeCoc7Data(normalized)));
      setJsonDirty(false);
      setError('');
    } else if (nextTab === 'json') {
      setJsonText(formatRuleDataJson(serializeCoc7Data(coc7Data)));
      setJsonDirty(false);
      setError('');
    }
    setCoc7Tab(nextTab);
  }

  function handleDicemaidDataChange(next: DicemaidCardData) {
    setDicemaidData(next);
    setJsonText(formatRuleDataJson(serializeDicemaidData(next)));
    setJsonDirty(false);
    setError('');
  }

  function handleDicemaidTabChange(nextTab: DicemaidEditorTab) {
    if (nextTab === dicemaidTab) return;
    if (dicemaidTab === 'json' && jsonDirty) {
      const parsed = parseRuleDataJson(jsonText);
      if (!parsed.ok) {
        setError(parsed.error);
        return;
      }
      const checked = validateDicemaidData(parsed.value);
      if (!checked.valid) {
        setError(`骰娘文案卡数据校验未通过：${checked.errors[0]}`);
        return;
      }
      const normalized = normalizeDicemaidData(parsed.value);
      setDicemaidData(normalized);
      setJsonText(formatRuleDataJson(serializeDicemaidData(normalized)));
      setJsonDirty(false);
      setError('');
    } else if (nextTab === 'json') {
      setJsonText(formatRuleDataJson(serializeDicemaidData(dicemaidData)));
      setJsonDirty(false);
      setError('');
    }
    setDicemaidTab(nextTab);
  }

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
      setError(isDicemaid ? '请填写骰娘卡名称' : '请填写角色名称');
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
    if (isDicemaid) {
      if (dicemaidTab === 'json' && jsonDirty) {
        const parsed = parseRuleDataJson(jsonText);
        if (!parsed.ok) {
          setError(parsed.error);
          return;
        }
        const checked = validateDicemaidData(parsed.value);
        if (!checked.valid) {
          setError(`骰娘文案卡数据校验未通过：${checked.errors[0]}`);
          return;
        }
        nextData = serializeDicemaidData(normalizeDicemaidData(parsed.value));
      } else {
        nextData = serializeDicemaidData(dicemaidData);
      }
    } else if (isCoc7Character) {
      if (coc7Tab === 'json' && jsonDirty) {
        const parsed = parseRuleDataJson(jsonText);
        if (!parsed.ok) {
          setError(parsed.error);
          return;
        }
        const checked = validateCoc7Data(parsed.value);
        if (!checked.valid) {
          setError(`CoC7 数据校验未通过：${checked.errors[0]}`);
          return;
        }
        nextData = parsed.value;
      } else {
        const serialized = serializeCoc7Data(coc7Data);
        const checked = validateCoc7Data(serialized);
        if (!checked.valid) {
          setError(`CoC7 数据校验未通过：${checked.errors[0]}`);
          return;
        }
        nextData = serialized;
      }
    } else if (initial && !jsonDirty) {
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

      let saved: Character | undefined;
      if (initial) {
        saved = unwrapApiResponse(
          await updateCharacter(initial.characterId, {
            expectedRevision,
            presentation,
            data: nextData,
          }),
        );
      } else {
        saved = unwrapApiResponse(
          await createCharacter({
            kind: effectiveKind,
            ruleId: cleanRuleId,
            presentation,
            data: nextData,
          }),
        );
      }
      await queryClient.invalidateQueries({ queryKey: getCharactersQueryKey() });
      if (!initial && saved && onCreated) {
        await onCreated(saved);
      }
      if (saved && onSaved) {
        await onSaved(saved);
      }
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

  const dialogLabel = isDicemaid
    ? isEdit
      ? '编辑骰娘角色卡'
      : '新建骰娘角色卡'
    : isEdit
      ? '编辑角色'
      : '新建角色';

  const dialogTitle = isDicemaid
    ? isEdit
      ? `编辑骰娘角色卡 · ${initial?.presentation.name}`
      : '新建骰娘角色卡'
    : isEdit
      ? `编辑角色 · ${initial?.presentation.name}`
      : '新建角色';

  const dialogDescription = isDicemaid
    ? '按规则系统维护骰娘台词文案池，支持按权重随机与 #标签# 切换面具差分头像；可挂载到任意共用面具。'
    : isCoc7Character
      ? '支持 CoC7 可视化车卡、.st 一键导入与高级 JSON 编辑，保存后可直接导入任意 CoC7 房间。'
      : '个人角色库保存通用角色身份与规则绑定；具体规则属性请在导入房间后通过插件窗口或聊天指令维护。';

  const isWideDialog = isCoc7Character || isDicemaid;

  return (
    <Dialog
      label={dialogLabel}
      closeDisabled={pending}
      onClose={onClose}
      className={cn('max-h-[90vh] overflow-y-auto p-6', isWideDialog ? 'max-w-3xl' : 'max-w-xl')}
    >
      <div className="border-b border-border-subtle pb-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xl font-semibold text-text">{dialogTitle}</h2>
          <div className="flex items-center gap-1.5">
            {isDicemaid ? <Badge variant="info">骰娘角色卡</Badge> : null}
            {initial ? <Badge variant="info">{initial.ruleId}</Badge> : null}
          </div>
        </div>
        <p className="mt-1 text-xs text-text-muted">{dialogDescription}</p>
      </div>

      <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 flex flex-col gap-5">
        <div className="flex items-center gap-4">
          <Avatar className="size-16 shrink-0 rounded-full">
            {resolvedAvatar ? (
              <AvatarImage
                src={resolvedAvatar}
                alt={name || (isDicemaid ? '骰娘卡头像' : '角色头像')}
              />
            ) : null}
            <AvatarFallback className="rounded-full bg-surface-muted text-lg font-semibold text-accent">
              {(name || (isDicemaid ? '骰' : '角')).slice(0, 1)}
            </AvatarFallback>
          </Avatar>
          <div className="flex flex-col gap-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-control bg-surface-muted/80 px-3 py-1.5 text-xs font-medium text-text transition-colors hover:bg-surface-muted hover:text-accent">
              <Upload className="icon-stroke size-3.5 text-accent" />
              {uploading ? '上传中...' : '上传授权头像图片'}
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

        <div
          className={cn('grid gap-4', isWideDialog ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1')}
        >
          <div>
            <FieldLabel htmlFor="char-name">{isDicemaid ? '骰娘卡名称' : '角色名称'}</FieldLabel>
            <Input
              id="char-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={isDicemaid ? '输入骰娘文案卡名称' : '输入角色显示名称'}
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
                avatarMedia ? '当前使用已上传的授权图片' : 'https://example.com/avatar.png'
              }
              disabled={pending || uploading}
            />
          </div>
        </div>

        {initial || lockRuleId ? (
          <div>
            <FieldLabel>绑定规则系统（创建后不可更改）</FieldLabel>
            <div className="flex items-center gap-2 rounded-control bg-surface-muted/60 px-3 py-2 text-sm text-text">
              <Badge>{effectiveRuleId}</Badge>
              {initial ? (
                <span className="text-xs text-text-muted">rev {expectedRevision}</span>
              ) : null}
            </div>
          </div>
        ) : (
          <div>
            <FieldLabel htmlFor="char-rule-select">所属规则系统</FieldLabel>
            {rulePlugins.length > 0 ? (
              <select
                id="char-rule-select"
                value={effectiveRuleId}
                onChange={(e) => {
                  const nextRule = e.target.value;
                  setSelectedRuleId(nextRule);
                  setError('');
                  if (isDicemaid) {
                    setJsonText(formatRuleDataJson(serializeDicemaidData(dicemaidData)));
                    setJsonDirty(false);
                  } else if (nextRule === 'coc7') {
                    setCoc7Tab('visual');
                    setJsonText(formatRuleDataJson(serializeCoc7Data(coc7Data)));
                    setJsonDirty(false);
                  } else {
                    setJsonText('{}');
                    setJsonDirty(false);
                  }
                }}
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

        {isDicemaid ? (
          <DicemaidCardEditor
            activeTab={dicemaidTab}
            onTabChange={handleDicemaidTabChange}
            data={dicemaidData}
            onChangeData={handleDicemaidDataChange}
            jsonText={jsonText}
            onChangeJsonText={(next) => {
              setJsonText(next);
              setJsonDirty(true);
            }}
            copywritingKeys={copywritingKeys}
            disabled={pending}
          />
        ) : isCoc7Character ? (
          <Coc7CharacterEditor
            activeTab={coc7Tab}
            onTabChange={handleCoc7TabChange}
            data={coc7Data}
            onChangeData={handleCoc7DataChange}
            jsonText={jsonText}
            onChangeJsonText={(next) => {
              setJsonText(next);
              setJsonDirty(true);
            }}
            disabled={pending}
          />
        ) : (
          <div className="overflow-hidden rounded-card bg-surface-muted/45">
            <button
              type="button"
              aria-expanded={showAdvanced}
              onClick={() => setShowAdvanced((prev) => !prev)}
              className="flex w-full cursor-pointer items-center justify-between px-3.5 py-2.5 text-left text-xs font-medium text-text transition-colors hover:text-accent"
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
        )}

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
            {pending ? '保存中...' : isEdit ? '保存修改' : isDicemaid ? '创建骰娘卡' : '创建角色'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
