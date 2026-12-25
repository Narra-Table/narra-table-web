import { useQueryClient } from '@tanstack/react-query';
import { Bot, Copy, Drama, FileSpreadsheet, Pencil, Plus, Trash2, User } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  createCharacter,
  deleteCharacter,
  getCharactersQueryKey,
  getListMasksQueryKey,
  useBindMaskCharacter,
  useCharacters,
  type charactersResponseSuccess,
} from '@/api';
import { CharacterInputKind, CharacterKind, type Character, type Mask } from '@/api/model';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { useMediaSource, type MediaSource } from '@/features/resources';
import { ApiError, unwrapApiResponse } from '@/lib/apiClient';
import { cn } from '@/lib/classNames';
import { countConfiguredCopywritingKeys, normalizeDicemaidData } from '../lib/dicemaidCopywriting';
import { isPlainJsonObject } from '../model/characterData';
import { CharacterEditorDialog } from './CharacterEditorDialog';
import { MaskStudio } from './MaskStudio';

function CharacterCardItem({
  character,
  busy,
  onEdit,
  onDuplicate,
  onDelete,
}: {
  character: Character;
  busy: boolean;
  onEdit: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  const source: MediaSource | undefined =
    character.presentation.avatarMedia ??
    (character.presentation.avatar
      ? { kind: 'external', url: character.presentation.avatar }
      : undefined);
  const media = useMediaSource(source);
  const avatarSrc = media.url;

  const isDicemaid = character.kind === CharacterKind.dicemaid;
  const fieldCount = isPlainJsonObject(character.data) ? Object.keys(character.data).length : 0;
  const dicemaidStats = isDicemaid ? countConfiguredCopywritingKeys(character.data) : null;
  const dicemaidDescription = isDicemaid
    ? normalizeDicemaidData(character.data).description.trim()
    : '';

  return (
    <article className="flex flex-col justify-between rounded-card border border-border-subtle bg-surface p-4 transition-colors hover:border-border">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <Avatar className="size-12 shrink-0 rounded-full">
            {avatarSrc ? <AvatarImage src={avatarSrc} alt={character.presentation.name} /> : null}
            <AvatarFallback className="rounded-full bg-surface-muted text-base font-semibold text-accent">
              {(character.presentation.name || (isDicemaid ? '骰' : '角')).slice(0, 1)}
            </AvatarFallback>
          </Avatar>
          <div className="min-w-0">
            <h2 className="truncate text-lg font-semibold text-text">
              {character.presentation.name}
            </h2>
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-text-muted">
              <Badge>{character.ruleId}</Badge>
              {isDicemaid ? <Badge variant="info">骰娘卡</Badge> : null}
              <span>rev {character.revision}</span>
              {isDicemaid && dicemaidStats ? (
                <span>
                  ·{' '}
                  {dicemaidStats.eventCount > 0
                    ? `${dicemaidStats.eventCount} 个事件 / ${dicemaidStats.lineCount} 条台词`
                    : '暂无自定义台词'}
                </span>
              ) : (
                <span>· {fieldCount > 0 ? `${fieldCount} 项规则字段` : '空规则数据'}</span>
              )}
            </div>
            {dicemaidDescription ? (
              <p className="mt-1.5 line-clamp-2 text-xs text-text-muted">{dicemaidDescription}</p>
            ) : null}
          </div>
        </div>
      </div>

      <div className="mt-4 flex items-center justify-end gap-1.5 border-t border-border-subtle pt-3">
        <button
          type="button"
          disabled={busy}
          onClick={onEdit}
          className="inline-flex cursor-pointer items-center gap-1 rounded-control px-2.5 py-1.5 text-xs font-medium text-text transition-colors hover:bg-surface-muted hover:text-accent disabled:opacity-50"
        >
          <Pencil className="icon-stroke size-3.5" aria-hidden="true" />
          编辑
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={onDuplicate}
          className="inline-flex cursor-pointer items-center gap-1 rounded-control px-2.5 py-1.5 text-xs font-medium text-text transition-colors hover:bg-surface-muted hover:text-accent disabled:opacity-50"
        >
          <Copy className="icon-stroke size-3.5" aria-hidden="true" />
          复制
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={onDelete}
          className="inline-flex cursor-pointer items-center gap-1 rounded-control px-2.5 py-1.5 text-xs font-medium text-text-muted transition-colors hover:bg-danger/10 hover:text-danger disabled:opacity-50"
        >
          <Trash2 className="icon-stroke size-3.5" aria-hidden="true" />
          删除
        </button>
      </div>
    </article>
  );
}

export function CharactersPage() {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<'masks' | 'characters' | 'dicemaid'>('masks');
  const [creatingKind, setCreatingKind] = useState<CharacterInputKind | null>(null);
  const [creatingForMask, setCreatingForMask] = useState<{
    mask: Mask;
    kind: CharacterInputKind;
  } | null>(null);
  const [editing, setEditing] = useState<Character | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const bindMaskCharacterMutation = useBindMaskCharacter();

  const { data: characters = [], isLoading } = useCharacters({
    query: {
      select: (res) => (res as charactersResponseSuccess).data ?? [],
    },
  });

  const normalCharacters = useMemo(
    () => characters.filter((c) => c.kind !== CharacterKind.dicemaid),
    [characters],
  );
  const dicemaidCharacters = useMemo(
    () => characters.filter((c) => c.kind === CharacterKind.dicemaid),
    [characters],
  );

  async function handleBindCreatedCharacter(created: Character) {
    if (!creatingForMask) return;
    setError(null);
    const sameKindExisting = (creatingForMask.mask.characters ?? []).filter(
      (card) => (card.kind === 'dicemaid') === (created.kind === CharacterKind.dicemaid),
    );
    try {
      unwrapApiResponse(
        await bindMaskCharacterMutation.mutateAsync({
          maskId: creatingForMask.mask.maskId,
          data: {
            characterId: created.characterId,
            isDefault: sameKindExisting.length === 0,
          },
        }),
      );
      await queryClient.invalidateQueries({ queryKey: getListMasksQueryKey() });
    } catch (err) {
      setError(
        err instanceof ApiError
          ? `角色卡已创建，但挂载到面具失败：${err.message}`
          : '角色卡已创建，但挂载到面具失败',
      );
    }
  }

  async function handleDuplicate(char: Character) {
    setBusyId(char.characterId);
    setError(null);
    try {
      unwrapApiResponse(
        await createCharacter({
          kind: char.kind,
          ruleId: char.ruleId,
          presentation: { ...char.presentation },
          data: char.data,
        }),
      );
      await queryClient.invalidateQueries({ queryKey: getCharactersQueryKey() });
    } catch (err) {
      setError(err instanceof ApiError ? `复制失败：${err.message}` : '复制角色失败');
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(char: Character) {
    setBusyId(char.characterId);
    setError(null);
    try {
      unwrapApiResponse(await deleteCharacter(char.characterId));
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: getCharactersQueryKey() }),
        queryClient.invalidateQueries({ queryKey: getListMasksQueryKey() }),
      ]);
    } catch (err) {
      setError(err instanceof ApiError ? `删除失败：${err.message}` : '删除角色失败');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="scroll-subtle-native-hidden flex-1 overflow-y-auto p-6 md:p-8">
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-text">面具与角色卡</h1>
          <p className="mt-1 text-sm text-text-muted">
            以共用面具管理对外扮演与骰娘外观，并分别维护普通角色卡数据与按规则划分的骰娘文案卡
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div
            role="tablist"
            aria-label="资产视图切换"
            className="inline-flex items-center gap-0.5 rounded-control bg-surface-muted/70 p-0.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'masks'}
              onClick={() => setActiveTab('masks')}
              className={cn(
                'inline-flex cursor-pointer items-center gap-1.5 rounded-sm px-3 py-1.5 text-sm font-medium transition-colors',
                activeTab === 'masks'
                  ? 'bg-surface text-accent'
                  : 'text-text-muted hover:text-text',
              )}
            >
              <Drama className="icon-stroke size-4" aria-hidden="true" />
              我的面具
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'characters'}
              onClick={() => setActiveTab('characters')}
              className={cn(
                'inline-flex cursor-pointer items-center gap-1.5 rounded-sm px-3 py-1.5 text-sm font-medium transition-colors',
                activeTab === 'characters'
                  ? 'bg-surface text-accent'
                  : 'text-text-muted hover:text-text',
              )}
            >
              <FileSpreadsheet className="icon-stroke size-4" aria-hidden="true" />
              普通角色卡（{normalCharacters.length}）
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'dicemaid'}
              onClick={() => setActiveTab('dicemaid')}
              className={cn(
                'inline-flex cursor-pointer items-center gap-1.5 rounded-sm px-3 py-1.5 text-sm font-medium transition-colors',
                activeTab === 'dicemaid'
                  ? 'bg-surface text-accent'
                  : 'text-text-muted hover:text-text',
              )}
            >
              <Bot className="icon-stroke size-4" aria-hidden="true" />
              骰娘角色卡（{dicemaidCharacters.length}）
            </button>
          </div>

          {activeTab === 'characters' ? (
            <button
              type="button"
              onClick={() => setCreatingKind(CharacterInputKind.character)}
              className="flex cursor-pointer items-center gap-1.5 rounded-control bg-accent px-4 py-2 text-sm font-semibold text-accent-text transition-opacity hover:opacity-90"
            >
              <Plus className="icon-stroke size-4" aria-hidden="true" />
              新建角色
            </button>
          ) : null}

          {activeTab === 'dicemaid' ? (
            <button
              type="button"
              onClick={() => setCreatingKind(CharacterInputKind.dicemaid)}
              className="flex cursor-pointer items-center gap-1.5 rounded-control bg-accent px-4 py-2 text-sm font-semibold text-accent-text transition-opacity hover:opacity-90"
            >
              <Plus className="icon-stroke size-4" aria-hidden="true" />
              新建骰娘角色卡
            </button>
          ) : null}
        </div>
      </div>

      {error ? (
        <div
          role="alert"
          className="mb-4 rounded-control bg-danger/10 px-4 py-2.5 text-sm text-danger"
        >
          {error}
        </div>
      ) : null}

      {activeTab === 'masks' ? (
        <MaskStudio
          characters={characters}
          onEditCharacter={setEditing}
          onCreateAndBindCharacter={(mask, kind) => setCreatingForMask({ mask, kind })}
        />
      ) : activeTab === 'characters' ? (
        isLoading ? (
          <p className="text-sm text-text-muted">正在加载角色卡...</p>
        ) : normalCharacters.length === 0 ? (
          <div className="mt-20 flex flex-col items-center justify-center gap-2 text-text-muted">
            <User className="icon-stroke size-10 text-accent/60" aria-hidden="true" />
            <p className="text-base text-text">还没有任何普通角色卡数据</p>
            <p className="text-sm">点击右上角「新建角色」，选择规则系统并设置角色名称与属性</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {normalCharacters.map((char) => (
              <CharacterCardItem
                key={char.characterId}
                character={char}
                busy={busyId === char.characterId}
                onEdit={() => setEditing(char)}
                onDuplicate={() => void handleDuplicate(char)}
                onDelete={() => void handleDelete(char)}
              />
            ))}
          </div>
        )
      ) : isLoading ? (
        <p className="text-sm text-text-muted">正在加载骰娘角色卡...</p>
      ) : dicemaidCharacters.length === 0 ? (
        <div className="mt-20 flex flex-col items-center justify-center gap-2 text-center text-text-muted">
          <Bot className="icon-stroke size-10 text-accent/60" aria-hidden="true" />
          <p className="text-base text-text">还没有任何骰娘角色卡</p>
          <p className="max-w-md text-sm">
            骰娘角色卡用于保存各规则系统的自定义台词文案池，可挂载到任意共用面具上并在空间设置或角色专属骰娘中启用。
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {dicemaidCharacters.map((char) => (
            <CharacterCardItem
              key={char.characterId}
              character={char}
              busy={busyId === char.characterId}
              onEdit={() => setEditing(char)}
              onDuplicate={() => void handleDuplicate(char)}
              onDelete={() => void handleDelete(char)}
            />
          ))}
        </div>
      )}

      {creatingKind ? (
        <CharacterEditorDialog kind={creatingKind} onClose={() => setCreatingKind(null)} />
      ) : null}
      {creatingForMask ? (
        <CharacterEditorDialog
          kind={creatingForMask.kind}
          defaultName={
            creatingForMask.kind === CharacterInputKind.dicemaid
              ? `${creatingForMask.mask.name} · 骰娘文案`
              : creatingForMask.mask.name
          }
          onCreated={handleBindCreatedCharacter}
          onClose={() => setCreatingForMask(null)}
        />
      ) : null}
      {editing ? (
        <CharacterEditorDialog
          initial={editing}
          onSaved={async () => {
            await queryClient.invalidateQueries({ queryKey: getListMasksQueryKey() });
          }}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </div>
  );
}
