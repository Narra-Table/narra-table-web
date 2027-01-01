export const WINDOW_EDGE_AUTO_SCROLL_STORAGE_KEY = 'narra-window-edge-auto-scroll';
export const AUTO_BRACKET_OOC_STORAGE_KEY = 'narra-auto-bracket-ooc';

const edgeScrollListeners = new Set<() => void>();
const autoBracketOocListeners = new Set<() => void>();

export function getWindowEdgeAutoScroll(): boolean {
  if (typeof localStorage === 'undefined') return false;
  try {
    return localStorage.getItem(WINDOW_EDGE_AUTO_SCROLL_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function saveWindowEdgeAutoScroll(enabled: boolean): void {
  try {
    localStorage.setItem(WINDOW_EDGE_AUTO_SCROLL_STORAGE_KEY, String(enabled));
  } catch {
    // 隐私模式下仅通知当前页面。
  }
  edgeScrollListeners.forEach((listener) => listener());
}

export function subscribeWindowEdgeAutoScroll(listener: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key === WINDOW_EDGE_AUTO_SCROLL_STORAGE_KEY) listener();
  };
  edgeScrollListeners.add(listener);
  window.addEventListener('storage', onStorage);
  return () => {
    edgeScrollListeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

export function getAutoBracketOoc(): boolean {
  if (typeof localStorage === 'undefined') return true;
  try {
    return localStorage.getItem(AUTO_BRACKET_OOC_STORAGE_KEY) !== 'false';
  } catch {
    return true;
  }
}

export function saveAutoBracketOoc(enabled: boolean): void {
  try {
    localStorage.setItem(AUTO_BRACKET_OOC_STORAGE_KEY, String(enabled));
  } catch {
    // 隐私模式下仅通知当前页面。
  }
  autoBracketOocListeners.forEach((listener) => listener());
}

export function subscribeAutoBracketOoc(listener: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key === AUTO_BRACKET_OOC_STORAGE_KEY) listener();
  };
  autoBracketOocListeners.add(listener);
  window.addEventListener('storage', onStorage);
  return () => {
    autoBracketOocListeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}
