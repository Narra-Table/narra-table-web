import type { Asset } from '@/api/model';
import { ApiError, authorizedFetch } from '@/lib/apiClient';
import { onAuthCleared } from '@/lib/authSession';

type CacheEntry = {
  objectUrl: string;
  refs: number;
};

type InflightWaiter = {
  cancelled: boolean;
};

type InflightEntry = {
  epoch: number;
  waiters: Set<InflightWaiter>;
  promise: Promise<string>;
};

let cacheEpoch = 0;
const blobCache = new Map<string, CacheEntry>();
const inflight = new Map<string, InflightEntry>();

export function clearMediaBlobCache(): void {
  cacheEpoch += 1;
  for (const entry of blobCache.values()) {
    URL.revokeObjectURL(entry.objectUrl);
  }
  blobCache.clear();
  inflight.clear();
}

onAuthCleared(clearMediaBlobCache);

function createAbortError(): Error {
  const err = new Error('The operation was aborted.');
  err.name = 'AbortError';
  return err;
}

function getOrStartInflight(assetId: string): InflightEntry {
  const current = inflight.get(assetId);
  if (current && current.epoch === cacheEpoch) {
    return current;
  }

  const epoch = cacheEpoch;
  const waiters = new Set<InflightWaiter>();
  const entry: InflightEntry = {
    epoch,
    waiters,
    promise: Promise.resolve(''),
  };

  entry.promise = fetchAssetBlob(assetId)
    .then((blob) => {
      if (inflight.get(assetId) === entry) {
        inflight.delete(assetId);
      }
      const activeCount = waiters.size;
      if (epoch !== cacheEpoch || activeCount === 0) {
        throw new Error(epoch !== cacheEpoch ? 'media_cache_cleared' : 'media_waiter_cancelled');
      }
      const objectUrl = URL.createObjectURL(blob);
      blobCache.set(assetId, { objectUrl, refs: activeCount });
      return objectUrl;
    })
    .catch((err) => {
      if (inflight.get(assetId) === entry) {
        inflight.delete(assetId);
      }
      throw err;
    });

  inflight.set(assetId, entry);
  return entry;
}

export async function acquireAssetObjectUrl(
  assetId: string,
  options?: { signal?: AbortSignal },
): Promise<string> {
  const signal = options?.signal;
  if (signal?.aborted) {
    throw createAbortError();
  }

  const existing = blobCache.get(assetId);
  if (existing) {
    existing.refs += 1;
    return existing.objectUrl;
  }

  const entry = getOrStartInflight(assetId);
  const waiter: InflightWaiter = { cancelled: false };
  entry.waiters.add(waiter);

  if (!signal) {
    const objectUrl = await entry.promise;
    if (entry.epoch !== cacheEpoch) {
      throw new Error('media_cache_cleared');
    }
    return objectUrl;
  }

  return new Promise<string>((resolve, reject) => {
    const onAbort = () => {
      if (!waiter.cancelled) {
        waiter.cancelled = true;
        entry.waiters.delete(waiter);
      }
      reject(createAbortError());
    };

    signal.addEventListener('abort', onAbort, { once: true });

    entry.promise.then(
      (objectUrl) => {
        signal.removeEventListener('abort', onAbort);
        if (waiter.cancelled) {
          reject(createAbortError());
          return;
        }
        if (entry.epoch !== cacheEpoch) {
          reject(new Error('media_cache_cleared'));
          return;
        }
        resolve(objectUrl);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(waiter.cancelled ? createAbortError() : err);
      },
    );
  });
}

export function releaseAssetObjectUrl(assetId: string, expectedObjectUrl?: string): void {
  const existing = blobCache.get(assetId);
  if (existing) {
    if (expectedObjectUrl && existing.objectUrl !== expectedObjectUrl) {
      return;
    }
    existing.refs -= 1;
    if (existing.refs <= 0) {
      URL.revokeObjectURL(existing.objectUrl);
      blobCache.delete(assetId);
    }
    return;
  }

  if (expectedObjectUrl) return;

  const pending = inflight.get(assetId);
  if (pending && pending.epoch === cacheEpoch) {
    for (const waiter of pending.waiters) {
      if (!waiter.cancelled) {
        waiter.cancelled = true;
        pending.waiters.delete(waiter);
        break;
      }
    }
  }
}

async function fetchAssetBlob(assetId: string): Promise<Blob> {
  const response = await authorizedFetch(`/api/v2/media/${encodeURIComponent(assetId)}`);
  if (!response.ok) {
    throw new ApiError('无法读取受权媒体资源', response.status);
  }
  return response.blob();
}

export async function uploadMediaFile(
  file: File | Blob,
  clientOperationId: string = crypto.randomUUID(),
): Promise<Asset> {
  const contentType = file.type || 'application/octet-stream';
  const response = await authorizedFetch('/api/v2/media', {
    method: 'POST',
    headers: {
      'Content-Type': contentType,
      'X-Client-Operation-Id': clientOperationId,
    },
    body: file,
  });

  const body = await response.json().catch(() => undefined);
  if (!response.ok) {
    const msg =
      typeof body === 'object' && body !== null && 'code' in body && typeof body.code === 'string'
        ? body.code
        : 'upload_failed';
    throw new ApiError(msg, response.status, body);
  }
  return body as Asset;
}
