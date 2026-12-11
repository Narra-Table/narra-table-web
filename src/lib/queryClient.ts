import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';
import { clearAuth, getRefreshToken } from './authSession';
import { HttpError } from './httpError';

function handleUnauthorized(error: unknown) {
  if (!(error instanceof HttpError) || error.status !== 401) return;

  if (error.authScope === 'user' && !getRefreshToken()) {
    clearAuth();
    queryClient.clear();
    window.location.replace('/login');
  }
}

export const queryClient = new QueryClient({
  queryCache: new QueryCache({ onError: handleUnauthorized }),
  mutationCache: new MutationCache({ onError: handleUnauthorized }),
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60,
      retry: false,
      refetchOnWindowFocus: false,
    },
  },
});
