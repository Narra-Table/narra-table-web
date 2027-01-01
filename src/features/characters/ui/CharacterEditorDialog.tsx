import { useQueryClient } from '@tanstack/react-query';
import { ChevronDown, ChevronRight, RefreshCw, Upload } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  characters as fetchCharacters,
  createCharacter,
  getCharactersQueryKey,
  pluginWindowAsset,
  updateCharacter,
  useCapabilities,
} from '@/api';
import { CharacterInputKind, type Character } from '@/api/model';
import {
  NarratableDoormakerHost,
  type NarratableDoormakerHostHandle,
} from '@/components/doormaker';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { uploadMediaFile, useMediaSource, type MediaSource } from '@/features/resources';
import { ApiError, unwrapApiResponse } from '@/lib/apiClient';
import {
  createDefaultDicemaidData,
  normalizeDicemaidData,
  serializeDicemaidData,
  validateDicemaidData,
  type DicemaidCardData,
} from '../lib/dicemaidCopywriting';
import { formatRuleDataJson, parseRuleDataJson } from '../model/characterData';
import { DicemaidCardEditor, type DicemaidEditorTab } from './DicemaidCardEditor';

const FORM_ID = 'character-editor-form';

interface PluginEditorState {
  received: boolean;
  data: unknown;
  valid: boolean;
  errors: string[];
}

const INITIAL_PLUGIN_EDITOR_STATE: PluginEditorState = {
  received: false,
  data: undefined,
  valid: true,
  errors: [],
};

