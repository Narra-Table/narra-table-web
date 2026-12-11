/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setAuthSession } from '@/lib/authSession';
import {
  acquireAssetObjectUrl,
  clearMediaBlobCache,
  releaseAssetObjectUrl,
  uploadMediaFile,
} from './mediaClient';

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('mediaClient', () => {
  const fetchMock = vi.fn<typeof fetch>();
  let urlSeq = 0;
  let createdUrls: string[];
  let revokedUrls: string[];

  beforeEach(() => {
    localStorage.clear();
    clearMediaBlobCache();
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    setAuthSession({ accessToken: 'token-1', refreshToken: 'refresh-1' });

    urlSeq = 0;
    createdUrls = [];
    revokedUrls = [];
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => {
      urlSeq += 1;
      const u = `blob:mock-${urlSeq}`;
      createdUrls.push(u);
      return u;
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation((url) => {
      revokedUrls.push(url);
    });
  });

  afterEach(() => {
    clearMediaBlobCache();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('keeps shared ObjectURL alive when one concurrent waiter releases immediately or aborts before resolve', async () => {
    const deferred = createDeferred<Response>();
    fetchMock.mockImplementationOnce(() => deferred.promise);

    // Waiter A releases immediately upon resolution; Waiter B aborts pre-resolve; Waiter C stays mounted
    const abortB = new AbortController();
    const waiterA = acquireAssetObjectUrl('asset-shared').then((url) => {
      releaseAssetObjectUrl('asset-shared', url);
      return url;
    });
    const waiterB = acquireAssetObjectUrl('asset-shared', { signal: abortB.signal });
    const waiterC = acquireAssetObjectUrl('asset-shared');

    abortB.abort();
    await expect(waiterB).rejects.toMatchObject({ name: 'AbortError' });

    deferred.resolve(new Response(new Blob(['img-bytes'], { type: 'image/png' }), { status: 200 }));

    const [urlA, urlC] = await Promise.all([waiterA, waiterC]);
    expect(urlA).toBe('blob:mock-1');
    expect(urlC).toBe('blob:mock-1');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    // Waiter A already released and Waiter B aborted, but Waiter C still holds 1 ref -> NOT revoked!
    expect(revokedUrls).toEqual([]);

    // Releasing Waiter C drops refs to 0 and revokes the URL
    releaseAssetObjectUrl('asset-shared', urlC);
    expect(revokedUrls).toEqual(['blob:mock-1']);
  });

  it('does not cache or leak ObjectURL when all waiters cancel before fetch resolves', async () => {
    const deferred = createDeferred<Response>();
    fetchMock.mockImplementationOnce(() => deferred.promise);

    const abort = new AbortController();
    const pending = acquireAssetObjectUrl('asset-orphan', { signal: abort.signal });
    abort.abort();

    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });

    deferred.resolve(new Response(new Blob(['orphan'], { type: 'image/png' }), { status: 200 }));
    await Promise.resolve();
    await Promise.resolve();

    expect(createdUrls).toEqual([]);
    expect(revokedUrls).toEqual([]);
  });

  it('invalidates in-flight requests when clearMediaBlobCache runs (e.g. on logout) without poisoning new epoch', async () => {
    const staleDeferred = createDeferred<Response>();
    const freshDeferred = createDeferred<Response>();
    fetchMock
      .mockImplementationOnce(() => staleDeferred.promise)
      .mockImplementationOnce(() => freshDeferred.promise);

    const staleAcquire = acquireAssetObjectUrl('asset-epoch');

    // User logs out while first fetch is still in flight
    clearMediaBlobCache();

    // New user starts fetching the same asset ID before the old fetch finishes
    const freshAcquire = acquireAssetObjectUrl('asset-epoch');

    staleDeferred.resolve(new Response(new Blob(['old-user']), { status: 200 }));
    await expect(staleAcquire).rejects.toThrow('media_cache_cleared');
    expect(createdUrls).toEqual([]);

    freshDeferred.resolve(new Response(new Blob(['new-user']), { status: 200 }));
    const freshUrl = await freshAcquire;
    expect(freshUrl).toBe('blob:mock-1');
    expect(revokedUrls).toEqual([]);

    releaseAssetObjectUrl('asset-epoch', freshUrl);
    expect(revokedUrls).toEqual(['blob:mock-1']);
  });

  it('reuses unified 401 refresh retry for uploadMediaFile', async () => {
    fetchMock
      .mockImplementationOnce(async () => new Response('unauthorized', { status: 401 }))
      .mockImplementationOnce(async () =>
        Response.json({
          accessToken: 'token-2',
          refreshToken: 'refresh-2',
        }),
      )
      .mockImplementationOnce(async () =>
        Response.json({
          assetId: 'asset-99',
          mimeType: 'image/png',
          sizeBytes: 4,
        }),
      );

    const asset = await uploadMediaFile(new Blob(['test'], { type: 'image/png' }), 'op-upload-1');
    expect(asset.assetId).toBe('asset-99');
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[1]?.[0]).toBe('/api/v2/auth/refresh');
    const retryHeaders = new Headers(fetchMock.mock.calls[2]?.[1]?.headers);
    expect(retryHeaders.get('Authorization')).toBe('Bearer token-2');
    expect(retryHeaders.get('X-Client-Operation-Id')).toBe('op-upload-1');
  });
});
