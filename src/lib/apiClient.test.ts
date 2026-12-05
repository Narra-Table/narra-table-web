/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { me, readMedia } from '@/api';
import { getAccessToken, setAuthSession } from './authSession';

const fetchMock = vi.fn<typeof fetch>();
const bytes = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0xff, 0x80]);

function readBlob(blob: Blob): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });
}

beforeEach(() => {
  localStorage.clear();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  setAuthSession({ accessToken: 'player-token', refreshToken: 'player-refresh' });
});

afterEach(() => vi.unstubAllGlobals());

describe('v2 generated API client', () => {
  it('preserves binary bytes and MIME types for authorized media reads', async () => {
    fetchMock.mockImplementation(
      async () => new Response(bytes, { headers: { 'Content-Type': 'image/png' } }),
    );
    const response = await readMedia('asset-1');
    if (response.status !== 200) throw new Error('expected 200');
    expect(typeof response.data.size).toBe('number');
    const buf =
      'arrayBuffer' in response.data && typeof response.data.arrayBuffer === 'function'
        ? await response.data.arrayBuffer()
        : await readBlob(response.data);
    expect(new Uint8Array(buf)).toEqual(bytes);
    expect(response.data.type).toBe('image/png');
    const [, init] = fetchMock.mock.calls[0];
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer player-token');
  });

  it('refreshes via /api/v2/auth/refresh on 401 and retries the original request', async () => {
    fetchMock
      .mockImplementationOnce(
        async () =>
          new Response(JSON.stringify({ code: 'unauthorized', message: 'unauthorized' }), {
            status: 401,
            headers: { 'Content-Type': 'application/json' },
          }),
      )
      .mockImplementationOnce(async () =>
        Response.json({
          accessToken: 'rotated-access',
          refreshToken: 'rotated-refresh',
          expiresAt: 1999999999,
          user: { userId: 'u-1', username: 'linmo', name: '林默' },
        }),
      )
      .mockImplementationOnce(async () =>
        Response.json({
          userId: 'u-1',
          username: 'linmo',
          name: '林默',
        }),
      );

    const response = await me();
    if (response.status !== 200) throw new Error('expected 200 after refresh');
    expect(response.data.name).toBe('林默');
    expect(getAccessToken()).toBe('rotated-access');
    expect(fetchMock.mock.calls[1][0]).toBe('/api/v2/auth/refresh');
  });
});
