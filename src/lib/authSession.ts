const ACCESS_TOKEN_KEY = 'auth-token';
const REFRESH_TOKEN_KEY = 'auth-refresh-token';
const AUTH_USER_KEY = 'auth-user';

export type AuthUser = {
  userId: string;
  username: string;
  name: string;
};

export type AuthSession = {
  accessToken: string;
  refreshToken: string;
  expiresAt?: number;
  user?: AuthUser;
};

const clearListeners = new Set<() => void>();
const changeListeners = new Set<() => void>();
let authEpoch = 0;

function notifyAuthChange(): void {
  for (const listener of changeListeners) {
    try {
      listener();
    } catch {
      // Listener errors must never block auth state updates
    }
  }
}

export function onAuthCleared(listener: () => void): () => void {
  clearListeners.add(listener);
  return () => {
    clearListeners.delete(listener);
  };
}

export function onAuthChange(listener: () => void): () => void {
  changeListeners.add(listener);
  return () => {
    changeListeners.delete(listener);
  };
}

export function getAccessToken(): string | null {
  return localStorage.getItem(ACCESS_TOKEN_KEY);
}

export function setAccessToken(token: string): void {
  localStorage.setItem(ACCESS_TOKEN_KEY, token);
  notifyAuthChange();
}

export function getRefreshToken(): string | null {
  return localStorage.getItem(REFRESH_TOKEN_KEY);
}

export function getStoredUser(): AuthUser | null {
  const raw = localStorage.getItem(AUTH_USER_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<AuthUser>;
    if (typeof parsed.userId === 'string' && typeof parsed.username === 'string') {
      return {
        userId: parsed.userId,
        username: parsed.username,
        name: typeof parsed.name === 'string' && parsed.name ? parsed.name : parsed.username,
      };
    }
  } catch {
    // Ignore malformed storage
  }
  return null;
}

export function setAuthSession(
  session: Partial<AuthSession> & { accessToken?: string; refreshToken?: string },
): void {
  if (!session.accessToken || !session.refreshToken) {
    clearAuth();
    throw new Error('Authentication response did not contain token pair');
  }
  authEpoch += 1;
  localStorage.setItem(ACCESS_TOKEN_KEY, session.accessToken);
  localStorage.setItem(REFRESH_TOKEN_KEY, session.refreshToken);
  if (session.user && typeof session.user === 'object' && 'userId' in session.user) {
    localStorage.setItem(AUTH_USER_KEY, JSON.stringify(session.user));
  }
  notifyAuthChange();
}

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? '';
let refreshInFlight: Promise<string | null> | null = null;

export async function refreshAccessToken(): Promise<string | null> {
  const refreshToken = getRefreshToken();
  if (!refreshToken) return null;
  if (refreshInFlight) return refreshInFlight;

  const epoch = authEpoch;
  const pending = fetch(`${API_BASE_URL}/api/v2/auth/refresh`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refreshToken }),
  })
    .then(async (response) => {
      if (epoch !== authEpoch) return null;
      if (response.status === 401 || response.status === 403) {
        clearAuth();
        return null;
      }
      if (!response.ok) {
        return null;
      }
      const session = (await response.json()) as Partial<AuthSession>;
      if (epoch !== authEpoch) return null;
      if (!session.accessToken || !session.refreshToken) {
        clearAuth();
        return null;
      }
      setAuthSession(session);
      return session.accessToken;
    })
    .catch(() => {
      // Transient network or parse error: keep refreshToken intact
      return null;
    })
    .finally(() => {
      if (refreshInFlight === pending) {
        refreshInFlight = null;
      }
    });

  refreshInFlight = pending;
  return pending;
}

export function clearAuth(): void {
  authEpoch += 1;
  refreshInFlight = null;
  localStorage.removeItem(ACCESS_TOKEN_KEY);
  localStorage.removeItem(REFRESH_TOKEN_KEY);
  localStorage.removeItem(AUTH_USER_KEY);
  for (const listener of clearListeners) {
    try {
      listener();
    } catch {
      // Listener errors must never block logout cleanup
    }
  }
  notifyAuthChange();
}
