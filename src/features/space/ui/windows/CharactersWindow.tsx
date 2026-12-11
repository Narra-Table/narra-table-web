import { Link } from '@tanstack/react-router';
import { FileSpreadsheet, Plus, ShieldCheck, Trash2, UserCheck } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useCharacters, useImportCharacter, useRemoveRoomCharacter } from '@/api';
import type { Room, RoomCharacter } from '@/api/model';
import { AutoHideScrollArea } from '@/components/ui/auto-hide-scroll-area';
import { useMediaSource } from '@/features/resources';
import { ApiError, unwrapApiResponse } from '@/lib/apiClient';
import { useRoomRealtime } from '@/lib/realtimeClient';

function CharacterAvatar({ char }: { char: RoomCharacter }) {
  const media = useMediaSource(
    char.presentation.avatarMedia ??
      (char.presentation.avatar ? { kind: 'external', url: char.presentation.avatar } : undefined),
  );
  return (
    <div className="grid size-10 shrink-0 place-items-center overflow-hidden border border-border-subtle bg-surface-muted text-sm font-semibold text-text">
      {media.url ? (
        <img src={media.url} alt="" className="size-full object-cover" />
      ) : (
        (char.presentation.name || '角').slice(0, 1)
      )}
    </div>
  );
}

export function CharactersWindow({
  room,
  spacePluginId,
  frozen = false,
  query = '',
  onOpenRuleWindow,
  onJoinRoom,
}: {
  room?: Room;
  spacePluginId?: string;
  frozen?: boolean;
  query?: string;
  onOpenRuleWindow: () => void;
  onJoinRoom: (roomId: string) => Promise<void>;
}) {
  const { state: realtime } = useRoomRealtime(room?.roomId, Boolean(room?.joined));
  const personalQuery = useCharacters();
  const importMutation = useImportCharacter();
  const removeMutation = useRemoveRoomCharacter();

  const [selectedSourceId, setSelectedSourceId] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);

  const personalCharacters = useMemo(() => {
    const all = personalQuery.data?.status === 200 ? (personalQuery.data.data ?? []) : [];
    if (!spacePluginId) return all;
    const matched = all.filter((c) => c.ruleId === spacePluginId);
    return matched.length > 0 ? matched : all;
  }, [personalQuery.data, spacePluginId]);

  const visibleCharacters = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    if (!needle) return realtime.characters;
    return realtime.characters.filter(
      (c) =>
        c.presentation.name.toLocaleLowerCase().includes(needle) ||
        c.ruleId.toLocaleLowerCase().includes(needle),
    );
  }, [query, realtime.characters]);

  if (!room) {
    return (
      <div className="grid min-h-0 flex-1 place-items-center bg-app-bg p-6 text-sm text-text-muted">
        请先选择一个房间。
      </div>
    );
  }

  if (!room.joined) {
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 bg-app-bg p-6 text-center">
        <p className="text-sm text-text-muted">加入「{room.name}」后可查看并导入房间角色副本。</p>
        <button
          type="button"
          disabled={joining}
          onClick={() => {
            setJoining(true);
            void onJoinRoom(room.roomId).finally(() => setJoining(false));
          }}
          className="cursor-pointer bg-accent px-4 py-2 text-xs font-semibold text-accent-text hover:brightness-110 disabled:opacity-50"
        >
          {joining ? '正在加入…' : '加入房间'}
        </button>
      </div>
    );
  }

  const effectiveSourceId =
    selectedSourceId && personalCharacters.some((c) => c.characterId === selectedSourceId)
      ? selectedSourceId
      : (personalCharacters[0]?.characterId ?? '');

  async function handleImport() {
    if (!room || !effectiveSourceId || frozen) return;
    setNotice(null);
    try {
      unwrapApiResponse(
        await importMutation.mutateAsync({
          roomId: room.roomId,
          data: {
            characterId: effectiveSourceId,
            clientOperationId: crypto.randomUUID(),
          },
        }),
      );
    } catch (err) {
      setNotice(err instanceof ApiError ? err.message : '导入角色失败');
    }
  }

  async function handleRemove(roomCharacterId: string) {
    if (!room || frozen) return;
    setNotice(null);
    try {
      unwrapApiResponse(
        await removeMutation.mutateAsync({
          roomId: room.roomId,
          roomCharacterId,
        }),
      );
    } catch (err) {
      setNotice(err instanceof ApiError ? err.message : '移出角色失败');
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-app-bg">
      <div className="flex flex-col gap-2 border-b border-border-subtle bg-surface p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-text">
            当前房间：{room.name}（{realtime.characters.length} 名角色）
          </span>
          <button
            type="button"
            onClick={onOpenRuleWindow}
            className="inline-flex cursor-pointer items-center gap-1 border border-border px-2.5 py-1 text-xs font-medium text-accent hover:bg-surface-muted"
          >
            <FileSpreadsheet className="icon-stroke size-3.5" />
            打开规则人物卡窗口
          </button>
        </div>

        {!frozen ? (
          personalCharacters.length > 0 ? (
            <div className="flex items-center gap-2">
              <select
                aria-label="选择导入角色"
                value={effectiveSourceId}
                onChange={(e) => setSelectedSourceId(e.target.value)}
                className="min-w-0 flex-1 border border-border bg-app-bg px-2.5 py-1.5 text-xs text-text outline-none focus:border-accent"
              >
                {personalCharacters.map((c) => (
                  <option key={c.characterId} value={c.characterId}>
                    {c.presentation.name}（{c.ruleId}）
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={importMutation.isPending || !effectiveSourceId}
                onClick={() => void handleImport()}
                className="inline-flex shrink-0 cursor-pointer items-center gap-1 bg-accent px-3 py-1.5 text-xs font-semibold text-accent-text hover:brightness-110 disabled:opacity-50"
              >
                <Plus className="icon-stroke size-3.5" />
                {importMutation.isPending ? '导入中…' : '导入房间副本'}
              </button>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2 border border-dashed border-border px-3 py-2 text-xs text-text-muted">
              <span>个人角色库暂无可用角色模板</span>
              <Link to="/characters" className="font-medium text-accent hover:underline">
                前往创建角色 →
              </Link>
            </div>
          )
        ) : null}

        {notice ? <p className="text-xs text-danger">{notice}</p> : null}
      </div>

      <AutoHideScrollArea>
        <ul className="flex flex-col gap-2 p-3">
          {visibleCharacters.length === 0 ? (
            <li className="grid min-h-24 place-items-center text-xs text-text-muted">
              {query.trim() ? '没有匹配的房间角色' : '房间内尚未导入角色副本'}
            </li>
          ) : (
            visibleCharacters.map((char) => (
              <li
                key={char.roomCharacterId}
                className="flex items-center gap-3 border border-border-subtle bg-surface p-3"
              >
                <CharacterAvatar char={char} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="truncate text-sm font-semibold text-text">
                      {char.presentation.name}
                    </span>
                    <span className="border border-border-subtle bg-surface-muted px-1.5 py-0.5 text-2xs text-text-muted">
                      {char.ruleId} · rev {char.revision}
                    </span>
                    {char.canPresent ? (
                      <span className="inline-flex items-center gap-0.5 bg-accent/15 px-1.5 py-0.5 text-2xs font-medium text-accent">
                        <UserCheck className="icon-stroke size-3" />
                        可扮演
                      </span>
                    ) : null}
                    {char.canAct ? (
                      <span className="inline-flex items-center gap-0.5 bg-success/15 px-1.5 py-0.5 text-2xs font-medium text-success">
                        <ShieldCheck className="icon-stroke size-3" />
                        可操控
                      </span>
                    ) : null}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={onOpenRuleWindow}
                    className="cursor-pointer border border-border-subtle px-2 py-1 text-xs text-text hover:bg-surface-muted"
                  >
                    人物卡
                  </button>
                  {char.canAct && !frozen ? (
                    <button
                      type="button"
                      aria-label={`移出角色 ${char.presentation.name}`}
                      disabled={removeMutation.isPending}
                      onClick={() => void handleRemove(char.roomCharacterId)}
                      className="cursor-pointer p-1 text-text-muted hover:text-danger disabled:opacity-50"
                    >
                      <Trash2 className="icon-stroke size-4" />
                    </button>
                  ) : null}
                </div>
              </li>
            ))
          )}
        </ul>
      </AutoHideScrollArea>
    </div>
  );
}
