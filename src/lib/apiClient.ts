import { clearAuth, getAccessToken, getRefreshToken, refreshAccessToken } from './authSession';
import { HttpError } from './httpError';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? '';

export class ApiError extends HttpError {
  constructor(message: string, status: number, body?: unknown) {
    super(message, status, body, 'user');
    this.name = 'ApiError';
  }
}

export function getApiErrorCode(err: unknown): string | undefined {
  if (
    err instanceof HttpError &&
    typeof err.body === 'object' &&
    err.body !== null &&
    'code' in err.body &&
    typeof err.body.code === 'string' &&
    err.body.code.length > 0
  ) {
    return err.body.code;
  }
  return undefined;
}

export function unwrapApiResponse<T extends { status: number; data: unknown }>(
  res: T,
): Extract<T, { status: 200 | 201 | 204 }>['data'] {
  if (res.status < 200 || res.status >= 300) {
    const body = res.data;
    const message =
      typeof body === 'object' &&
      body !== null &&
      'message' in body &&
      typeof body.message === 'string'
        ? body.message
        : `HTTP ${res.status}`;
    throw new ApiError(message, res.status, body);
  }
  return res.data as Extract<T, { status: 200 | 201 | 204 }>['data'];
}

export async function authorizedFetch(url: string, options?: RequestInit): Promise<Response> {
  const request = (token: string | null) => {
    const headers = new Headers(options?.headers);

    if (typeof options?.body === 'string' && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }

    if (token) headers.set('Authorization', `Bearer ${token}`);
    return fetch(`${API_BASE_URL}${url}`, { ...options, headers });
  };

  let response = await request(getAccessToken());
  if (response.status === 401 && !url.startsWith('/api/v2/auth/')) {
    const refreshed = await refreshAccessToken();
    if (refreshed) {
      response = await request(refreshed);
      if (response.status === 401) {
        clearAuth();
      }
    } else if (!getRefreshToken()) {
      clearAuth();
    }
  }
  return response;
}

async function userFetch<T>(
  url: string,
  options: RequestInit,
  responseType: 'auto' | 'blob',
): Promise<T> {
  const response = await authorizedFetch(url, options);

  if (
    response.status === 204 ||
    response.status === 205 ||
    (responseType === 'blob' && response.status === 304)
  ) {
    return { data: undefined, status: response.status, headers: response.headers } as T;
  }

  const contentType = response.headers.get('content-type') ?? '';
  const body =
    response.ok && responseType === 'blob'
      ? await response.blob()
      : contentType.includes('application/json')
        ? await response.json()
        : (await response.text()) || undefined;

  if (!response.ok) {
    const message =
      typeof body === 'string'
        ? body
        : typeof body === 'object' &&
            body !== null &&
            'message' in body &&
            typeof body.message === 'string'
          ? body.message
          : response.statusText;
    throw new ApiError(message, response.status, body);
  }

  return { data: body, status: response.status, headers: response.headers } as T;
}

export const orvalFetch = <T>(url: string, options: RequestInit): Promise<T> =>
  userFetch<T>(url, options, 'auto');

export const orvalBlobFetch = <T>(url: string, options: RequestInit): Promise<T> =>
  userFetch<T>(url, options, 'blob');
