import { useQueryClient } from '@tanstack/react-query';
import { Eraser, Grid3x3, ImagePlus, Map as MapIcon, Plus, RotateCcw, X } from 'lucide-react';
import { useMemo, useRef, useState, type ChangeEvent, type DragEvent, type FormEvent } from 'react';
import { getListRoomStatesQueryKey, useListRoomStates, usePutRoomState, useRoomMasks } from '@/api';
import type { Avatar, Room, RoomMaskView } from '@/api/model';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { uploadMediaFile, useMediaSource, type MediaSource } from '@/features/resources';
import { ApiError, unwrapApiResponse } from '@/lib/apiClient';
import { cn } from '@/lib/classNames';
import { useRoomRealtime } from '@/lib/realtimeClient';
import {
  clampGridDimension,
  createClientId,
  DEFAULT_GRID_COLS,
  DEFAULT_GRID_ROWS,
  extractRealtimeRoomStates,
  GRID_MAP_STATE_KEY,
  MAX_GRID_SIZE,
  MIN_GRID_SIZE,
  parseGridMapData,
  resolveLatestRoomState,
  TABLETOP_NAMESPACE,
  type GridMapStateData,
  type GridMapToken,
} from '../../lib/tabletopState';

type Notice = { kind: 'success' | 'error'; text: string };
type ZoomLevel = 75 | 100 | 125 | 150;
type PendingPlacement = {
  label: string;
  maskId?: string;
  avatarMedia?: MediaSource;
};
type DragPayload =
  | { kind: 'token'; tokenId: string }
  | { kind: 'tray'; label: string; maskId?: string; avatarMedia?: MediaSource };

const ZOOM_LEVELS: readonly ZoomLevel[] = [75, 100, 125, 150];

const CELL_SIZE_CLASS: Record<ZoomLevel, string> = {
  75: 'size-11',
  100: 'size-14',
  125: 'size-16',
  150: 'size-20',
};

const GRID_COLS_CLASS: Record<number, string> = {
  4: 'grid-cols-4',
  5: 'grid-cols-5',
  6: 'grid-cols-6',
  7: 'grid-cols-7',
  8: 'grid-cols-8',
  9: 'grid-cols-9',
  10: 'grid-cols-10',
  11: 'grid-cols-11',
  12: 'grid-cols-12',
  13: 'grid-cols-13',
  14: 'grid-cols-14',
  15: 'grid-cols-15',
  16: 'grid-cols-16',
  17: 'grid-cols-17',
  18: 'grid-cols-18',
  19: 'grid-cols-19',
  20: 'grid-cols-20',
};

const GRID_ROWS_CLASS: Record<number, string> = {
  4: 'grid-rows-4',
  5: 'grid-rows-5',
  6: 'grid-rows-6',
  7: 'grid-rows-7',
  8: 'grid-rows-8',
  9: 'grid-rows-9',
  10: 'grid-rows-10',
  11: 'grid-rows-11',
  12: 'grid-rows-12',
  13: 'grid-rows-13',
  14: 'grid-rows-14',
  15: 'grid-rows-15',
  16: 'grid-rows-16',
  17: 'grid-rows-17',
  18: 'grid-rows-18',
  19: 'grid-rows-19',
  20: 'grid-rows-20',
};

const GRID_PRESETS = [
  { label: '8×12', rows: 8, cols: 12 },
  { label: '10×10', rows: 10, cols: 10 },
  { label: '12×16', rows: 12, cols: 16 },
] as const;

const DIMENSION_OPTIONS = Array.from(
  { length: MAX_GRID_SIZE - MIN_GRID_SIZE + 1 },
  (_, index) => MIN_GRID_SIZE + index,
);

function resolveMaskAvatarMedia(mask: RoomMaskView): MediaSource | undefined {
  const list: Avatar[] = mask.avatars ?? [];
  if (list.length === 0) return undefined;
  const chosen = mask.defaultAvatarId
    ? (list.find((item) => item.avatarId === mask.defaultAvatarId) ?? list[0])
    : list[0];
  return chosen?.source;
}

