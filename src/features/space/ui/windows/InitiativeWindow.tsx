import { useQueryClient } from '@tanstack/react-query';
import {
  ChevronLeft,
  ChevronRight,
  Drama,
  Minus,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Swords,
  Trash2,
} from 'lucide-react';
import { useMemo, useState, type FormEvent, type KeyboardEvent } from 'react';
import { getListRoomStatesQueryKey, useListRoomStates, usePutRoomState, useRoomMasks } from '@/api';
import type { Room } from '@/api/model';
import { AutoHideScrollArea } from '@/components/ui/auto-hide-scroll-area';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { ActionTooltip } from '@/components/ui/tooltip';
import { ApiError, unwrapApiResponse } from '@/lib/apiClient';
import { cn } from '@/lib/classNames';
import { useRoomRealtime } from '@/lib/realtimeClient';
import {
  createClientId,
  extractRealtimeRoomStates,
  INITIATIVE_STATE_KEY,
  parseInitiativeData,
  resolveLatestRoomState,
  sortInitiativeEntries,
  TABLETOP_NAMESPACE,
  type InitiativeEntry,
  type InitiativeStateData,
} from '../../lib/tabletopState';

type Notice = { kind: 'success' | 'error'; text: string };
type PendingConfirm = { kind: 'resetRounds' } | { kind: 'deleteEntry'; entry: InitiativeEntry };

