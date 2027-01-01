import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearAuth,
  getAccessToken,
  getRefreshToken,
  getStoredUser,
  onAuthChange,
  onAuthCleared,
  refreshAccessToken,
  setAccessToken,
  setAuthSession,
} from './authSession';

function createMemoryStorage() {
  const values = new Map<string, string>();
  return {
    values,
    storage: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => {
        values.set(key, value);
      },
      removeItem: (key: string) => {
        values.delete(key);
      },
    },
  };
}

function installStorage() {
  const local = createMemoryStorage();
  vi.stubGlobal('localStorage', local.storage);
  return { local };
}

describe('auth session', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    installStorage();
    clearAuth();
  });

  it('stores and clears the access and refresh token pair', () => {
    setAuthSession({ accessToken: 'access-1', refreshToken: 'refresh-1', expiresAt: 1999999999 });
    expect(getAccessToken()).toBe('access-1');
    expect(getRefreshToken()).toBe('refresh-1');

    clearAuth();
    expect(getAccessToken()).toBeNull();
    expect(getRefreshToken()).toBeNull();
  });

  it('coalesces concurrent refresh requests and stores the rotated pair', async () => {
    setAuthSession({ accessToken: 'expired', refreshToken: 'refresh-1', expiresAt: 1999999999 });
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        accessToken: 'access-2',
        refreshToken: 'refresh-2',
        expiresAt: 1999999999,
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const [first, second] = await Promise.all([refreshAccessToken(), refreshAccessToken()]);

    expect(first).toBe('access-2');
    expect(second).toBe('access-2');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(getAccessToken()).toBe('access-2');
    expect(getRefreshToken()).toBe('refresh-2');
  });

  it('preserves refreshToken on 5xx or network failures and clears auth only on 401/403', async () => {
    setAuthSession({ accessToken: 'access-1', refreshToken: 'refresh-keep' });

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 502 })
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce({ ok: false, status: 401 });
    vi.stubGlobal('fetch', fetchMock);

    // 502 Bad Gateway -> null, tokens kept
    expect(await refreshAccessToken()).toBeNull();
    expect(getRefreshToken()).toBe('refresh-keep');
    expect(getAccessToken()).toBe('access-1');

    // Network error -> null, tokens kept
    expect(await refreshAccessToken()).toBeNull();
    expect(getRefreshToken()).toBe('refresh-keep');

    // 401 Unauthorized -> clears auth
    expect(await refreshAccessToken()).toBeNull();
    expect(getRefreshToken()).toBeNull();
    expect(getAccessToken()).toBeNull();
  });

  it('discards in-flight refresh response if clearAuth (logout) occurred before resolve', async () => {
    setAuthSession({ accessToken: 'access-1', refreshToken: 'refresh-1' });

    let resolveFetch!: (value: unknown) => void;
    const fetchMock = vi.fn().mockImplementation(
      () =>
        new Promise((res) => {
          resolveFetch = res;
        }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const inFlight = refreshAccessToken();

    // User logs out before /auth/refresh finishes
    clearAuth();
    expect(getAccessToken()).toBeNull();
    expect(getRefreshToken()).toBeNull();

    resolveFetch({
      ok: true,
      status: 200,
      json: async () => ({
        accessToken: 'stale-access',
        refreshToken: 'stale-refresh',
      }),
    });

    expect(await inFlight).toBeNull();
    expect(getAccessToken()).toBeNull();
    expect(getRefreshToken()).toBeNull();
  });

  it('stores user info, updates access token, and notifies auth listeners', () => {
    const onChange = vi.fn();
    const onCleared = vi.fn();
    const unsubscribeChange = onAuthChange(onChange);
    const unsubscribeCleared = onAuthCleared(onCleared);

    setAuthSession({
      accessToken: 'access-1',
      refreshToken: 'refresh-1',
      user: { userId: 'u-1', username: 'kp_arkham', name: '阿卡姆守密人' },
    });
    expect(getStoredUser()).toEqual({
      userId: 'u-1',
      username: 'kp_arkham',
      name: '阿卡姆守密人',
    });
    expect(onChange).toHaveBeenCalledTimes(1);

    setAccessToken('access-updated');
    expect(getAccessToken()).toBe('access-updated');
    expect(onChange).toHaveBeenCalledTimes(2);

    clearAuth();
    expect(getStoredUser()).toBeNull();
    expect(onCleared).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledTimes(3);

    unsubscribeChange();
    unsubscribeCleared();
  });
});