function TokenAvatar({
  source,
  label,
  sizeClass = 'size-7',
}: {
  source?: MediaSource;
  label: string;
  sizeClass?: string;
}) {
  const media = useMediaSource(source);
  return (
    <span
      className={cn(
        'grid shrink-0 place-items-center overflow-hidden rounded-full border border-border bg-surface text-2xs font-semibold text-accent',
        sizeClass,
      )}
    >
      {media.url ? (
        <img src={media.url} alt="" className="size-full object-cover" />
      ) : (
        (label || '棋').slice(0, 1)
      )}
    </span>
  );
}

export function GridMapWindow({
  room,
  readOnly = false,
  isOwner = false,
  onJoinRoom,
}: {
  room?: Room;
  readOnly?: boolean;
  isOwner?: boolean;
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

  const fileInputRef = useRef<HTMLInputElement>(null);
  const activeDragRef = useRef<DragPayload | null>(null);

  const [joining, setJoining] = useState(false);
  const [uploadingBg, setUploadingBg] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [zoom, setZoom] = useState<ZoomLevel>(100);
  const [showGrid, setShowGrid] = useState(true);
  const [selectedTokenId, setSelectedTokenId] = useState<string | null>(null);
  const [pendingPlacement, setPendingPlacement] = useState<PendingPlacement | null>(null);
  const [customTokenLabel, setCustomTokenLabel] = useState('');
  const [dragOverCellKey, setDragOverCellKey] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<'clearTokens' | 'resetMap' | null>(null);

  const queryStates = useMemo(
    () => (statesQuery.data?.status === 200 ? (statesQuery.data.data ?? []) : []),
    [statesQuery.data],
  );
  const realtimeStates = extractRealtimeRoomStates(realtime.state);
  const currentRoomState = useMemo(
    () =>
      resolveLatestRoomState(realtimeStates, queryStates, TABLETOP_NAMESPACE, GRID_MAP_STATE_KEY),
    [queryStates, realtimeStates],
  );

  const gridMap = useMemo(() => parseGridMapData(currentRoomState?.data), [currentRoomState?.data]);
  const bgMedia = useMediaSource(gridMap.imageMedia);

  const roomMasks = useMemo(
    () => (masksQuery.data?.status === 200 ? (masksQuery.data.data ?? []) : []),
    [masksQuery.data],
  );

  const placedMaskIds = useMemo(
    () => new Set(gridMap.tokens.map((token) => token.maskId).filter(Boolean)),
    [gridMap.tokens],
  );

  const tokensByCell = useMemo(() => {
    const map = new Map<string, GridMapToken[]>();
    for (const token of gridMap.tokens) {
      const key = `${token.row}-${token.col}`;
      const existing = map.get(key);
      if (existing) {
        existing.push(token);
      } else {
        map.set(key, [token]);
      }
    }
    return map;
  }, [gridMap.tokens]);

  const busy = putRoomStateMutation.isPending || uploadingBg;

  if (!room) {
    return (
      <div className="grid min-h-0 flex-1 place-items-center bg-surface p-6 text-sm text-text-muted">
        暂无可用房间，请在「房间与成员」窗口中创建或选择房间。
      </div>
    );
  }

  if (!room.joined) {
    return (
      <div className="grid min-h-0 flex-1 place-items-center bg-surface p-6">
        <div className="flex max-w-sm flex-col items-center gap-3 text-center">
          <MapIcon className="icon-stroke size-8 text-accent" aria-hidden="true" />
          <p className="text-sm font-medium text-text">尚未加入房间「{room.name}」</p>
          <p className="text-xs text-text-muted">加入房间后即可查看并同步操作轻量格子地图。</p>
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

  async function commitMap(nextData: GridMapStateData): Promise<boolean> {
    if (!room) return false;
    const rows = clampGridDimension(nextData.rows, DEFAULT_GRID_ROWS);
    const cols = clampGridDimension(nextData.cols, DEFAULT_GRID_COLS);
    const normalized: GridMapStateData = {
      rows,
      cols,
      ...(nextData.imageMedia ? { imageMedia: nextData.imageMedia } : {}),
      ...(nextData.gridColor ? { gridColor: nextData.gridColor } : {}),
      ...(nextData.gridOpacity !== undefined ? { gridOpacity: nextData.gridOpacity } : {}),
      tokens: nextData.tokens.map((token) => ({
        ...token,
        row: Math.min(rows - 1, Math.max(0, Math.floor(token.row))),
        col: Math.min(cols - 1, Math.max(0, Math.floor(token.col))),
      })),
    };

    setNotice(null);
    try {
      unwrapApiResponse(
        await putRoomStateMutation.mutateAsync({
          roomId: room.roomId,
          namespace: TABLETOP_NAMESPACE,
          stateKey: GRID_MAP_STATE_KEY,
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
          text: '地图状态已被其他成员更新，已自动刷新最新棋局，请重试。',
        });
        return false;
      }
      setNotice({
        kind: 'error',
        text: err instanceof ApiError ? err.message : '更新格子地图失败',
      });
      return false;
    }
  }

  async function handleUploadBackground(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setUploadingBg(true);
    setNotice(null);
    try {
      const asset = await uploadMediaFile(file);
      const ok = await commitMap({
        ...gridMap,
        imageMedia: { kind: 'asset', assetId: asset.assetId },
      });
      if (ok) {
        setNotice({ kind: 'success', text: '地图底图已更新。' });
      }
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof ApiError ? err.message : '上传地图底图失败',
      });
    } finally {
      setUploadingBg(false);
    }
  }

  async function handleResize(rows: number, cols: number) {
    if (rows === gridMap.rows && cols === gridMap.cols) return;
    await commitMap({
      ...gridMap,
      rows,
      cols,
    });
  }

  async function placeOrMoveMaskToken(payload: PendingPlacement, row: number, col: number) {
    const existingByMask = payload.maskId
      ? gridMap.tokens.find((token) => token.maskId === payload.maskId)
      : undefined;

    if (existingByMask) {
      const ok = await commitMap({
        ...gridMap,
        tokens: gridMap.tokens.map((token) =>
          token.id === existingByMask.id ? { ...token, row, col } : token,
        ),
      });
      if (ok) {
        setSelectedTokenId(null);
        setPendingPlacement(null);
      }
      return;
    }

    const newToken: GridMapToken = {
      id: createClientId('token'),
      label: payload.label,
      row,
      col,
      ...(payload.maskId ? { maskId: payload.maskId } : {}),
      ...(payload.avatarMedia ? { avatarMedia: payload.avatarMedia } : {}),
    };
    const ok = await commitMap({
      ...gridMap,
      tokens: [...gridMap.tokens, newToken],
    });
    if (ok) {
      setSelectedTokenId(null);
      setPendingPlacement(null);
    }
  }

  async function moveTokenToCell(tokenId: string, row: number, col: number) {
    const target = gridMap.tokens.find((token) => token.id === tokenId);
    if (!target || (target.row === row && target.col === col)) return;
    const ok = await commitMap({
      ...gridMap,
      tokens: gridMap.tokens.map((token) =>
        token.id === tokenId ? { ...token, row, col } : token,
      ),
    });
    if (ok) {
      setSelectedTokenId(null);
    }
  }

  async function handleRemoveToken(tokenId: string) {
    const ok = await commitMap({
      ...gridMap,
      tokens: gridMap.tokens.filter((token) => token.id !== tokenId),
    });
    if (ok && selectedTokenId === tokenId) {
      setSelectedTokenId(null);
    }
  }

  function handleCellClick(row: number, col: number) {
    if (readOnly || busy) return;
    if (pendingPlacement) {
      void placeOrMoveMaskToken(pendingPlacement, row, col);
      return;
    }
    if (selectedTokenId) {
      const cellTokens = tokensByCell.get(`${row}-${col}`) ?? [];
      if (cellTokens.some((token) => token.id === selectedTokenId)) {
        setSelectedTokenId(null);
        return;
      }
      void moveTokenToCell(selectedTokenId, row, col);
      return;
    }
    const firstToken = tokensByCell.get(`${row}-${col}`)?.[0];
    if (firstToken) {
      setSelectedTokenId(firstToken.id);
    }
  }

  function handleAddCustomToken(event: FormEvent) {
    event.preventDefault();
    const label = customTokenLabel.trim();
    if (!label) return;
    setSelectedTokenId(null);
    setPendingPlacement({ label });
    setCustomTokenLabel('');
    setNotice({ kind: 'success', text: `已选中自定义棋子「${label}」，请点击地图格子落子。` });
  }

  function handleDragStartPayload(event: DragEvent, payload: DragPayload) {
    if (readOnly) return;
    activeDragRef.current = payload;
    try {
      event.dataTransfer.setData('application/json', JSON.stringify(payload));
      event.dataTransfer.effectAllowed = 'move';
    } catch {
      // Some synthetic environments do not implement DataTransfer fully.
    }
  }

  function parseDropPayload(event: DragEvent): DragPayload | null {
    if (activeDragRef.current) return activeDragRef.current;
    try {
      const raw = event.dataTransfer.getData('application/json');
      if (!raw) return null;
      return JSON.parse(raw) as DragPayload;
    } catch {
      return null;
    }
  }

  function handleCellDrop(event: DragEvent, row: number, col: number) {
    event.preventDefault();
    setDragOverCellKey(null);
    if (readOnly || busy) return;
    const payload = parseDropPayload(event);
    activeDragRef.current = null;
    if (!payload) return;
    if (payload.kind === 'token') {
      void moveTokenToCell(payload.tokenId, row, col);
    } else {
      void placeOrMoveMaskToken(
        {
          label: payload.label,
          maskId: payload.maskId,
          avatarMedia: payload.avatarMedia,
        },
        row,
        col,
      );
    }
  }

  async function handleConfirmBulkAction() {
    if (confirmAction === 'clearTokens') {
      const ok = await commitMap({ ...gridMap, tokens: [] });
      if (ok) {
        setSelectedTokenId(null);
        setConfirmAction(null);
        setNotice({ kind: 'success', text: '已清空地图上的全部棋子。' });
      }
      return;
    }
    if (confirmAction === 'resetMap') {
      const ok = await commitMap({
        rows: DEFAULT_GRID_ROWS,
        cols: DEFAULT_GRID_COLS,
        tokens: [],
      });
      if (ok) {
        setSelectedTokenId(null);
        setPendingPlacement(null);
        setConfirmAction(null);
        setNotice({ kind: 'success', text: '已重置地图底图、网格尺寸与棋子。' });
      }
    }
  }

  const cells: Array<{ row: number; col: number }> = [];
  for (let r = 0; r < gridMap.rows; r += 1) {
    for (let c = 0; c < gridMap.cols; c += 1) {
      cells.push({ row: r, col: c });
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col bg-surface">
      {/* Compact top control bar */}
      <div className="flex flex-wrap items-center gap-2 border-b border-border-subtle px-4 py-2.5">
        {!readOnly ? (
          <>
            {isOwner ? (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  className="hidden"
                  aria-label="上传地图底图"
                  onChange={(e) => void handleUploadBackground(e)}
                />
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <ImagePlus className="icon-stroke size-3.5" aria-hidden="true" />
                  {uploadingBg ? '上传中…' : gridMap.imageMedia ? '更换底图' : '上传底图'}
                </Button>
              </>
            ) : null}

            <div className="flex items-center gap-1 rounded-control bg-surface-muted/60 p-0.5">
              {GRID_PRESETS.map((preset) => {
                const active = gridMap.rows === preset.rows && gridMap.cols === preset.cols;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    disabled={busy}
                    onClick={() => void handleResize(preset.rows, preset.cols)}
                    className={cn(
                      'cursor-pointer rounded-sm px-2 py-1 text-2xs font-medium transition-colors',
                      active ? 'bg-accent/15 text-accent' : 'text-text-muted hover:text-text',
                    )}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1 text-xs text-text-muted">
              <select
                aria-label="地图行数"
                value={gridMap.rows}
                disabled={busy}
                onChange={(e) => void handleResize(Number(e.target.value), gridMap.cols)}
                className="cursor-pointer rounded-control border border-border-subtle bg-surface-muted/60 px-2 py-1 text-xs text-text outline-none focus:border-accent"
              >
                {DIMENSION_OPTIONS.map((n) => (
                  <option key={n} value={n}>
                    {n} 行
                  </option>
                ))}
              </select>
              <span>×</span>
              <select
                aria-label="地图列数"
                value={gridMap.cols}
                disabled={busy}
                onChange={(e) => void handleResize(gridMap.rows, Number(e.target.value))}
                className="cursor-pointer rounded-control border border-border-subtle bg-surface-muted/60 px-2 py-1 text-xs text-text outline-none focus:border-accent"
              >
                {DIMENSION_OPTIONS.map((n) => (
                  <option key={n} value={n}>
                    {n} 列
                  </option>
                ))}
              </select>
            </div>
          </>
        ) : (
          <Badge variant="neutral">只读观战</Badge>
        )}

        {/* Zoom selector */}
        <div
          role="group"
          aria-label="地图缩放"
          className="flex items-center gap-0.5 rounded-control bg-surface-muted/60 p-0.5"
        >
          {ZOOM_LEVELS.map((level) => (
            <button
              key={level}
              type="button"
              aria-pressed={zoom === level}
              onClick={() => setZoom(level)}
              className={cn(
                'cursor-pointer rounded-sm px-2 py-1 text-2xs font-medium transition-colors',
                zoom === level ? 'bg-accent/15 text-accent' : 'text-text-muted hover:text-text',
              )}
            >
              {level}%
            </button>
          ))}
        </div>

        <Button
          size="sm"
          variant={showGrid ? 'secondary' : 'ghost'}
          aria-pressed={showGrid}
          onClick={() => setShowGrid((prev) => !prev)}
        >
          <Grid3x3 className="icon-stroke size-3.5" aria-hidden="true" />
          {showGrid ? '隐藏网格' : '显示网格'}
        </Button>

        {!readOnly && isOwner ? (
          <div className="ml-auto flex items-center gap-1.5">
            {confirmAction ? (
              <>
                <span className="text-xs text-warning">
                  {confirmAction === 'clearTokens' ? '确认清空全部棋子？' : '确认重置整张地图？'}
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => setConfirmAction(null)}
                >
                  取消
                </Button>
                <Button
                  size="sm"
                  variant="destructive"
                  disabled={busy}
                  onClick={() => void handleConfirmBulkAction()}
                >
                  确认
                </Button>
              </>
            ) : (
              <>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy || gridMap.tokens.length === 0}
                  onClick={() => setConfirmAction('clearTokens')}
                >
                  <Eraser className="icon-stroke size-3.5" aria-hidden="true" />
                  清空棋子
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-danger hover:text-danger"
                  disabled={busy}
                  onClick={() => setConfirmAction('resetMap')}
                >
                  <RotateCcw className="icon-stroke size-3.5" aria-hidden="true" />
                  重置地图
                </Button>
              </>
            )}
          </div>
        ) : null}
      </div>

      {notice ? (
        <div className="px-4 pt-2.5">
          <p
            role={notice.kind === 'error' ? 'alert' : 'status'}
            className={cn(
              'rounded-control px-3 py-2 text-xs',
              notice.kind === 'error' ? 'bg-danger/10 text-danger' : 'bg-success/10 text-success',
            )}
          >
            {notice.text}
          </p>
        </div>
      ) : null}

      {/* Token tray */}
      {!readOnly ? (
        <div className="flex flex-col gap-2 border-b border-border-subtle bg-surface-muted/20 px-4 py-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-text-muted">棋子托盘：</span>

            {roomMasks.length === 0 ? (
              <span className="text-xs text-text-muted">本房间暂无角色面具</span>
            ) : (
              roomMasks.map((mask) => {
                const onMap = placedMaskIds.has(mask.maskId);
                const avatarMedia = resolveMaskAvatarMedia(mask);
                const selectedForPlacement = pendingPlacement?.maskId === mask.maskId;
                return (
                  <button
                    key={mask.maskId}
                    type="button"
                    draggable
                    aria-pressed={selectedForPlacement}
                    onDragStart={(e) =>
                      handleDragStartPayload(e, {
                        kind: 'tray',
                        label: mask.name,
                        maskId: mask.maskId,
                        avatarMedia,
                      })
                    }
                    onClick={() => {
                      setSelectedTokenId(null);
                      setPendingPlacement((prev) =>
                        prev?.maskId === mask.maskId
                          ? null
                          : { label: mask.name, maskId: mask.maskId, avatarMedia },
                      );
                    }}
                    className={cn(
                      'inline-flex cursor-pointer items-center gap-1.5 rounded-control border px-2 py-1 text-xs transition-colors',
                      selectedForPlacement
                        ? 'border-accent bg-accent/15 text-accent'
                        : 'border-border-subtle bg-surface text-text hover:bg-surface-muted',
                    )}
                  >
                    <TokenAvatar source={avatarMedia} label={mask.name} sizeClass="size-5" />
                    <span className="max-w-24 truncate font-medium">{mask.name}</span>
                    {onMap ? <Badge variant="success">在图上</Badge> : null}
                  </button>
                );
              })
            )}

            <form onSubmit={handleAddCustomToken} className="ml-auto flex items-center gap-1.5">
              <Input
                aria-label="自定义棋子名称"
                value={customTokenLabel}
                onChange={(e) => setCustomTokenLabel(e.target.value)}
                placeholder="NPC / 怪物名…"
                maxLength={40}
                className="h-7 w-32 py-1 text-xs"
                disabled={busy}
              />
              <Button
                type="submit"
                size="sm"
                variant="secondary"
                disabled={busy || !customTokenLabel.trim()}
              >
                <Plus className="icon-stroke size-3.5" aria-hidden="true" />
                放置棋子
              </Button>
            </form>
          </div>

          {pendingPlacement ? (
            <div className="flex items-center justify-between rounded-sm bg-accent/10 px-2.5 py-1 text-xs text-accent">
              <span>
                已选择「{pendingPlacement.label}
                」：点击下方任意地图格子即可落子（也可直接从托盘拖放）。
              </span>
              <button
                type="button"
                aria-label="取消落子"
                onClick={() => setPendingPlacement(null)}
                className="cursor-pointer rounded-xs p-0.5 hover:bg-accent/15"
              >
                <X className="icon-stroke size-3.5" aria-hidden="true" />
              </button>
            </div>
          ) : selectedTokenId ? (
            <div className="flex items-center justify-between rounded-sm bg-info/10 px-2.5 py-1 text-xs text-info">
              <span>已选中地图棋子：点击目标格子移动位置，或点击棋子右上角 × 移回托盘。</span>
              <button
                type="button"
                aria-label="取消选中棋子"
                onClick={() => setSelectedTokenId(null)}
                className="cursor-pointer rounded-xs p-0.5 hover:bg-info/15"
              >
                <X className="icon-stroke size-3.5" aria-hidden="true" />
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Interactive Grid Map Canvas */}
      <div className="min-h-0 flex-1 overflow-auto bg-app-bg p-4">
        <div className="relative inline-block overflow-hidden rounded-control border border-border-subtle bg-surface">
          {bgMedia.url ? (
            <img
              src={bgMedia.url}
              alt="地图底图"
              className="pointer-events-none absolute inset-0 size-full object-fill select-none"
            />
          ) : null}

          <div
            role="grid"
            aria-label="格子地图"
            className={cn(
              'relative grid',
              GRID_COLS_CLASS[gridMap.cols] ?? 'grid-cols-12',
              GRID_ROWS_CLASS[gridMap.rows] ?? 'grid-rows-8',
            )}
          >
            {cells.map(({ row, col }) => {
              const cellKey = `${row}-${col}`;
              const cellTokens = tokensByCell.get(cellKey) ?? [];
              const isDropTarget = dragOverCellKey === cellKey;
              return (
                <div
                  key={cellKey}
                  role="gridcell"
                  data-row={row}
                  data-col={col}
                  aria-label={`格子 ${row + 1}-${col + 1}`}
                  onClick={() => handleCellClick(row, col)}
                  onDragOver={(e) => {
                    if (readOnly) return;
                    e.preventDefault();
                    if (dragOverCellKey !== cellKey) setDragOverCellKey(cellKey);
                  }}
                  onDragLeave={() => {
                    if (dragOverCellKey === cellKey) setDragOverCellKey(null);
                  }}
                  onDrop={(e) => handleCellDrop(e, row, col)}
                  className={cn(
                    'relative flex flex-wrap items-center justify-center transition-colors select-none',
                    CELL_SIZE_CLASS[zoom],
                    showGrid && 'border-r border-b border-border/60',
                    !readOnly &&
                      (pendingPlacement || selectedTokenId) &&
                      'cursor-pointer hover:bg-accent/15',
                    isDropTarget && 'bg-accent/25 ring-2 ring-accent ring-inset',
                  )}
                >
                  {cellTokens.map((token) => {
                    const isSelected = selectedTokenId === token.id;
                    return (
                      <div
                        key={token.id}
                        draggable={!readOnly}
                        onDragStart={(e) => {
                          e.stopPropagation();
                          handleDragStartPayload(e, { kind: 'token', tokenId: token.id });
                        }}
                        onClick={(e) => {
                          if (readOnly) return;
                          e.stopPropagation();
                          if (pendingPlacement) {
                            void placeOrMoveMaskToken(pendingPlacement, row, col);
                            return;
                          }
                          setSelectedTokenId((prev) => (prev === token.id ? null : token.id));
                        }}
                        title={token.label}
                        className={cn(
                          'relative flex max-w-full flex-col items-center rounded-md p-0.5  transition-transform',
                          !readOnly && 'cursor-grab active:cursor-grabbing',
                          isSelected && 'z-10 bg-accent/25 ring-2 ring-accent',
                        )}
                      >
                        <TokenAvatar
                          source={token.avatarMedia}
                          label={token.label}
                          sizeClass={zoom >= 125 ? 'size-8' : 'size-6'}
                        />
                        <span
                          title={token.label}
                          className="mt-0.5 max-w-full truncate rounded-full bg-surface/95 px-1 text-center text-2xs/tight  font-medium text-text shadow-xs"
                        >
                          {token.label}
                        </span>
                        {!readOnly && isSelected ? (
                          <button
                            type="button"
                            aria-label={`移回托盘 ${token.label}`}
                            title="移回托盘"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleRemoveToken(token.id);
                            }}
                            className="absolute -top-1.5 -right-1.5 grid size-4 cursor-pointer place-items-center rounded-full bg-danger text-accent-text shadow-xs hover:opacity-90"
                          >
                            <X className="icon-stroke size-2.5" aria-hidden="true" />
                          </button>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
