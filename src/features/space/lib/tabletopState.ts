import type { RoomState } from '@/api/model';
import type { MediaSource } from '@/features/resources';

export const TABLETOP_NAMESPACE = 'tabletop';
export const INITIATIVE_STATE_KEY = 'initiative';
export const GRID_MAP_STATE_KEY = 'grid_map';

export interface InitiativeEntry {
  id: string;
  name: string;
  value: number;
  maskId?: string;
  note?: string;
}

export interface InitiativeStateData {
  round: number;
  activeIndex: number;
  entries: InitiativeEntry[];
}

export interface GridMapToken {
  id: string;
  label: string;
  maskId?: string;
  avatarMedia?: MediaSource;
  row: number;
  col: number;
}

export interface GridMapStateData {
  imageMedia?: MediaSource;
  rows: number;
  cols: number;
  gridColor?: string;
  gridOpacity?: number;
  tokens: GridMapToken[];
}

export const MIN_GRID_SIZE = 4;
export const MAX_GRID_SIZE = 20;
export const DEFAULT_GRID_ROWS = 8;
export const DEFAULT_GRID_COLS = 12;

function compareRevision(a: RoomState, b: RoomState): number {
  const numA = Number(a.revision);
  const numB = Number(b.revision);
  if (Number.isFinite(numA) && Number.isFinite(numB) && numA !== numB) {
    return numA - numB;
  }
  const timeA = Date.parse(a.updatedAt);
  const timeB = Date.parse(b.updatedAt);
  if (Number.isFinite(timeA) && Number.isFinite(timeB) && timeA !== timeB) {
    return timeA - timeB;
  }
  return 0;
}

export function extractRealtimeRoomStates(realtimeState: unknown): RoomState[] | undefined {
  if (!realtimeState || typeof realtimeState !== 'object') return undefined;
  const candidate = (realtimeState as { roomStates?: unknown }).roomStates;
  return Array.isArray(candidate) ? (candidate as RoomState[]) : undefined;
}

export function resolveLatestRoomState(
  realtimeStates: readonly RoomState[] | undefined,
  queryStates: readonly RoomState[] | undefined,
  namespace: string,
  key: string,
): RoomState | undefined {
  const rt = realtimeStates?.find((item) => item.namespace === namespace && item.key === key);
  const qr = queryStates?.find((item) => item.namespace === namespace && item.key === key);
  if (rt && qr) {
    return compareRevision(rt, qr) >= 0 ? rt : qr;
  }
  return rt ?? qr;
}

export function sortInitiativeEntries(entries: readonly InitiativeEntry[]): InitiativeEntry[] {
  return [...entries].sort((a, b) => b.value - a.value);
}

export function parseInitiativeData(raw: unknown): InitiativeStateData {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { round: 1, activeIndex: 0, entries: [] };
  }
  const obj = raw as Record<string, unknown>;
  const rawRound = typeof obj.round === 'number' && Number.isFinite(obj.round) ? obj.round : 1;
  const round = Math.max(1, Math.floor(rawRound));

  const rawEntries = Array.isArray(obj.entries) ? obj.entries : [];
  const entries: InitiativeEntry[] = [];
  for (let i = 0; i < rawEntries.length; i += 1) {
    const item = rawEntries[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const rec = item as Record<string, unknown>;
    const name = typeof rec.name === 'string' ? rec.name.trim() : '';
    if (!name) continue;
    const id =
      typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim() : `init-entry-${i}-${name}`;
    const value = typeof rec.value === 'number' && Number.isFinite(rec.value) ? rec.value : 0;
    const maskId =
      typeof rec.maskId === 'string' && rec.maskId.trim() ? rec.maskId.trim() : undefined;
    const note = typeof rec.note === 'string' && rec.note.trim() ? rec.note.trim() : undefined;
    entries.push({
      id,
      name,
      value,
      ...(maskId ? { maskId } : {}),
      ...(note ? { note } : {}),
    });
  }

  const sorted = sortInitiativeEntries(entries);
  const rawActiveIndex =
    typeof obj.activeIndex === 'number' && Number.isFinite(obj.activeIndex)
      ? Math.floor(obj.activeIndex)
      : 0;
  const activeIndex =
    sorted.length === 0 ? 0 : Math.min(Math.max(0, rawActiveIndex), sorted.length - 1);

  return { round, activeIndex, entries: sorted };
}

function parseMediaSource(raw: unknown): MediaSource | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const rec = raw as Record<string, unknown>;
  if (rec.kind === 'asset' && typeof rec.assetId === 'string' && rec.assetId.trim()) {
    return { kind: 'asset', assetId: rec.assetId.trim() };
  }
  if (rec.kind === 'external' && typeof rec.url === 'string' && rec.url.trim()) {
    return { kind: 'external', url: rec.url.trim() };
  }
  return undefined;
}

export function clampGridDimension(value: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(MAX_GRID_SIZE, Math.max(MIN_GRID_SIZE, Math.floor(value)));
}

export function parseGridMapData(raw: unknown): GridMapStateData {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      rows: DEFAULT_GRID_ROWS,
      cols: DEFAULT_GRID_COLS,
      tokens: [],
    };
  }
  const obj = raw as Record<string, unknown>;
  const rows = clampGridDimension(
    typeof obj.rows === 'number' ? obj.rows : DEFAULT_GRID_ROWS,
    DEFAULT_GRID_ROWS,
  );
  const cols = clampGridDimension(
    typeof obj.cols === 'number' ? obj.cols : DEFAULT_GRID_COLS,
    DEFAULT_GRID_COLS,
  );
  const imageMedia = parseMediaSource(obj.imageMedia);
  const gridColor =
    typeof obj.gridColor === 'string' && obj.gridColor.trim() ? obj.gridColor.trim() : undefined;
  const gridOpacity =
    typeof obj.gridOpacity === 'number' && Number.isFinite(obj.gridOpacity)
      ? Math.min(1, Math.max(0, obj.gridOpacity))
      : undefined;

  const rawTokens = Array.isArray(obj.tokens) ? obj.tokens : [];
  const tokens: GridMapToken[] = [];
  for (let i = 0; i < rawTokens.length; i += 1) {
    const item = rawTokens[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const rec = item as Record<string, unknown>;
    const label = typeof rec.label === 'string' ? rec.label.trim() : '';
    if (!label) continue;
    const id = typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim() : `token-${i}-${label}`;
    const maskId =
      typeof rec.maskId === 'string' && rec.maskId.trim() ? rec.maskId.trim() : undefined;
    const avatarMedia = parseMediaSource(rec.avatarMedia);
    const rawRow =
      typeof rec.row === 'number' && Number.isFinite(rec.row) ? Math.floor(rec.row) : 0;
    const rawCol =
      typeof rec.col === 'number' && Number.isFinite(rec.col) ? Math.floor(rec.col) : 0;
    tokens.push({
      id,
      label,
      row: Math.min(rows - 1, Math.max(0, rawRow)),
      col: Math.min(cols - 1, Math.max(0, rawCol)),
      ...(maskId ? { maskId } : {}),
      ...(avatarMedia ? { avatarMedia } : {}),
    });
  }

  return {
    rows,
    cols,
    tokens,
    ...(imageMedia ? { imageMedia } : {}),
    ...(gridColor ? { gridColor } : {}),
    ...(gridOpacity !== undefined ? { gridOpacity } : {}),
  };
}

export function createClientId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}