export function InitiativeWindow({
  room,
  readOnly = false,
  onJoinRoom,
}: {
  room?: Room;
  readOnly?: boolean;
  onJoinRoom: (roomId: string) => Promise<void>;
}) {
  const queryClient = useQueryClient();
  const roomId = room?.roomId ?? '';
  const joined = Boolean(room?.joined);

  const realtime = useRoomRealtime(roomId, joined);
  const statesQuery = useListRoomStates(roomId, {
    query: { enabled: Boolean(roomId && joined) },
  });
  const masksQuery = useRoomMasks(roomId, {
    query: { enabled: Boolean(roomId && joined) },
  });
  const putRoomStateMutation = usePutRoomState();

  const [joining, setJoining] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [addFormExpanded, setAddFormExpanded] = useState<boolean | null>(null);
  const [newName, setNewName] = useState('');
  const [newValue, setNewValue] = useState('10');
  const [newNote, setNewNote] = useState('');

  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editValue, setEditValue] = useState('0');
  const [editNote, setEditNote] = useState('');

  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);

  const queryStates = useMemo(
    () => (statesQuery.data?.status === 200 ? (statesQuery.data.data ?? []) : []),
    [statesQuery.data],
  );
  const realtimeStates = extractRealtimeRoomStates(realtime.state);
  const currentRoomState = useMemo(
    () =>
      resolveLatestRoomState(realtimeStates, queryStates, TABLETOP_NAMESPACE, INITIATIVE_STATE_KEY),
    [queryStates, realtimeStates],
  );

  const initiative = useMemo(
    () => parseInitiativeData(currentRoomState?.data),
    [currentRoomState?.data],
  );

  const roomMasks = useMemo(
    () => (masksQuery.data?.status === 200 ? (masksQuery.data.data ?? []) : []),
    [masksQuery.data],
  );

  const busy = putRoomStateMutation.isPending;
  const isAddFormOpen = addFormExpanded ?? initiative.entries.length === 0;

  if (!room) {
    return (
      <div className="grid min-h-0 flex-1 place-items-center bg-surface p-6 text-sm text-text-muted">
        暂无可用房间。
      </div>
    );
  }

  if (!room.joined) {
    return (
      <div className="grid min-h-0 flex-1 place-items-center bg-surface p-6">
        <div className="flex max-w-sm flex-col items-center gap-3 text-center">
          <Swords className="icon-stroke size-8 text-accent" aria-hidden="true" />
          <p className="text-sm font-medium text-text">尚未加入房间「{room.name}」</p>
          <Button
            size="sm"
            disabled={joining}
            onClick={() => {
              setJoining(true);
              void onJoinRoom(room.roomId).finally(() => setJoining(false));
            }}
          >
            {joining ? '加入中…' : '加入房间'}
          </Button>
        </div>
      </div>
    );
  }

  async function commitInitiative(
    nextData: InitiativeStateData,
    preserveActiveEntryId?: string,
  ): Promise<boolean> {
    if (!room) return false;
    const sorted = sortInitiativeEntries(nextData.entries);
    let nextActiveIndex = nextData.activeIndex;
    if (preserveActiveEntryId) {
      const idx = sorted.findIndex((entry) => entry.id === preserveActiveEntryId);
      if (idx >= 0) nextActiveIndex = idx;
    }
    const normalized: InitiativeStateData = {
      round: Math.max(1, Math.floor(nextData.round)),
      activeIndex:
        sorted.length === 0 ? 0 : Math.min(Math.max(0, nextActiveIndex), sorted.length - 1),
      entries: sorted,
    };

    setNotice(null);
    try {
      unwrapApiResponse(
        await putRoomStateMutation.mutateAsync({
          roomId: room.roomId,
          namespace: TABLETOP_NAMESPACE,
          stateKey: INITIATIVE_STATE_KEY,
          data: {
            ...(currentRoomState?.revision ? { expectedRevision: currentRoomState.revision } : {}),
            data: normalized,
          },
        }),
      );
      await queryClient.invalidateQueries({ queryKey: getListRoomStatesQueryKey(room.roomId) });
      return true;
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        await queryClient.invalidateQueries({ queryKey: getListRoomStatesQueryKey(room.roomId) });
        setNotice({
          kind: 'error',
          text: '先攻表已被其他成员更新，已自动刷新最新状态，请重试。',
        });
        return false;
      }
      setNotice({
        kind: 'error',
        text: err instanceof ApiError ? err.message : '更新先攻表失败',
      });
      return false;
    }
  }

  async function handleNextTurn() {
    if (initiative.entries.length === 0) return;
    const atLast = initiative.activeIndex + 1 >= initiative.entries.length;
    await commitInitiative({
      ...initiative,
      round: atLast ? initiative.round + 1 : initiative.round,
      activeIndex: atLast ? 0 : initiative.activeIndex + 1,
    });
  }

  async function handlePrevTurn() {
    if (initiative.entries.length === 0) return;
    if (initiative.activeIndex > 0) {
      await commitInitiative({
        ...initiative,
        activeIndex: initiative.activeIndex - 1,
      });
    } else if (initiative.round > 1) {
      await commitInitiative({
        ...initiative,
        round: initiative.round - 1,
        activeIndex: initiative.entries.length - 1,
      });
    }
  }

  async function handleAddEntry(event: FormEvent) {
    event.preventDefault();
    const name = newName.trim();
    if (!name) return;
    const parsedValue = Number(newValue);
    const value = Number.isFinite(parsedValue) ? parsedValue : 0;
    const note = newNote.trim();
    const currentActiveId = initiative.entries[initiative.activeIndex]?.id;
    const ok = await commitInitiative(
      {
        ...initiative,
        entries: [
          ...initiative.entries,
          {
            id: createClientId('init'),
            name,
            value,
            ...(note ? { note } : {}),
          },
        ],
      },
      currentActiveId,
    );
    if (ok) {
      setNewName('');
      setNewValue('10');
      setNewNote('');
    }
  }

  async function handleImportMasks() {
    if (roomMasks.length === 0) {
      setNotice({ kind: 'error', text: '当前房间暂无角色面具可导入。' });
      return;
    }
    const existingMaskIds = new Set(
      initiative.entries.map((entry) => entry.maskId).filter(Boolean),
    );
    const existingNames = new Set(initiative.entries.map((entry) => entry.name));
    const additions: InitiativeEntry[] = [];
    for (const mask of roomMasks) {
      if (existingMaskIds.has(mask.maskId) || existingNames.has(mask.name)) continue;
      additions.push({
        id: createClientId('init'),
        name: mask.name,
        value: 0,
        maskId: mask.maskId,
      });
    }
    if (additions.length === 0) {
      setNotice({ kind: 'success', text: '房间内所有角色面具均已在先攻表中。' });
      return;
    }
    const currentActiveId = initiative.entries[initiative.activeIndex]?.id;
    const ok = await commitInitiative(
      {
        ...initiative,
        entries: [...initiative.entries, ...additions],
      },
      currentActiveId,
    );
    if (ok) {
      setNotice({ kind: 'success', text: `已导入 ${additions.length} 个房间面具。` });
    }
  }

  async function handleAdjustValue(entry: InitiativeEntry, delta: number) {
    const currentActiveId = initiative.entries[initiative.activeIndex]?.id;
    await commitInitiative(
      {
        ...initiative,
        entries: initiative.entries.map((item) =>
          item.id === entry.id ? { ...item, value: item.value + delta } : item,
        ),
      },
      currentActiveId,
    );
  }

  function startEditEntry(entry: InitiativeEntry) {
    setEditingEntryId(entry.id);
    setEditName(entry.name);
    setEditValue(String(entry.value));
    setEditNote(entry.note ?? '');
  }

  async function handleSaveEdit(entryId: string) {
    const name = editName.trim();
    if (!name) return;
    const parsed = Number(editValue);
    const value = Number.isFinite(parsed) ? parsed : 0;
    const note = editNote.trim();
    const currentActiveId = initiative.entries[initiative.activeIndex]?.id;
    const ok = await commitInitiative(
      {
        ...initiative,
        entries: initiative.entries.map((item) =>
          item.id === entryId
            ? {
                ...item,
                name,
                value,
                ...(note ? { note } : { note: undefined }),
              }
            : item,
        ),
      },
      currentActiveId,
    );
    if (ok) {
      setEditingEntryId(null);
    }
  }

  function handleEditKeyDown(event: KeyboardEvent<HTMLInputElement>, entryId: string) {
    if (event.key === 'Enter') {
      event.preventDefault();
      void handleSaveEdit(entryId);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      setEditingEntryId(null);
    }
  }

  async function handleSetActive(index: number) {
    await commitInitiative({
      ...initiative,
      activeIndex: index,
    });
  }

  async function handleConfirmAction() {
    if (!pendingConfirm) return;
    setConfirmError(null);
    if (pendingConfirm.kind === 'resetRounds') {
      const ok = await commitInitiative({
        ...initiative,
        round: 1,
        activeIndex: 0,
      });
      if (ok) {
        setPendingConfirm(null);
      } else {
        setConfirmError('重置回合失败，请重试。');
      }
      return;
    }

    const entryId = pendingConfirm.entry.id;
    const currentActiveId = initiative.entries[initiative.activeIndex]?.id;
    const preserveId = currentActiveId === entryId ? undefined : currentActiveId;
    const ok = await commitInitiative(
      {
        ...initiative,
        entries: initiative.entries.filter((item) => item.id !== entryId),
      },
      preserveId,
    );
    if (ok) {
      setPendingConfirm(null);
    } else {
      setConfirmError('删除参战者失败，请重试。');
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col bg-surface">
      {/* Turn control bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle px-4 py-2.5">
        <div className="flex items-center gap-2">
          <Badge variant="warning" className="items-center gap-1 px-2.5 py-1 text-xs font-semibold">
            <Swords className="icon-stroke size-3.5" aria-hidden="true" />第 {initiative.round} 轮
          </Badge>
          <span className="text-xs text-text-muted">{initiative.entries.length} 位参战</span>
          {readOnly ? <Badge variant="neutral">只读</Badge> : null}
        </div>

        {!readOnly ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              size="sm"
              variant={isAddFormOpen ? 'secondary' : 'ghost'}
              aria-expanded={isAddFormOpen}
              onClick={() => setAddFormExpanded(!isAddFormOpen)}
            >
              <Plus className="icon-stroke size-3.5" aria-hidden="true" />
              添加
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={busy || initiative.entries.length === 0}
              onClick={() => void handlePrevTurn()}
            >
              <ChevronLeft className="icon-stroke size-3.5" aria-hidden="true" />
              上一位
            </Button>
            <Button
              size="sm"
              disabled={busy || initiative.entries.length === 0}
              onClick={() => void handleNextTurn()}
            >
              下一位行动
              <ChevronRight className="icon-stroke size-3.5" aria-hidden="true" />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={busy || (initiative.round === 1 && initiative.activeIndex === 0)}
              onClick={() => {
                setConfirmError(null);
                setPendingConfirm({ kind: 'resetRounds' });
              }}
            >
              <RotateCcw className="icon-stroke size-3.5" aria-hidden="true" />
              重置回合
            </Button>
          </div>
        ) : null}
      </div>

      {notice ? (
        <div className="px-4 pt-2.5">
          <p
            role={notice.kind === 'error' ? 'alert' : 'status'}
            className={cn(
              'rounded-control px-3 py-1.5 text-xs',
              notice.kind === 'error' ? 'bg-danger/10 text-danger' : 'bg-success/10 text-success',
            )}
          >
            {notice.text}
          </p>
        </div>
      ) : null}

      {/* Collapsible add participant bar */}
      {!readOnly && isAddFormOpen ? (
        <form
          onSubmit={(e) => void handleAddEntry(e)}
          className="flex flex-col gap-2 border-b border-border-subtle bg-surface-muted/20 px-4 py-3"
        >
          <div className="flex items-center gap-2">
            <Input
              aria-label="参战者名称"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="名称（角色 / NPC / 怪物）"
              className="h-8 min-w-0 flex-1 py-1 text-xs"
              maxLength={80}
              disabled={busy}
            />
            <Input
              aria-label="先攻数值"
              type="number"
              value={newValue}
              onChange={(e) => setNewValue(e.target.value)}
              placeholder="先攻"
              className="h-8 w-20 shrink-0 py-1 text-xs"
              disabled={busy}
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              aria-label="先攻备注"
              value={newNote}
              onChange={(e) => setNewNote(e.target.value)}
              placeholder="备注，如状态、持械"
              className="h-8 min-w-44 flex-1 py-1 text-xs"
              maxLength={120}
              disabled={busy}
            />
            <div className="flex shrink-0 items-center gap-2">
              <Button type="submit" size="sm" disabled={busy || !newName.trim()}>
                <Plus className="icon-stroke size-3.5" aria-hidden="true" />
                确认添加
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={busy}
                onClick={() => void handleImportMasks()}
              >
                <Drama className="icon-stroke size-3.5" aria-hidden="true" />
                导入房间面具
              </Button>
            </div>
          </div>
        </form>
      ) : null}

      {/* Entries list */}
      <AutoHideScrollArea className="flex-1">
        <div className="flex flex-col divide-y divide-border-subtle/60">
          {initiative.entries.length === 0 ? (
            <div className="p-10 text-center text-sm text-text-muted">当前先攻表为空</div>
          ) : (
            initiative.entries.map((entry, index) => {
              const isActive = index === initiative.activeIndex;
              const isEditing = editingEntryId === entry.id;

              return (
                <div
                  key={entry.id}
                  data-active={isActive ? 'true' : 'false'}
                  className={cn(
                    'flex flex-col gap-2 px-4 py-2.5 transition-colors',
                    isActive ? 'border-l-2 border-accent bg-accent/8' : 'hover:bg-surface-muted/35',
                  )}
                >
                  {isEditing ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <Input
                        aria-label={`编辑名称 ${entry.name}`}
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        onKeyDown={(e) => handleEditKeyDown(e, entry.id)}
                        className="h-8 min-w-32 flex-1 py-1 text-xs"
                        disabled={busy}
                        autoFocus
                      />
                      <Input
                        aria-label={`编辑先攻 ${entry.name}`}
                        type="number"
                        value={editValue}
                        onChange={(e) => setEditValue(e.target.value)}
                        onKeyDown={(e) => handleEditKeyDown(e, entry.id)}
                        className="h-8 w-20 py-1 text-xs"
                        disabled={busy}
                      />
                      <Input
                        aria-label={`编辑备注 ${entry.name}`}
                        value={editNote}
                        onChange={(e) => setEditNote(e.target.value)}
                        onKeyDown={(e) => handleEditKeyDown(e, entry.id)}
                        placeholder="备注"
                        className="h-8 min-w-28 flex-1 py-1 text-xs"
                        disabled={busy}
                      />
                      <Button
                        size="sm"
                        disabled={busy || !editName.trim()}
                        onClick={() => void handleSaveEdit(entry.id)}
                      >
                        保存
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setEditingEntryId(null)}>
                        取消
                      </Button>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-1 items-center gap-3">
                        {readOnly ? (
                          <span
                            className={cn(
                              'grid size-8 shrink-0 place-items-center rounded-control text-sm font-semibold',
                              isActive
                                ? 'bg-accent text-accent-text'
                                : 'bg-surface-muted text-text',
                            )}
                          >
                            {entry.value}
                          </span>
                        ) : (
                          <ActionTooltip content="编辑先攻">
                            <button
                              type="button"
                              aria-label={`修改先攻数值 ${entry.name}`}
                              disabled={busy}
                              onClick={() => startEditEntry(entry)}
                              className={cn(
                                'grid size-8 shrink-0 cursor-pointer place-items-center rounded-control text-sm font-semibold outline-none transition-opacity hover:opacity-85 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent disabled:opacity-50',
                                isActive
                                  ? 'bg-accent text-accent-text'
                                  : 'bg-surface-muted text-text',
                              )}
                            >
                              {entry.value}
                            </button>
                          </ActionTooltip>
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            {readOnly ? (
                              <span className="truncate text-sm font-semibold text-text">
                                {entry.name}
                              </span>
                            ) : (
                              <ActionTooltip content="编辑名称">
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => startEditEntry(entry)}
                                  className="min-w-0 cursor-pointer truncate rounded-sm text-left text-sm font-semibold text-text outline-none transition-colors hover:text-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent disabled:opacity-50"
                                >
                                  {entry.name}
                                </button>
                              </ActionTooltip>
                            )}
                            {isActive ? <Badge variant="warning">当前行动</Badge> : null}
                          </div>
                          {entry.note ? (
                            <p className="mt-0.5 truncate text-xs text-text-muted">{entry.note}</p>
                          ) : null}
                        </div>
                      </div>

                      {!readOnly ? (
                        <div className="flex shrink-0 items-center gap-0.5">
                          <ActionTooltip content="先攻 -1">
                            <Button
                              size="icon"
                              variant="ghost"
                              aria-label={`降低先攻 ${entry.name}`}
                              disabled={busy}
                              onClick={() => void handleAdjustValue(entry, -1)}
                            >
                              <Minus className="icon-stroke size-3.5" aria-hidden="true" />
                            </Button>
                          </ActionTooltip>
                          <ActionTooltip content="先攻 +1">
                            <Button
                              size="icon"
                              variant="ghost"
                              aria-label={`提高先攻 ${entry.name}`}
                              disabled={busy}
                              onClick={() => void handleAdjustValue(entry, 1)}
                            >
                              <Plus className="icon-stroke size-3.5" aria-hidden="true" />
                            </Button>
                          </ActionTooltip>
                          <div className="flex w-16 shrink-0 justify-center">
                            {isActive ? (
                              <span className="inline-flex h-7 w-full items-center justify-center text-2xs font-medium text-accent">
                                行动中
                              </span>
                            ) : (
                              <Button
                                size="sm"
                                variant="ghost"
                                aria-label={`设为当前行动 ${entry.name}`}
                                disabled={busy}
                                onClick={() => void handleSetActive(index)}
                                className="w-full px-1.5"
                              >
                                <Play className="icon-stroke size-3.5" aria-hidden="true" />
                                行动
                              </Button>
                            )}
                          </div>
                          <Button
                            size="icon"
                            variant="ghost"
                            aria-label={`编辑 ${entry.name}`}
                            disabled={busy}
                            onClick={() => startEditEntry(entry)}
                          >
                            <Pencil className="icon-stroke size-3.5" aria-hidden="true" />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            aria-label={`删除 ${entry.name}`}
                            className="text-danger hover:text-danger"
                            disabled={busy}
                            onClick={() => {
                              setConfirmError(null);
                              setPendingConfirm({ kind: 'deleteEntry', entry });
                            }}
                          >
                            <Trash2 className="icon-stroke size-3.5" aria-hidden="true" />
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </AutoHideScrollArea>

      <ConfirmDialog
        open={pendingConfirm !== null}
        onOpenChange={(open) => {
          if (!open) {
            setPendingConfirm(null);
            setConfirmError(null);
          }
        }}
        title={pendingConfirm?.kind === 'resetRounds' ? '重置回合' : '删除参战者'}
        description={
          pendingConfirm?.kind === 'resetRounds'
            ? '确定将先攻表重置回第 1 轮首位行动吗？'
            : pendingConfirm?.kind === 'deleteEntry'
              ? `确定将「${pendingConfirm.entry.name}」移出先攻表吗？`
              : undefined
        }
        consequence={
          pendingConfirm?.kind === 'resetRounds'
            ? `当前进度（第 ${initiative.round} 轮）将重置为第 1 轮，参战者列表保留不变。`
            : '删除后该参战者将从本房间先攻表中移除。'
        }
        confirmLabel={pendingConfirm?.kind === 'resetRounds' ? '确认重置' : '确认删除'}
        variant="destructive"
        pending={busy}
        error={confirmError}
        onConfirm={handleConfirmAction}
      />
    </div>
  );
}