function resolveDoormakerEntryAsset(entry: string | undefined): string {
  const trimmed = entry?.trim() ?? '';
  if (!trimmed) return 'index.js';
  const cleanPath = trimmed.split(/[?#]/)[0] ?? '';
  const parts = cleanPath.replaceAll('\\', '/').split('/').filter(Boolean);
  const base = parts.at(-1);
  return base && base !== '.' && base !== '..' ? base : 'index.js';
}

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

  const [dicemaidTab, setDicemaidTab] = useState<DicemaidEditorTab>('visual');
  const [dicemaidData, setDicemaidData] = useState<DicemaidCardData>(() =>
    isDicemaid && initial ? normalizeDicemaidData(initial.data) : createDefaultDicemaidData(),
  );

  const [jsonText, setJsonText] = useState(() => {
    if (isDicemaid) {
      const base = initial ? normalizeDicemaidData(initial.data) : createDefaultDicemaidData();
      return formatRuleDataJson(serializeDicemaidData(base));
    }
    return formatRuleDataJson(initial?.data);
  });
  const [jsonDirty, setJsonDirty] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  const editorHostRef = useRef<NarratableDoormakerHostHandle>(null);
  const pendingRef = useRef(pending);
  pendingRef.current = pending;

  const [fallbackToJson, setFallbackToJson] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [editorScript, setEditorScript] = useState<string | null>(null);
  const [editorLoading, setEditorLoading] = useState(false);
  const [editorLoadError, setEditorLoadError] = useState<string | null>(null);
  const [editorState, setEditorState] = useState<PluginEditorState>(INITIAL_PLUGIN_EDITOR_STATE);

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

  const editorWindow = useMemo(
    () =>
      !isDicemaid
        ? selectedPlugin?.windows?.find(
            (w) => w.slot === 'characterEditor' && w.mode === 'doormaker',
          )
        : undefined,
    [isDicemaid, selectedPlugin],
  );

  const hasPluginEditor = Boolean(editorWindow && selectedPlugin?.contentDigest);
  const usePluginEditor = hasPluginEditor && !fallbackToJson;

  const editorPluginId = selectedPlugin?.pluginId ?? '';
  const editorWindowId = editorWindow?.windowId ?? '';
  const editorWindowEntry = editorWindow?.entry ?? '';
  const editorContentDigest = selectedPlugin?.contentDigest ?? '';

  useEffect(() => {
    setEditorState(INITIAL_PLUGIN_EDITOR_STATE);

    if (!usePluginEditor || !editorPluginId || !editorWindowId || !editorContentDigest) {
      setEditorScript(null);
      setEditorLoading(false);
      setEditorLoadError(null);
      return;
    }

    let cancelled = false;
    setEditorScript(null);
    setEditorLoading(true);
    setEditorLoadError(null);

    const entryAsset = resolveDoormakerEntryAsset(editorWindowEntry);
    void (async () => {
      try {
        const res = await pluginWindowAsset(editorPluginId, editorWindowId, entryAsset, {
          digest: editorContentDigest,
        });
        if (cancelled) return;
        const script = String(unwrapApiResponse(res) ?? '');
        if (!script.trim()) {
          throw new Error('插件角色卡编辑器脚本为空');
        }
        setEditorScript(script);
        setEditorLoading(false);
      } catch (err) {
        if (cancelled) return;
        setEditorScript(null);
        setEditorLoading(false);
        setEditorLoadError(
          err instanceof ApiError
            ? err.message
            : err instanceof Error
              ? err.message
              : '加载规则角色卡编辑器失败',
        );
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    editorContentDigest,
    editorPluginId,
    editorWindowEntry,
    editorWindowId,
    reloadNonce,
    usePluginEditor,
  ]);

  const editorInitialProps = useMemo(
    () => ({
      initialData: initial && initial.ruleId === effectiveRuleId ? initial.data : undefined,
      disabled: pendingRef.current,
    }),
    [effectiveRuleId, initial],
  );

  useEffect(() => {
    if (!usePluginEditor || !editorScript) return;
    editorHostRef.current?.push('setDisabled', { disabled: pending });
  }, [editorScript, pending, usePluginEditor]);

  const handleEditorReady = useCallback(() => {
    editorHostRef.current?.push('setDisabled', { disabled: pendingRef.current });
  }, []);

  const handleEditorError = useCallback((err: Error) => {
    setEditorLoadError(err.message || '规则角色卡编辑器运行异常');
  }, []);

  const handleEditorRpcRequest = useCallback(async (method: string, input: unknown) => {
    if (method !== 'characterEditor.change') {
      throw new Error(`Unsupported character editor RPC method: ${method}`);
    }
    const payload =
      input && typeof input === 'object'
        ? (input as { data?: unknown; valid?: unknown; errors?: unknown })
        : {};
    const valid = payload.valid !== false;
    const errors = Array.isArray(payload.errors)
      ? payload.errors.filter((item): item is string => typeof item === 'string' && item.length > 0)
      : [];
    setEditorState({
      received: true,
      data: payload.data,
      valid,
      errors,
    });
    setError('');
    return { ok: true };
  }, []);

  const advancedFieldCount = useMemo(() => {
    const parsed = parseRuleDataJson(jsonText);
    if (!parsed.ok) return null;
    return Object.keys(parsed.value).length;
  }, [jsonText]);

  const previewSource: MediaSource | undefined =
    avatarMedia ?? (avatarUrl.trim() ? { kind: 'external', url: avatarUrl.trim() } : undefined);
  const mediaPreview = useMediaSource(previewSource);
  const resolvedAvatar = mediaPreview.url;

  function handleSwitchToJsonFallback() {
    if (editorState.received && editorState.data !== undefined) {
      setJsonText(formatRuleDataJson(editorState.data));
      setJsonDirty(true);
    }
    setFallbackToJson(true);
    setShowAdvanced(true);
    setError('');
  }

  function handleRetryPluginEditor() {
    setFallbackToJson(false);
    setEditorLoadError(null);
    setError('');
    setReloadNonce((prev) => prev + 1);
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
      setError(isDicemaid ? '请填写骰娘文案卡名称' : '请填写角色名称');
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
    } else if (usePluginEditor) {
      if (editorLoading) {
        setError('正在加载规则角色卡编辑器，请稍候');
        return;
      }
      if (editorLoadError) {
        setError('规则角色卡编辑器加载失败，请重试加载或切换为高级 JSON 编辑');
        return;
      }
      if (!editorState.received) {
        nextData = initial && initial.ruleId === effectiveRuleId ? initial.data : {};
      } else if (!editorState.valid) {
        setError(editorState.errors[0] || '规则数据校验未通过');
        return;
      } else {
        nextData = editorState.data ?? {};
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
        setError('角色卡已在其他窗口更新，已同步最新版本，请确认后再次保存');
      } else {
        setError(err instanceof ApiError ? `保存失败：${err.message}` : '保存角色卡失败');
      }
    } finally {
      setPending(false);
    }
  }

  const dialogLabel = isDicemaid
    ? isEdit
      ? '编辑骰娘文案卡'
      : '新建骰娘文案卡'
    : isEdit
      ? '编辑角色卡'
      : '新建角色卡';

  const dialogTitle = isDicemaid
    ? isEdit
      ? `编辑骰娘文案卡 · ${initial?.presentation.name}`
      : '新建骰娘文案卡'
    : isEdit
      ? `编辑角色卡 · ${initial?.presentation.name}`
      : '新建角色卡';

  return (
    <Dialog
      label={dialogLabel}
      title={dialogTitle}
      closeDisabled={pending}
      onClose={onClose}
      className="h-[min(46rem,85dvh)] max-w-3xl"
      footer={
        <div className="flex flex-col gap-2">
          <p role={error ? 'alert' : undefined} className="min-h-5 text-xs text-danger">
            {error}
          </p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={onClose} disabled={pending}>
              取消
            </Button>
            <Button type="submit" form={FORM_ID} disabled={pending || uploading}>
              {pending
                ? '保存中…'
                : isEdit
                  ? '保存修改'
                  : isDicemaid
                    ? '创建骰娘文案卡'
                    : '创建角色卡'}
            </Button>
          </div>
        </div>
      }
    >
      <form id={FORM_ID} onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-5">
        <div className="flex items-center gap-4">
          <Avatar className="size-16 shrink-0 rounded-full">
            {resolvedAvatar ? (
              <AvatarImage
                src={resolvedAvatar}
                alt={name || (isDicemaid ? '骰娘文案卡头像' : '角色头像')}
                draggable={false}
                className="select-none"
              />
            ) : null}
            <AvatarFallback className="rounded-full bg-surface-muted text-lg font-semibold text-accent">
              {(name || (isDicemaid ? '骰' : '角')).slice(0, 1)}
            </AvatarFallback>
          </Avatar>
          <div className="flex flex-col gap-1.5">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-control border border-border-subtle bg-surface-muted/60 px-3 py-1.5 text-xs font-medium text-text transition-colors hover:border-border hover:text-accent">
              <Upload className="icon-stroke size-3.5 text-accent" aria-hidden="true" />
              {uploading ? '上传中…' : '上传头像图片'}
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
                清除已上传头像
              </button>
            ) : null}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <FieldLabel htmlFor="char-name">
              {isDicemaid ? '骰娘文案卡名称' : '角色名称'}
            </FieldLabel>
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
            <FieldLabel htmlFor="char-avatar-url">头像外链</FieldLabel>
            <Input
              id="char-avatar-url"
              value={avatarUrl}
              onChange={(e) => {
                setAvatarUrl(e.target.value);
                if (e.target.value.trim()) {
                  setAvatarMedia(undefined);
                }
              }}
              placeholder={avatarMedia ? '当前使用已上传图片' : 'https://example.com/avatar.png'}
              disabled={pending || uploading}
            />
          </div>
        </div>

        {initial || lockRuleId ? (
          <div className="flex items-center gap-2 border-t border-border-subtle pt-4 text-xs text-text-muted">
            <span>所属规则系统</span>
            <Badge>{effectiveRuleId}</Badge>
          </div>
        ) : (
          <div>
            <FieldLabel htmlFor="char-rule-select">所属规则系统</FieldLabel>
            {rulePlugins.length > 0 ? (
              <Select
                id="char-rule-select"
                aria-label="所属规则系统"
                value={effectiveRuleId}
                onValueChange={(nextRule) => {
                  setSelectedRuleId(nextRule);
                  setFallbackToJson(false);
                  setError('');
                  if (isDicemaid) {
                    setJsonText(formatRuleDataJson(serializeDicemaidData(dicemaidData)));
                    setJsonDirty(false);
                  } else {
                    setJsonText('{}');
                    setJsonDirty(false);
                  }
                }}
                disabled={pending}
                options={rulePlugins.map((plugin) => ({
                  value: plugin.pluginId,
                  label: `${plugin.pluginId} (v${plugin.implementationVersion})`,
                }))}
              />
            ) : (
              <Input
                id="char-rule-select"
                value={selectedRuleId}
                onChange={(e) => {
                  setSelectedRuleId(e.target.value);
                  setFallbackToJson(false);
                }}
                placeholder="输入规则插件 ID"
                disabled={pending}
                required
              />
            )}
          </div>
        )}

        <div className="border-t border-border-subtle pt-4">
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
          ) : usePluginEditor ? (
            editorLoading ? (
              <div className="flex min-h-32 items-center justify-center rounded-card border border-border-subtle bg-surface-muted/40 p-6 text-xs text-text-muted">
                正在加载规则角色卡编辑器…
              </div>
            ) : editorLoadError ? (
              <div className="flex flex-col items-center justify-center gap-3 rounded-card border border-border-subtle bg-surface-muted/40 p-6 text-center">
                <p className="text-xs text-danger">{editorLoadError}</p>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={pending}
                    onClick={handleRetryPluginEditor}
                  >
                    <RefreshCw className="icon-stroke size-3.5" aria-hidden="true" />
                    重试加载
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={pending}
                    onClick={handleSwitchToJsonFallback}
                  >
                    切换为高级 JSON 编辑
                  </Button>
                </div>
              </div>
            ) : editorScript && selectedPlugin && editorWindow ? (
              <NarratableDoormakerHost
                ref={editorHostRef}
                key={`${selectedPlugin.pluginId}:${editorWindow.windowId}:${selectedPlugin.contentDigest}:${reloadNonce}`}
                scriptCode={editorScript}
                initialProps={editorInitialProps}
                onRpcRequest={handleEditorRpcRequest}
                onReady={handleEditorReady}
                onError={handleEditorError}
                loadingFallback={
                  <div className="flex min-h-32 items-center justify-center rounded-card border border-border-subtle bg-surface-muted/40 p-6 text-xs text-text-muted">
                    正在初始化规则角色卡编辑器…
                  </div>
                }
              />
            ) : null
          ) : (
            <div className="flex flex-col gap-2">
              {hasPluginEditor && fallbackToJson ? (
                <div className="flex items-center justify-between gap-2 rounded-control border border-border-subtle bg-surface-muted/40 px-3 py-2 text-xs text-text-muted">
                  <span>当前已切换为高级 JSON 编辑模式</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={pending}
                    onClick={handleRetryPluginEditor}
                  >
                    重试规则编辑器
                  </Button>
                </div>
              ) : null}

              <button
                type="button"
                aria-expanded={showAdvanced}
                onClick={() => setShowAdvanced((prev) => !prev)}
                className="flex w-full cursor-pointer items-center justify-between rounded-control py-1.5 text-left text-xs font-medium text-text outline-none transition-colors hover:text-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
              >
                <span>
                  高级规则数据 ·{' '}
                  {advancedFieldCount === null
                    ? '待校验'
                    : advancedFieldCount > 0
                      ? `${advancedFieldCount} 项`
                      : '空'}
                </span>
                {showAdvanced ? (
                  <ChevronDown className="icon-stroke size-4 text-text-muted" aria-hidden="true" />
                ) : (
                  <ChevronRight className="icon-stroke size-4 text-text-muted" aria-hidden="true" />
                )}
              </button>

              {showAdvanced ? (
                <Textarea
                  aria-label="高级规则数据"
                  value={jsonText}
                  onChange={(e) => {
                    setJsonText(e.target.value);
                    setJsonDirty(true);
                  }}
                  rows={8}
                  placeholder="{}"
                  disabled={pending}
                  className="font-mono text-xs"
                />
              ) : null}
            </div>
          )}
        </div>
      </form>
    </Dialog>
  );
}
