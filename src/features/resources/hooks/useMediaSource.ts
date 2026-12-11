import { useEffect, useState } from 'react';
import type { SenderSnapshotAvatarMedia } from '@/api/model';
import { acquireAssetObjectUrl, releaseAssetObjectUrl } from '../api/mediaClient';

export type MediaSource = SenderSnapshotAvatarMedia;

export function useMediaSource(source: MediaSource | undefined): {
  url?: string;
  loading: boolean;
  failed: boolean;
} {
  const kind = source?.kind;
  const assetId = source?.kind === 'asset' ? source.assetId : undefined;
  const externalUrl = source?.kind === 'external' ? source.url : undefined;

  const [assetState, setAssetState] = useState<{
    forId?: string;
    url?: string;
    failed: boolean;
  }>({ failed: false });

  useEffect(() => {
    if (kind !== 'asset' || !assetId) return;
    const controller = new AbortController();
    let acquiredUrl: string | undefined;

    void acquireAssetObjectUrl(assetId, { signal: controller.signal })
      .then((objectUrl) => {
        if (controller.signal.aborted) {
          releaseAssetObjectUrl(assetId, objectUrl);
          return;
        }
        acquiredUrl = objectUrl;
        setAssetState({ forId: assetId, url: objectUrl, failed: false });
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setAssetState({ forId: assetId, url: undefined, failed: true });
        }
      });

    return () => {
      controller.abort();
      if (acquiredUrl) {
        releaseAssetObjectUrl(assetId, acquiredUrl);
      }
    };
  }, [kind, assetId]);

  if (!source) {
    return { url: undefined, loading: false, failed: false };
  }
  if (source.kind === 'external') {
    const valid = /^https?:\/\//i.test(externalUrl ?? '');
    return {
      url: valid ? externalUrl : undefined,
      loading: false,
      failed: !valid,
    };
  }
  const matches = assetState.forId === assetId;
  return {
    url: matches ? assetState.url : undefined,
    loading: !matches || (!assetState.url && !assetState.failed),
    failed: matches ? assetState.failed : false,
  };
}
