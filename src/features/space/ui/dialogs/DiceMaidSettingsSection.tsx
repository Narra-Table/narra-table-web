import { useQueryClient } from '@tanstack/react-query';
import { Bot, Pencil, Plus } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  getCharactersQueryKey,
  getListMasksQueryKey,
  useBindMaskCharacter,
  useCharacters,
  useListMasks,
  useRoomMasks,
  useUpdateSpace,
} from '@/api';
import { CharacterInputKind, type Character, type Space } from '@/api/model';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field, FieldLabel } from '@/components/ui/field';
import { CharacterEditorDialog, countConfiguredCopywritingKeys } from '@/features/characters';
import { ApiError, unwrapApiResponse } from '@/lib/apiClient';

type SectionNotice = {
  kind: 'success' | 'error';
  text: string;
};

interface MaskOptionItem {
  maskId: string;
  name: string;
  avatarCount: number;
  hasMatchingDicemaid: boolean;
}

export interface DiceMaidSettingsSectionProps {
  space: Space;
  roomId?: string;
  isOwner: boolean;
  disabled?: boolean;
  onSpaceUpdated?: () => Promise<void>;
}

export function DiceMaidSettingsSection({
  space,
  roomId,
  isOwner,
  disabled = false,
  onSpaceUpdated,
}: DiceMaidSettingsSectionProps) {
  const queryClient = useQueryClient();
  const targetRoomId = roomId || space.firstRoomId || '';

  const myMasksQuery = useListMasks({
    query: { enabled: isOwner },
  });
  const roomMasksQuery = useRoomMasks(targetRoomId, {
    query: { enabled: Boolean(targetRoomId) },
  });
  const myCharactersQuery = useCharacters({
    query: { enabled: isOwner },
  });

  const updateSpaceMutation = useUpdateSpace();
  const bindMaskCharacterMutation = useBindMaskCharacter();

  const [selectedBotMaskId, setSelectedBotMaskId] = useState(space.botMaskId ?? '');
  const [allowCustomBotMask, setAllowCustomBotMask] = useState(space.allowCustomBotMask);
  const [editingDicemaidCard, setEditingDicemaidCard] = useState<Character | null>(null);
  const [creatingDicemaidForMask, setCreatingDicemaidForMask] = useState<{
    maskId: string;
    maskName: string;
  } | null>(null);
  const [notice, setNotice] = useState<SectionNotice | null>(null);

  useEffect(() => {
    setSelectedBotMaskId(space.botMaskId ?? '');
  }, [space.botMaskId]);

  useEffect(() => {
    setAllowCustomBotMask(space.allowCustomBotMask);
  }, [space.allowCustomBotMask]);

  const myMasks = useMemo(
    () => (myMasksQuery.data?.status === 200 ? (myMasksQuery.data.data ?? []) : []),
    [myMasksQuery.data],
  );
  const roomMasks = useMemo(
    () => (roomMasksQuery.data?.status === 200 ? (roomMasksQuery.data.data ?? []) : []),
    [roomMasksQuery.data],
  );
  const myCharacters = useMemo(
    () => (myCharactersQuery.data?.status === 200 ? (myCharactersQuery.data.data ?? []) : []),
    [myCharactersQuery.data],
  );

  const { matchedMaskOptions, otherMaskOptions, allMaskOptions } = useMemo(() => {
    const byId = new Map<string, MaskOptionItem>();

    for (const mask of myMasks) {
      const hasMatchingDicemaid = (mask.characters ?? []).some(
        (card) => card.kind === 'dicemaid' && card.ruleId === space.pluginId,
      );
      byId.set(mask.maskId, {
        maskId: mask.maskId,
        name: mask.name,
        avatarCount: mask.avatars?.length ?? 0,
        hasMatchingDicemaid,
      });
    }

    for (const mask of roomMasks) {
      if (mask.kind === 'role' && !byId.has(mask.maskId)) {
        const hasMatchingDicemaid = (mask.characters ?? []).some(
          (card) => card.kind === 'dicemaid' && card.ruleId === space.pluginId,
        );
        byId.set(mask.maskId, {
          maskId: mask.maskId,
          name: mask.name,
          avatarCount: mask.avatars?.length ?? 0,
          hasMatchingDicemaid,
        });
      }
    }

    const all = [...byId.values()];
    return {
      matchedMaskOptions: all.filter((item) => item.hasMatchingDicemaid),
      otherMaskOptions: all.filter((item) => !item.hasMatchingDicemaid),
      allMaskOptions: all,
    };
  }, [myMasks, roomMasks, space.pluginId]);

  const resolvedBoundMaskName = useMemo(() => {
    if (!space.botMaskId) return '';
    const matched = allMaskOptions.find((item) => item.maskId === space.botMaskId);
    if (matched) return matched.name;
    return roomMasks.find((item) => item.maskId === space.botMaskId)?.name ?? '';
  }, [allMaskOptions, roomMasks, space.botMaskId]);

  const selectedOwnerMask = useMemo(
    () => (selectedBotMaskId ? myMasks.find((m) => m.maskId === selectedBotMaskId) : undefined),
    [myMasks, selectedBotMaskId],
  );

  const matchingDicemaidSummary = useMemo(() => {
    if (!selectedOwnerMask) return undefined;
    const candidates = (selectedOwnerMask.characters ?? []).filter(
      (card) => card.kind === 'dicemaid' && card.ruleId === space.pluginId,
    );
    return candidates.find((card) => card.isDefault) ?? candidates[0];
  }, [selectedOwnerMask, space.pluginId]);

  const matchingDicemaidFullCard = useMemo(
    () =>
      matchingDicemaidSummary
        ? myCharacters.find((c) => c.characterId === matchingDicemaidSummary.characterId)
        : undefined,
    [matchingDicemaidSummary, myCharacters],
  );

  const matchingDicemaidStats = useMemo(
    () =>
      matchingDicemaidFullCard
        ? countConfiguredCopywritingKeys(matchingDicemaidFullCard.data)
        : null,
    [matchingDicemaidFullCard],
  );

  const settingsDirty =
    selectedBotMaskId !== (space.botMaskId ?? '') ||
    allowCustomBotMask !== space.allowCustomBotMask;

  const busy = disabled || updateSpaceMutation.isPending || bindMaskCharacterMutation.isPending;

  async function handleSaveSettings() {
    setNotice(null);
    try {
      unwrapApiResponse(
        await updateSpaceMutation.mutateAsync({
          spaceId: space.spaceId,
          data: {
            botMaskId: selectedBotMaskId,
            allowCustomBotMask,
          },
        }),
      );
      await onSpaceUpdated?.();
      setNotice({
        kind: 'success',
        text: '骰娘设置已保存。',
      });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof ApiError ? err.message : '保存骰娘设置失败',
      });
    }
  }

  async function handleBindCreatedDicemaid(created: Character) {
    if (!creatingDicemaidForMask) return;
    setNotice(null);
    try {
      unwrapApiResponse(
        await bindMaskCharacterMutation.mutateAsync({
          maskId: creatingDicemaidForMask.maskId,
          data: {
            characterId: created.characterId,
            isDefault: true,
          },
        }),
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: getListMasksQueryKey() }),
        queryClient.invalidateQueries({ queryKey: getCharactersQueryKey() }),
      ]);
      setNotice({
        kind: 'success',
        text: `已为「${creatingDicemaidForMask.maskName}」创建并挂载 ${space.pluginId} 骰娘文案卡。`,
      });
    } catch (err) {
      setNotice({
        kind: 'error',
        text:
          err instanceof ApiError
            ? `骰娘文案卡已创建，但挂载到面具失败：${err.message}`
            : '骰娘文案卡已创建，但挂载到面具失败',
      });
    }
  }

  if (!isOwner) {
    return (
      <section className="flex flex-col gap-2 border-t border-border-subtle pt-4">
        <div className="flex items-center gap-1.5">
          <Bot className="icon-stroke size-4 text-accent" aria-hidden="true" />
          <p className="text-sm font-medium text-text">骰娘设置</p>
        </div>
        <div className="flex flex-col gap-1 text-xs text-text-muted">
          <p>
            空间默认骰娘：
            <span className="text-text">
              {space.botMaskId
                ? resolvedBoundMaskName || '已绑定自定义面具'
                : '默认（使用插件名，不绑定面具）'}
            </span>
          </p>
          <p>
            角色专属骰娘：
            <span className="text-text">
              {space.allowCustomBotMask
                ? '允许（角色面具可覆盖空间默认骰娘）'
                : '未开启（统一使用空间默认骰娘）'}
            </span>
          </p>
        </div>
      </section>
    );
  }

  const hasUnknownBoundMask =
    Boolean(selectedBotMaskId) &&
    !allMaskOptions.some((option) => option.maskId === selectedBotMaskId);

  return (
    <section className="flex flex-col gap-3.5 border-t border-border-subtle pt-4">
      <div className="flex items-center gap-1.5">
        <Bot className="icon-stroke size-4 text-accent" aria-hidden="true" />
        <p className="text-sm font-medium text-text">骰娘设置</p>
      </div>

      {notice ? (
        <p
          role={notice.kind === 'error' ? 'alert' : 'status'}
          className={
            notice.kind === 'error'
              ? 'rounded-control bg-danger/10 px-3 py-2 text-xs text-danger'
              : 'rounded-control bg-success/10 px-3 py-2 text-xs text-success'
          }
        >
          {notice.text}
        </p>
      ) : null}

      {/* 1. Space default Dice Maid mask */}
      <Field>
        <FieldLabel htmlFor="space-settings-bot-mask">空间默认骰娘面具</FieldLabel>
        <select
          id="space-settings-bot-mask"
          aria-label="空间默认骰娘面具"
          value={selectedBotMaskId}
          onChange={(event) => setSelectedBotMaskId(event.target.value)}
          disabled={busy}
          className="w-full cursor-pointer rounded-control border border-border-subtle bg-surface px-3 py-1.5 text-xs text-text outline-none focus:border-accent"
        >
          <option value="">默认（使用插件名，不绑定面具）</option>
          {hasUnknownBoundMask ? (
            <option value={selectedBotMaskId}>已绑定面具（{selectedBotMaskId}）</option>
          ) : null}
          {matchedMaskOptions.length > 0 ? (
            <optgroup label={`已配 ${space.pluginId} 骰娘卡`}>
              {matchedMaskOptions.map((mask) => (
                <option key={mask.maskId} value={mask.maskId}>
                  {mask.name} · {mask.avatarCount} 差分 · 已配 {space.pluginId} 骰娘卡
                </option>
              ))}
            </optgroup>
          ) : null}
          {otherMaskOptions.length > 0 ? (
            <optgroup label={matchedMaskOptions.length > 0 ? '其他面具' : '可用面具'}>
              {otherMaskOptions.map((mask) => (
                <option key={mask.maskId} value={mask.maskId}>
                  {mask.name} · {mask.avatarCount} 差分
                </option>
              ))}
            </optgroup>
          ) : null}
        </select>
      </Field>

      {/* 2. Allow custom role bot mask toggle */}
      <label className="flex cursor-pointer items-start gap-2.5 rounded-control border border-border-subtle bg-surface-muted/25 px-3 py-2.5">
        <input
          id="space-settings-allow-custom-bot"
          type="checkbox"
          checked={allowCustomBotMask}
          onChange={(event) => setAllowCustomBotMask(event.target.checked)}
          disabled={busy}
          className="mt-0.5 accent-accent"
        />
        <span className="flex flex-col gap-0.5">
          <span className="text-xs font-medium text-text">允许角色面具使用专属骰娘</span>
          <span className="text-2xs text-text-muted">
            开启后，若玩家在面具工作室为其角色设置了专属骰娘面具，该角色触发掷骰时将优先由其专属骰娘回复。
          </span>
        </span>
      </label>

      <div className="flex justify-end">
        <Button
          variant="secondary"
          size="sm"
          disabled={busy || !settingsDirty}
          onClick={() => void handleSaveSettings()}
        >
          {updateSpaceMutation.isPending ? '保存中…' : '保存骰娘设置'}
        </Button>
      </div>

      {/* 3. Current rule Dice Maid copywriting card status & quick editor */}
      {selectedOwnerMask ? (
        <div className="flex flex-col gap-2.5 rounded-card border border-border-subtle bg-surface-muted/30 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-semibold text-text">
                  当前规则骰娘文案卡（{selectedOwnerMask.name}）
                </span>
                <Badge variant="info">{space.pluginId}</Badge>
              </div>
              {matchingDicemaidSummary ? (
                <p className="mt-1 text-xs text-text-muted">
                  已挂载「<span className="text-text">{matchingDicemaidSummary.name}</span>」
                  {matchingDicemaidStats
                    ? matchingDicemaidStats.eventCount > 0
                      ? ` · 已配 ${matchingDicemaidStats.eventCount} 个事件（${matchingDicemaidStats.lineCount} 条台词）`
                      : ' · 暂无自定义台词'
                    : ''}
                </p>
              ) : (
                <p className="mt-1 text-xs text-text-muted">
                  该面具尚未挂载 {space.pluginId}{' '}
                  规则的骰娘文案卡，当前仅使用面具外观与规则默认判定输出。
                </p>
              )}
            </div>

            {matchingDicemaidSummary ? (
              <Button
                size="sm"
                variant="secondary"
                disabled={busy || !matchingDicemaidFullCard}
                onClick={() => {
                  if (matchingDicemaidFullCard) {
                    setEditingDicemaidCard(matchingDicemaidFullCard);
                  }
                }}
              >
                <Pencil className="icon-stroke size-3.5" aria-hidden="true" />
                编辑骰娘文案卡
              </Button>
            ) : (
              <Button
                size="sm"
                variant="secondary"
                disabled={busy}
                onClick={() =>
                  setCreatingDicemaidForMask({
                    maskId: selectedOwnerMask.maskId,
                    maskName: selectedOwnerMask.name,
                  })
                }
              >
                <Plus className="icon-stroke size-3.5" aria-hidden="true" />
                为此面具新建本规则骰娘卡
              </Button>
            )}
          </div>
        </div>
      ) : null}

      {/* 4. House rule independence tip */}
      <p className="text-2xs text-text-muted">
        提示：房规设置（如 <code className="font-mono text-text">.setcoc</code>{' '}
        等规则指令）属于空间级规则配置，独立于骰娘面具与文案卡存储；切换骰娘不会重置房规或角色卡数据。
      </p>

      {editingDicemaidCard ? (
        <CharacterEditorDialog
          initial={editingDicemaidCard}
          onSaved={async () => {
            await Promise.all([
              queryClient.invalidateQueries({ queryKey: getCharactersQueryKey() }),
              queryClient.invalidateQueries({ queryKey: getListMasksQueryKey() }),
            ]);
            setNotice({ kind: 'success', text: '骰娘文案卡已更新，所有房间即时生效。' });
          }}
          onClose={() => setEditingDicemaidCard(null)}
        />
      ) : null}

      {creatingDicemaidForMask ? (
        <CharacterEditorDialog
          kind={CharacterInputKind.dicemaid}
          defaultRuleId={space.pluginId}
          lockRuleId
          defaultName={`${creatingDicemaidForMask.maskName} · ${space.pluginId} 骰娘文案`}
          onCreated={handleBindCreatedDicemaid}
          onClose={() => setCreatingDicemaidForMask(null)}
        />
      ) : null}
    </section>
  );
}
