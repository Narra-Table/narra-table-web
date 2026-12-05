import { useQueryClient } from '@tanstack/react-query';
import { Copy, Pencil, Plus, Trash2, User } from 'lucide-react';
import { useState } from 'react';
import {
  createCharacter,
  deleteCharacter,
  getCharactersQueryKey,
  useCharacters,
  type charactersResponseSuccess,
} from '@/api';
import type { Character } from '@/api/model';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { useMediaSource, type MediaSource } from '@/features/resources';
import { ApiError, unwrapApiResponse } from '@/lib/apiClient';
import { isPlainJsonObject } from '../model/characterData';
import { CharacterEditorDialog } from './CharacterEditorDialog';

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
  const fieldCount = isPlainJsonObject(character.data) ? Object.keys(character.data).length : 0;

  return (
    <article className="flex flex-col justify-between border border-border-subtle bg-surface p-4 transition-colors hover:border-border">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <Avatar className="size-12 shrink-0 border border-border">
            {avatarSrc ? <AvatarImage src={avatarSrc} alt={character.presentation.name} /> : null}
            <AvatarFallback className="text-base font-semibold text-accent">
              {(character.presentation.name || '角').slice(0, 1)}
            </AvatarFallback>
          </Avatar>
          <div className="min-w-0">
            <h2 className="truncate text-lg font-semibold text-text">
              {character.presentation.name}
            </h2>
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-text-muted">
              <Badge>{character.ruleId}</Badge>
              <span>rev {character.revision}</span>
              <span>· {fieldCount > 0 ? `${fieldCount} 项规则字段` : '空规则数据'}</span>
            </div>
          </div>
        </div>
      </div>

      <div className="mt-4 flex items-center justify-end gap-2 border-t border-border-subtle pt-3">
        <button
          type="button"
          disabled={busy}
          onClick={onEdit}
          className="inline-flex cursor-pointer items-center gap-1 px-2.5 py-1 text-xs text-text hover:bg-surface-muted hover:text-accent disabled:opacity-50"
        >
          <Pencil className="icon-stroke size-3.5" />
          编辑
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={onDuplicate}
          className="inline-flex cursor-pointer items-center gap-1 px-2.5 py-1 text-xs text-text hover:bg-surface-muted hover:text-accent disabled:opacity-50"
        >
          <Copy className="icon-stroke size-3.5" />
          复制
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={onDelete}
          className="inline-flex cursor-pointer items-center gap-1 px-2.5 py-1 text-xs text-text-muted hover:bg-danger/10 hover:text-danger disabled:opacity-50"
        >
          <Trash2 className="icon-stroke size-3.5" />
          删除
        </button>
      </div>
    </article>
  );
}

export function CharactersPage() {
  const queryClient = useQueryClient();
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<Character | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const { data: characters = [], isLoading } = useCharacters({
    query: {
      select: (res) => (res as charactersResponseSuccess).data ?? [],
    },
  });

  async function handleDuplicate(char: Character) {
    setBusyId(char.characterId);
    setError(null);
    try {
      unwrapApiResponse(
        await createCharacter({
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
      await queryClient.invalidateQueries({ queryKey: getCharactersQueryKey() });
    } catch (err) {
      setError(err instanceof ApiError ? `删除失败：${err.message}` : '删除角色失败');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="scroll-subtle-native-hidden flex-1 overflow-y-auto p-8">
      <div className="mb-8 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-text">我的角色库</h1>
          <p className="mt-1 text-sm text-text-muted">
            管理跨房间复用的个人角色原件；导入房间后生成独立副本，具体规则数据由房间内插件窗口或指令维护
          </p>
        </div>

        <button
          type="button"
          onClick={() => setCreating(true)}
          className="flex cursor-pointer items-center gap-1.5 rounded-card bg-accent px-5 py-2.5 text-sm font-semibold text-accent-text shadow-lg transition-all hover:opacity-90 active:scale-95"
        >
          <Plus className="icon-stroke size-4" />
          新建角色
        </button>
      </div>

      {error ? (
        <div
          role="alert"
          className="mb-4 border border-danger/40 bg-danger/10 px-4 py-2 text-sm text-danger"
        >
          {error}
        </div>
      ) : null}

      {isLoading ? (
        <p className="text-sm text-text-muted">正在加载角色库...</p>
      ) : characters.length === 0 ? (
        <div className="mt-20 flex flex-col items-center justify-center gap-2 text-text-muted">
          <User className="icon-stroke size-10 text-accent/60" />
          <p className="text-base text-text">还没有任何角色</p>
          <p className="text-sm">点击右上角「新建角色」，选择规则系统并设置角色名称与头像</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {characters.map((char) => (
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

      {creating ? <CharacterEditorDialog onClose={() => setCreating(false)} /> : null}
      {editing ? (
        <CharacterEditorDialog initial={editing} onClose={() => setEditing(null)} />
      ) : null}
    </div>
  );
}
